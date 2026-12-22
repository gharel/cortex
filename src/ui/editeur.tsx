// Corps d'une note, mis en forme pendant la frappe. L'en-tête et le titre sont tenus à part et montrés par note.tsx.
import { startCompletion } from '@codemirror/autocomplete';
import { isolateHistory, redo, undo } from '@codemirror/commands';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { aiderSurPlace, iaPrete } from '../assistant.ts';
import { effacerBrouillon, garderBrouillon } from '../brouillons.ts';
import { garderImages } from '../capture.ts';
import { decouper, type GenreBloc } from '../coeur/blocs.ts';
import { dossierDe, nomDe } from '../coeur/chemins.ts';
import { fusionner } from '../coeur/fusion.ts';
import { SUR_PLACE, type SurPlace } from '../coeur/ia.ts';
import { lireTache, separer, type Tache } from '../coeur/md.ts';
import { cocher, jourLocal } from '../coeur/taches.ts';
import { cote, creerDepuis, dater, memeNom } from '../coffre.ts';
import { avantSynchro, boite, chemins, creerNote, dire, direErreur, ecrireNote, estModele, fichiers, notes, viser, viserMedia } from '../etat.ts';
import { pf } from '../plateforme/index.ts';
import { prendre } from '../versions.ts';
import { aller, Bic, Icone, ouvrirMenu, ouvrirNote, petit, type Choisir, type NomIcone } from './commun.tsx';
import {
  basculer, blocCourant, bouger, BLOCS, changerBloc, ecriture, entourer, lier, placerBloc, poserTexte, proposer, proposition, rafraichir, remplacer, retirerBloc, type Hote,
} from './ecriture.ts';
import { aEcrire, editions, marquer, type Edition } from './edition.ts';
import { ModifierTache } from './tache.tsx';

const AIDES: [SurPlace, NomIcone][] = [['reformuler', 'wand-sparkles'], ['raccourcir', 'scissors'], ['traduire', 'languages'], ['continuer', 'pencil'], ['taches', 'list-todo']];
const surface = (e: Event) => e.preventDefault();

export default function Editeur({ chemin }: { chemin: string }) {
  const zone = useRef<HTMLDivElement>(null);
  const hote = useRef<HTMLDivElement>(null);
  const choix = useRef<HTMLInputElement>(null);
  const ecran = useRef<EditorView | null>(null);
  const texteNote = notes.value.get(chemin)?.texte;
  const recevoir = useRef<(t: string | undefined) => void>(() => {});
  const aider = useRef<(a: SurPlace) => void>(() => {});
  const tache = useSignal<Tache | null>(null);
  const bulle = useSignal<{ x: number; y: number } | null>(null);
  const poignee = useSignal<{ i: number; y: number } | null>(null);
  const depot = useSignal<number | null>(null);

  useEffect(() => {
    let base = notes.value.get(chemin)?.texte ?? '';
    // Le fichier garde ses fins de ligne : CRLF seulement s'il n'a que cela.
    const crlf = /\r\n/.test(base) && !/(^|[^\r])\n/.test(base);
    const nl = crlf ? '\r\n' : '\n';
    const coupe = separer(base, memeNom(chemin));
    let tete = coupe.tete;
    let attente: ReturnType<typeof setTimeout> | undefined;
    let travail: Promise<void> = Promise.resolve();
    let arret: AbortController | null = null;
    let reponse: ((oui: boolean) => void) | null = null;
    // L'éditeur ne connaît que « \n » : les CRLF sont remis à la lecture.
    const corps = () => (crlf ? vue.state.sliceDoc().replace(/\n/g, '\r\n') : vue.state.sliceDoc());
    const composer = (c: string) => `${tete}${c && tete && !tete.endsWith('\n') ? nl + nl : ''}${c}`;
    const lire = () => composer(corps());
    /** Gardé aussitôt : un rechargement dans la demi-seconde ne perd rien. Une très longue note attend la fermeture. */
    const brouillon = (tout = false) => {
      if (tout || vue.state.doc.length < 200_000) garderBrouillon(chemin, lire(), base);
    };
    const partir = () => {
      if (lire() === base) return;
      brouillon(true);
      void enregistrer();
    };
    const lignesTete = () => tete.split('\n').length - 1;

    /** Montre un texte venu d'ailleurs, sans déplacer le curseur ni l'enregistrer à nouveau. */
    const montrer = (t: string) => {
      remplacer(vue, crlf ? t.replace(/\r\n/g, '\n') : t, { muet: true });
      clearTimeout(attente);
    };
    const bientot = (ms: number) => {
      clearTimeout(attente);
      attente = setTimeout(() => void enregistrer(), ms);
    };
    const enregistrer = (): Promise<void> => {
      clearTimeout(attente);
      return (travail = travail.then(async () => {
        const envoye = corps();
        const brut = composer(envoye);
        if (brut === base) return void (effacerBrouillon(chemin), marquer(chemin, false));
        const t = dater(brut);
        try {
          const ecrit = await ecrireNote(chemin, t, base);
          base = ecrit;
          if (ecrit === t) tete = t.slice(0, t.length - envoye.length);
          else {
            // Fusionnée avec une autre version : ce qui a été tapé entre-temps est rejoué par-dessus.
            const s = separer(ecrit, memeNom(chemin));
            const ici = corps();
            const f = ici === envoye ? s.corps : fusionner(ici, envoye, s.corps);
            tete = s.tete;
            if (f !== null) montrer(f);
          }
          if (lire() !== base) bientot(300);
          else {
            effacerBrouillon(chemin);
            marquer(chemin, false);
          }
        } catch (x) {
          direErreur(x);
        }
      }));
    };
    recevoir.current = (t) => {
      if (t === undefined || t === base) return;
      if (lire() === base) {
        base = t;
        const s = separer(t, memeNom(chemin));
        tete = s.tete;
        montrer(s.corps);
      } else void enregistrer(); // ecrireNote fusionne avec la version du disque
    };
    const inserer = async (l: File[]) => {
      try {
        for (const f of await garderImages(dossierDe(chemin), l)) poserTexte(vue, `![[${f}]]`);
        vue.focus();
      } catch (e) {
        direErreur(e);
      }
    };

    // ---------- Assistant sur place ----------
    const lancerAide = (a: SurPlace) => {
      if (!iaPrete()) return;
      if (estModele(chemin)) return dire('Un modèle se modifie à la main.');
      const { doc, selection } = vue.state;
      const s = selection.main;
      const l = doc.toString().split('\n');
      const b = decouper(l);
      const entiere = a === 'resumer' || (a === 'taches' && s.empty);
      let i = blocCourant(vue);
      if (a === 'propre') i = b.findLastIndex((x) => x.genre === 'p');
      if (i < 0) i = b.length - 1;
      if (i < 0) return dire('Écris d’abord quelque chose : l’assistant part de ton texte.');
      const x = b[i]!;
      // Un passage choisi est pris tel quel ; sinon, c'est le bloc où est le curseur, sans la marque qui le précède.
      const marque = /^\s*(?:#{1,6}\s+|>\s?(?:\[!\w+\][+-]?\s*)?|(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)?/.exec(l[x.debut]!)![0].length;
      const [de, fin] = !s.empty && a !== 'propre' ? [s.from, s.to] : [doc.line(x.debut + 1).from + (x.debut === x.fin ? marque : 0), doc.line(x.fin + 1).to];
      const { annonce, ajout } = SUR_PLACE[a];
      const passage = entiere ? doc.toString() : a === 'continuer' ? vue.state.doc.sliceString(0, fin) : doc.sliceString(de, fin);
      if (!passage.trim()) return dire('Écris d’abord quelque chose : l’assistant part de ton texte.');
      arret?.abort();
      const stop = (arret = new AbortController());
      const poser = (p: { texte: string; etat: 'cours' | 'prete' | 'echec' }) => {
        const actuel = vue.state.field(proposition);
        if (!stop.signal.aborted) vue.dispatch({ effects: proposer.of({ de: actuel?.de ?? de, a: actuel?.a ?? fin, nom: `${annonce}, proposé par l’assistant`, avant: ajout ? '' : passage, ajout, ...p }) });
      };
      vue.dispatch({ effects: proposer.of(null) });
      poser({ texte: '', etat: 'cours' });
      vue.contentDOM.blur();
      reponse = (oui) => {
        stop.abort();
        reponse = null;
        if (!vue.state.field(proposition) || !oui) return vue.dispatch({ effects: proposer.of(null) });
        // L'état d'avant devient une version, même si la frappe vient de s'arrêter.
        void enregistrer().then(() => prendre(chemin)).then(appliquer);
      };
      const appliquer = () => {
        const p = ecran.current === vue && vue.state.field(proposition);
        if (!p) return;
        const auDebut = a === 'resumer';
        const bout = vue.state.doc.lineAt(p.a);
        const changes = auDebut ? { from: 0, insert: `## Résumé\n\n${p.texte}\n\n` }
          : ajout ? { from: bout.to, insert: `${a === 'taches' && /^\s*[-*+] \[/.test(bout.text) ? '\n' : '\n\n'}${p.texte}` }
            : { from: p.de, to: p.a, insert: p.texte };
        vue.dispatch({ changes: { ...changes, insert: vue.state.toText(changes.insert) }, effects: proposer.of(null), userEvent: 'input.ia', annotations: isolateHistory.of('full') });
        dire(ajout ? 'Texte ajouté.' : 'Texte remplacé.', { action: { nom: 'Annuler', faire: () => void undo(vue) } });
      };
      aiderSurPlace(a, passage, ajout || entiere ? '' : doc.toString(), (texte) => poser({ texte, etat: 'cours' }), stop.signal).then(
        (texte) => (a === 'taches' && /^AUCUNE\b/.test(texte) ? poser({ texte: 'Aucune action à faire dans ce texte.', etat: 'echec' }) : poser({ texte, etat: 'prete' })),
        (e: unknown) => poser({ texte: e instanceof Error ? e.message : String(e), etat: 'echec' }),
      );
    };
    aider.current = lancerAide;

    const x: Hote = {
      existe: (c) => Boolean(viser(c)),
      media: viserMedia,
      noms: () => {
        const l = chemins.value.filter((c) => c !== chemin && !estModele(c));
        return l.map((c) => {
          const nom = nomDe(c);
          // Deux notes du même nom : le chemin entier lève le doute.
          return { nom: viser(nom) === c ? nom : c.replace(/\.md$/i, ''), dossier: dossierDe(c).replaceAll('/', ' / ') };
        });
      },
      ouvrir: (cible, aCote) => {
        const c = viser(cible);
        if (!c) void creerDepuis(null, nomDe(cible), boite.value).then((n) => ((aEcrire.value = n), ouvrirNote(n)), direErreur);
        else if (aCote && !petit.value) cote.value = c;
        else ouvrirNote(c);
      },
      lien: (url) => {
        if (/^(https?|mailto):/i.test(url)) return pf.ouvrirLien(url);
        const c = viser(decodeURIComponent(url.replace(/^\.?\//, '').replace(/#.*$/, '')).replace(/\.md$/i, ''));
        if (c) ouvrirNote(c);
        else dire('Ce lien ne mène à aucune note.');
      },
      etiquette: (t) => aller(`etiquette/${encodeURIComponent(t)}`),
      cocher: (ligne, faite) => {
        const avant = vue.state.doc.toString();
        const t = lireTache(vue.state.doc.line(ligne + 1).text, ligne);
        if (!t) return;
        remplacer(vue, cocher(avant, t, faite, jourLocal()));
        void enregistrer();
        if (faite) dire('Tâche faite.', { action: { nom: 'Annuler', faire: () => void undo(vue) } });
      },
      modifierTache: (ligne) => void enregistrer().then(() => (tache.value = notes.value.get(chemin)?.taches.find((t) => t.ligne === ligne + lignesTete()) ?? null)),
      image: () => choix.current?.click(),
      fichiers: (l) => void inserer(l),
      continuer: () => lancerAide('continuer'),
      repondre: (oui) => (reponse ? reponse(oui) : vue.dispatch({ effects: proposer.of(null) })),
    };
    let presse = false;
    const placerBulle = () => {
      const s = vue.state.selection.main;
      if (petit.value || s.empty || presse || !vue.hasFocus) return void (bulle.value = null);
      const [a, b] = [vue.coordsAtPos(s.from), vue.coordsAtPos(s.to)];
      if (!a || !b) return void (bulle.value = null);
      bulle.value = { x: Math.max(8, Math.min(a.left, innerWidth - 270)), y: a.top > 100 ? a.top - 48 : b.bottom + 8 };
    };
    const vue = new EditorView({
      parent: hote.current!,
      state: EditorState.create({
        doc: crlf ? coupe.corps.replace(/\r\n/g, '\n') : coupe.corps,
        extensions: [
          // « \n » seul coupe les lignes : un « \r » isolé dans un fichier mélangé reste à sa place.
          EditorState.lineSeparator.of('\n'),
          keymap.of([{ key: 'Mod-s', run: () => (void enregistrer(), true) }]),
          ecriture(x),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) {
              marquer(chemin, true);
              brouillon();
              bientot(600);
              poignee.value = null;
            }
            if (u.focusChanged) document.body.classList.toggle('edition', vue.hasFocus);
            if (u.selectionSet || u.focusChanged || u.docChanged) requestAnimationFrame(placerBulle);
          }),
          EditorView.domEventHandlers({
            mousedown: () => {
              presse = true;
              const fin = () => ((presse = false), setTimeout(placerBulle));
              addEventListener('mouseup', fin, { once: true });
            },
          }),
        ],
      }),
    });
    ecran.current = vue;
    avantSynchro.add(enregistrer);
    addEventListener('pagehide', partir);
    // Le même fichier peut être ouvert deux fois au plus : le dernier éditeur monté répond.
    const moi: Edition = {
      enregistrer,
      montrerLigne: (n) => {
        const l = vue.state.doc.line(Math.max(1, Math.min(n - lignesTete() + 1, vue.state.doc.lines)));
        vue.dispatch({ effects: EditorView.scrollIntoView(l.from, { y: 'start', yMargin: 72 }) });
      },
      aider: lancerAide,
      ecrire: () => vue.focus(),
    };
    editions.set(chemin, moi);
    const defile = () => ((bulle.value = null), depot.value === null && (poignee.value = null));
    addEventListener('scroll', defile, true);
    if (aEcrire.value === chemin) {
      aEcrire.value = null;
      const vide = vue.state.doc.toString().split('\n').findIndex((l) => /^- \[ \] $/.test(l));
      vue.dispatch({ selection: { anchor: vide < 0 ? 0 : vue.state.doc.line(vide + 1).to } });
      vue.focus();
    }
    return () => {
      avantSynchro.delete(enregistrer);
      removeEventListener('pagehide', partir);
      if (editions.get(chemin) === moi) editions.delete(chemin);
      removeEventListener('scroll', defile, true);
      document.body.classList.remove('edition');
      arret?.abort();
      const c = corps();
      clearTimeout(attente);
      // La vue disparaît : la dernière frappe est écrite à partir de ce qu'elle contenait.
      void travail.then(() => {
        const t = composer(c);
        if (t === base) return;
        return notes.value.has(chemin) ? ecrireNote(chemin, dater(t), base) : creerNote(dossierDe(chemin), nomDe(chemin), t);
      }).then(() => (effacerBrouillon(chemin), marquer(chemin, false))).catch(direErreur);
      vue.destroy();
      ecran.current = null;
    };
  }, [chemin]);
  useEffect(() => recevoir.current(texteNote), [texteNote]);
  // Un lien change d'aspect quand la note visée arrive ou disparaît.
  useEffect(() => ecran.current?.dispatch({ effects: rafraichir.of(null) }), [chemins.value, fichiers.value]);
  // Barre du téléphone posée sur le clavier, qui recouvre le bas de la page sans la réduire.
  useEffect(() => {
    const v = visualViewport;
    if (!v || !petit.value) return;
    const placer = () => document.documentElement.style.setProperty('--clavier', `${Math.max(0, Math.round(innerHeight - v.height - v.offsetTop))}px`);
    placer();
    v.addEventListener('resize', placer);
    v.addEventListener('scroll', placer);
    return () => (v.removeEventListener('resize', placer), v.removeEventListener('scroll', placer));
  }, [petit.value]);

  // ---------- Poignée ----------
  const blocs = () => decouper(ecran.current!.state.doc.toString().split('\n'));
  const cadre = (i: number): { haut: number; bas: number } | null => {
    const v = ecran.current!;
    const b = blocs()[i];
    if (!b) return null;
    const { top } = v.lineBlockAt(v.state.doc.line(b.debut + 1).from);
    const f = v.lineBlockAt(v.state.doc.line(b.fin + 1).from);
    const d = v.documentTop - zone.current!.getBoundingClientRect().top;
    return { haut: top + d, bas: f.bottom + d };
  };
  const survoler = (e: MouseEvent) => {
    const v = ecran.current;
    if (!v || petit.value || e.buttons || depot.value !== null || (e.target as HTMLElement).closest('.poignee')) return;
    const n = v.state.doc.lineAt(v.lineBlockAtHeight(e.clientY - v.documentTop).from).number - 1;
    const i = blocs().findIndex((b) => n >= b.debut && n <= b.fin);
    const c = i < 0 ? null : cadre(i);
    if (c && (poignee.value?.i !== i || poignee.value.y !== c.haut)) poignee.value = { i, y: c.haut };
  };
  const menuAide = (r: Parameters<typeof ouvrirMenu>[0]) => ouvrirMenu(r, [{ titre: 'Sur ce passage', l: AIDES.map(([a, icone]) => ({ nom: SUR_PLACE[a].titre, icone, faire: () => aider.current(a) })) }]);
  const choisirBloc = (i: number) => {
    const v = ecran.current!;
    const b = blocs()[i];
    if (b) v.dispatch({ selection: { anchor: v.state.doc.line(b.fin + 1).to } });
  };
  const menuBloc = (i: number, a: HTMLElement) => {
    const v = ecran.current!;
    const b = blocs()[i];
    if (!b) return;
    const fixe = ['table', 'code', 'img', 'hr'].includes(b.genre);
    const genres: GenreBloc[] = ['p', 'h2', 'h3', 'todo', 'li', 'ol', 'quote', 'callout'];
    const l = b.genre === 'img' ? [] : AIDES.map(([x, icone]): Choisir => ({ nom: SUR_PLACE[x].titre, icone, faire: () => (choisirBloc(i), aider.current(x)) }));
    ouvrirMenu(a, [
      { titre: 'Transformer en', l: fixe ? [] : BLOCS.filter(([, g]) => genres.includes(g as GenreBloc) && g !== b.genre).map(([nom, g, icone]) => ({ nom, icone, faire: () => changerBloc(v, i, g as GenreBloc) })) },
      { titre: 'Bloc', l: [
        { nom: 'Monter', icone: 'arrow-up', faire: () => void placerBloc(v, i, i - 1) },
        { nom: 'Descendre', icone: 'arrow-down', faire: () => void placerBloc(v, i, i + 1) },
        { nom: 'Supprimer', icone: 'trash-2', faire: () => (retirerBloc(v, i), dire('Bloc supprimé.', { action: { nom: 'Annuler', faire: () => void undo(v) } })) },
      ] },
      { titre: 'Assistant', l },
    ]);
  };
  const tire = useRef(false);
  const glisse = useRef<{ de: number; y: number; vers: number; bouge: boolean } | null>(null);
  const tirer = (e: PointerEvent) => {
    const g = glisse.current;
    if (!g || (!g.bouge && Math.abs(e.clientY - g.y) < 5)) return;
    g.bouge = true;
    const y = e.clientY - zone.current!.getBoundingClientRect().top;
    const n = blocs().length;
    let k = 0;
    while (k < n && y > (cadre(k)!.haut + cadre(k)!.bas) / 2) k++;
    g.vers = k > g.de ? k - 1 : k;
    depot.value = k < n ? cadre(k)!.haut : cadre(n - 1)!.bas;
    // Près d'un bord, la page suit.
    const cadreur = zone.current!.closest('.note');
    const b = cadreur?.getBoundingClientRect();
    if (cadreur && b) cadreur.scrollBy(0, e.clientY < b.top + 50 ? -14 : e.clientY > b.bottom - 50 ? 14 : 0);
  };
  const lacher = (annule = false) => {
    const g = glisse.current;
    glisse.current = null;
    depot.value = null;
    if (g?.bouge && !annule && g.vers !== g.de) placerBloc(ecran.current!, g.de, g.vers);
    return g?.bouge;
  };
  const n = notes.value.get(chemin);
  const agir = (f: (v: EditorView) => unknown) => () => {
    const v = ecran.current;
    if (!v) return;
    v.focus();
    f(v);
  };
  const outils: [string, NomIcone, (v: EditorView) => unknown][] = [
    ['Insérer un bloc', 'plus', (v) => {
      // Sur une ligne déjà écrite, le bloc se place après elle : la couper casserait un lien ou une tâche.
      const l = v.state.doc.lineAt(v.state.selection.main.head);
      const insert = l.text.trim() ? '\n\n/' : '/';
      v.dispatch({ changes: { from: l.text.trim() ? l.to : l.from, to: l.to, insert }, selection: { anchor: (l.text.trim() ? l.to : l.from) + insert.length }, userEvent: 'input.type' });
      startCompletion(v);
    }],
    ['Tâche', 'list-todo', basculer('todo')], ['Titre', 'heading-2', basculer('h2')], ['Liste', 'list', basculer('li')], ['Gras', 'bold', entourer('**')], ['Lien', 'link', lier],
    ['Assistant', 'sparkles', () => menuAide({ left: 8, right: 0, top: innerHeight, bottom: innerHeight })], ['Image', 'image', () => choix.current?.click()],
    ['Monter le bloc', 'arrow-up', bouger(-1)], ['Descendre le bloc', 'arrow-down', bouger(1)], ['Annuler', 'undo-2', undo], ['Rétablir', 'rotate-ccw', redo],
  ];
  return (
    <div class="editeur" ref={zone} onMouseMove={survoler} onMouseLeave={() => void (depot.value === null && !zone.current?.contains(document.activeElement?.closest('.poignee') ?? null) && (poignee.value = null))}>
      <div ref={hote} />
      <button type="button" class="suite" tabIndex={-1} aria-label="Écrire à la suite" onClick={agir((v) => {
        const l = v.state.doc.line(v.state.doc.lines);
        if (l.text.trim()) v.dispatch({ changes: { from: l.to, insert: '\n\n' }, selection: { anchor: l.to + 2 }, scrollIntoView: true });
        else v.dispatch({ selection: { anchor: l.to }, scrollIntoView: true });
      })} />
      {poignee.value && (
        <button type="button" class="poignee" style={{ top: `${poignee.value.y}px` }} aria-label="Déplacer ou transformer le bloc" title="Glisser pour déplacer, cliquer pour transformer"
          onPointerDown={(e) => {
            if (e.button) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            glisse.current = { de: poignee.value!.i, y: e.clientY, vers: poignee.value!.i, bouge: false };
          }}
          onPointerMove={tirer}
          onPointerCancel={() => void lacher(true)}
          onPointerUp={() => void (tire.current = Boolean(lacher()))}
          onClick={(e) => {
            // Le clic qui termine un glissement n'ouvre pas le menu.
            if (tire.current) tire.current = false;
            else if (poignee.value) menuBloc(poignee.value.i, e.currentTarget);
          }}><Icone nom="grip-vertical" /></button>
      )}
      {depot.value !== null && <div class="trait-depot" style={{ top: `${depot.value}px` }} />}
      {bulle.value && (
        <div class="bulle" role="toolbar" aria-label="Sélection" style={{ left: `${bulle.value.x}px`, top: `${bulle.value.y}px` }} onMouseDown={surface}>
          <Bic nom="Gras" icone="bold" faire={agir(entourer('**'))} /><Bic nom="Italique" icone="italic" faire={agir(entourer('*'))} /><Bic nom="Lien" icone="link" faire={agir(lier)} />
          <button type="button" class="ui-btn ui-btn--ghost ui-btn--sm" onClick={(e) => menuAide(e.currentTarget)}><Icone nom="sparkles" />Assistant</button>
        </div>
      )}
      <div class="outils" role="toolbar" aria-label="Mise en forme" onPointerDown={surface} onMouseDown={surface}>{outils.map(([nom, icone, f]) => <Bic key={nom} nom={nom} icone={icone} faire={agir(f)} />)}</div>
      <input ref={choix} type="file" accept="image/*" multiple hidden onChange={(e) => {
        const l = [...(e.currentTarget.files ?? [])];
        e.currentTarget.value = '';
        if (l.length) void garderImages(dossierDe(chemin), l).then((f) => f.forEach((y) => ecran.current && poserTexte(ecran.current, `![[${y}]]`)), direErreur);
      }} />
      {tache.value && n && <ModifierTache n={n} t={tache.value} fermer={() => (tache.value = null)} />}
    </div>
  );
}
