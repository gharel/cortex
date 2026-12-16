import { autocompletion, startCompletion, type CompletionContext } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab, undo } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { search, searchKeymap } from '@codemirror/search';
import { EditorSelection, EditorState, Text } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { useEffect, useRef } from 'preact/hooks';
import { nomDe } from '../coeur/chemins.ts';
import { fusionner } from '../coeur/fusion.ts';
import { avantSynchro, chemins, creerNote, direErreur, ecrireNote, notes } from '../etat.ts';
import { dossierDe } from '../coeur/chemins.ts';
import { Icone, type NomIcone } from './commun.tsx';

const style = HighlightStyle.define([
  { tag: tags.heading, fontWeight: '600' },
  { tag: tags.strong, fontWeight: '600' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: [tags.processingInstruction, tags.meta, tags.url], color: 'var(--muted-foreground)' },
]);
function completer(c: CompletionContext) {
  const m = c.matchBefore(/\[\[[^\]\n]*/);
  if (!m) return null;
  return { from: m.from + 2, validFor: /^[^\]\n]*$/, options: chemins.value.map((x) => ({ label: nomDe(x), detail: dossierDe(x), apply: c.state.sliceDoc(c.pos, c.pos + 2) === ']]' ? nomDe(x) : `${nomDe(x)}]]` })) };
}

// ---------- Barre d'outils ----------
const PUCE = /^(\s*)(?:[-*+] (?:\[[ xX]\] )?|#{1,6} )?/;
/** Met la même marque devant chaque ligne choisie, ou la retire si elle y est déjà. */
const marquer = (marque: string) => (v: EditorView) => {
  const { doc, selection } = v.state;
  const { from, to } = selection.main;
  const l = [];
  for (let i = doc.lineAt(from).number; i <= doc.lineAt(to).number; i++) l.push(doc.line(i));
  const avant = (t: string) => PUCE.exec(t)!;
  const deja = l.every((x) => avant(x.text)[0].trimStart() === marque);
  v.dispatch({ changes: l.map((x) => { const m = avant(x.text); return { from: x.from + m[1]!.length, to: x.from + m[0].length, insert: deja ? '' : marque }; }), scrollIntoView: true });
};
const gras = (v: EditorView) =>
  v.dispatch(v.state.changeByRange((r) => {
    const { doc } = v.state;
    if (doc.sliceString(r.from - 2, r.from) === '**' && doc.sliceString(r.to, r.to + 2) === '**')
      return { changes: [{ from: r.from - 2, to: r.from }, { from: r.to, to: r.to + 2 }], range: EditorSelection.range(r.from - 2, r.to - 2) };
    return { changes: [{ from: r.from, insert: '**' }, { from: r.to, insert: '**' }], range: EditorSelection.range(r.from + 2, r.to + 2) };
  }), { scrollIntoView: true });
const lier = (v: EditorView) => {
  const { from, to } = v.state.selection.main;
  const t = v.state.sliceDoc(from, to);
  v.dispatch({ changes: { from, to, insert: t ? `[[${t}]]` : '[[' }, selection: { anchor: from + 2 + t.length + (t ? 2 : 0) }, scrollIntoView: true });
  if (!t) startCompletion(v);
};
const OUTILS: [NomIcone, string, (v: EditorView) => unknown][] = [
  ['heading', 'Titre', marquer('## ')], ['bold', 'Gras', gras], ['list', 'Liste', marquer('- ')], ['list-todo', 'Tâche', marquer('- [ ] ')], ['link', 'Lien vers une note', lier], ['undo-2', 'Annuler la frappe', undo],
];

export default function Editeur({ chemin }: { chemin: string }) {
  const hote = useRef<HTMLDivElement>(null);
  const ecran = useRef<EditorView | null>(null);
  const texteNote = notes.value.get(chemin)?.texte;
  const recevoir = useRef<(t: string | undefined) => void>(() => {});

  useEffect(() => {
    let base = notes.value.get(chemin)?.texte ?? '';
    // Le fichier garde ses fins de ligne : CRLF seulement s'il n'a que cela.
    const crlf = /\r\n/.test(base) && !/(^|[^\r])\n/.test(base);
    let attente: ReturnType<typeof setTimeout> | undefined;
    let travail: Promise<void> = Promise.resolve();
    const lire = () => vue.state.sliceDoc();

    /** Remplace le seul passage qui diffère, pour ne pas déplacer le curseur. */
    const montrer = (t: string) => {
      const [a, b] = [vue.state.doc.toString(), crlf ? t.replace(/\r\n/g, '\n') : t];
      if (a === b) return;
      let d = 0;
      while (d < a.length && d < b.length && a[d] === b[d]) d++;
      let f = 0;
      while (f < a.length - d && f < b.length - d && a[a.length - 1 - f] === b[b.length - 1 - f]) f++;
      vue.dispatch({ changes: { from: d, to: a.length - f, insert: Text.of(b.slice(d, b.length - f).split('\n')) } });
      clearTimeout(attente);
    };
    const enregistrer = () => {
      clearTimeout(attente);
      return (travail = travail.then(async () => {
        const t = lire();
        if (t === base) return;
        try {
          const ecrit = await ecrireNote(chemin, t, base);
          const maintenant = lire();
          base = ecrit;
          if (maintenant === t) montrer(ecrit);
          else {
            // Frappe pendant l'écriture : on la rejoue par-dessus ce qui vient d'être enregistré.
            const f = fusionner(maintenant, t, ecrit);
            if (f !== null) montrer(f);
            attente = setTimeout(() => void enregistrer(), 300);
          }
        } catch (x) {
          direErreur(x);
        }
      }));
    };
    recevoir.current = (t) => {
      if (t === undefined || t === base) return;
      const ici = lire();
      if (ici === base) {
        base = t;
        montrer(t);
      } else void enregistrer(); // ecrireNote fusionne avec la version du disque
    };
    const vue = new EditorView({
      parent: hote.current!,
      state: EditorState.create({
        doc: crlf ? base.replace(/\r\n/g, '\n') : base,
        extensions: [
          EditorState.lineSeparator.of(crlf ? '\r\n' : '\n'),
          history(), search({ top: true }), markdown({ base: markdownLanguage }), syntaxHighlighting(style), EditorView.lineWrapping,
          autocompletion({ override: [completer] }),
          keymap.of([{ key: 'Mod-s', run: () => (void enregistrer(), true) }, { key: 'Mod-b', run: (v) => (gras(v), true) }, ...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
          EditorView.contentAttributes.of({ 'aria-label': 'Texte de la note', spellcheck: 'true', autocapitalize: 'sentences' }),
          EditorView.updateListener.of((u) => {
            if (!u.docChanged) return;
            clearTimeout(attente);
            attente = setTimeout(() => void enregistrer(), 600);
          }),
        ],
      }),
    });
    avantSynchro.add(enregistrer);
    ecran.current = vue;
    vue.dispatch({ selection: { anchor: vue.state.doc.length } });
    vue.contentDOM.focus({ preventScroll: true });
    return () => {
      avantSynchro.delete(enregistrer);
      const t = lire();
      clearTimeout(attente);
      // La vue disparaît : la dernière frappe est écrite à partir de ce qu'elle contenait.
      void travail.then(() => {
        if (t === base) return;
        return notes.value.has(chemin) ? ecrireNote(chemin, t, base) : creerNote(dossierDe(chemin), nomDe(chemin), t);
      }).catch(direErreur);
      vue.destroy();
    };
  }, [chemin]);
  useEffect(() => recevoir.current(texteNote), [texteNote]);
  return (
    <div class="editeur">
      <div class="outils" role="toolbar" aria-label="Mise en forme">
        {OUTILS.map(([icone, nom, f]) => (
          // Le bouton ne prend pas le focus : le clavier du téléphone reste ouvert.
          <button type="button" key={nom} class="ui-btn ui-btn--ghost ui-btn--icon" aria-label={nom} title={nom} onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onClick={() => {
            const v = ecran.current;
            if (!v) return;
            v.focus();
            f(v);
          }}><Icone nom={icone} /></button>
        ))}
      </div>
      <div ref={hote} />
    </div>
  );
}
