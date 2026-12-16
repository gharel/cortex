import { autocompletion, type CompletionContext } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { search, searchKeymap } from '@codemirror/search';
import { EditorState, Text } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { useEffect, useRef } from 'preact/hooks';
import { nomDe } from '../coeur/chemins.ts';
import { fusionner } from '../coeur/fusion.ts';
import { avantSynchro, chemins, creerNote, direErreur, ecrireNote, notes } from '../etat.ts';
import { dossierDe } from '../coeur/chemins.ts';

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

export default function Editeur({ chemin }: { chemin: string }) {
  const hote = useRef<HTMLDivElement>(null);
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
          keymap.of([{ key: 'Mod-s', run: () => (void enregistrer(), true) }, ...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
          EditorView.contentAttributes.of({ 'aria-label': 'Source Markdown', spellcheck: 'true', autocapitalize: 'sentences' }),
          EditorView.updateListener.of((u) => {
            if (!u.docChanged) return;
            clearTimeout(attente);
            attente = setTimeout(() => void enregistrer(), 600);
          }),
        ],
      }),
    });
    avantSynchro.add(enregistrer);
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
  return <div class="editeur" ref={hote} />;
}
