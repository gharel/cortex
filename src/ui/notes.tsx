import { signal } from '@preact/signals';
import { lazy, Suspense } from 'preact/compat';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { lancer, travail } from '../assistant.ts';
import type { Action } from '../coeur/ia.ts';
import { dossierDe, joindre, nomDe, nomFichier } from '../coeur/chemins.ts';
import { boite, cocherTache, creerNote, deplacer, dire, direErreur, dossiers, DOSSIERS_NEUFS, liens, notes, supprimerNote, trouver, type Morceau, type NoteLue } from '../etat.ts';
import { aller, Dialogue, Icone, LienNote, ouvrirNote, route, touche } from './commun.tsx';
import { Rendu } from './rendu.tsx';

const Editeur = lazy(() => import('./editeur.tsx'));
const creer = (nom: string, dossier: string) => {
  const n = nomFichier(nom);
  if (!n) return dire('Donne un nom à la note.', { erreur: true });
  void creerNote(dossier, n, `# ${nom.trim()}\n\n`).then((c) => {
    enEdition.value = c;
    ouvrirNote(c);
  }, direErreur);
};
/** Note ouverte en modification ; une note à peine créée s'ouvre ainsi. */
const enEdition = signal<string | null>(null);
export const basculerEdition = (): void => {
  const { chemin } = route.value;
  if (chemin && notes.value.has(chemin)) enEdition.value = enEdition.value === chemin ? null : chemin;
};
/** Boîte « Nouvelle note » : dossier proposé, ou null si elle est fermée. */
export const nouvelle = signal<string | null>(null);
export const proposerNouvelle = (): void => {
  const { chemin } = route.value;
  nouvelle.value = chemin && notes.value.has(chemin) ? dossierDe(chemin) : boite.value;
};

// ---------- Dossiers ----------
interface Noeud {
  nom: string;
  chemin: string;
  notes: NoteLue[];
  enfants: Map<string, Noeud>;
  total: number;
}
function ranger(l: Iterable<NoteLue>): Noeud {
  const racine: Noeud = { nom: '', chemin: '', notes: [], enfants: new Map(), total: 0 };
  for (const n of l) {
    let d = racine;
    d.total++;
    for (const nom of dossierDe(n.chemin).split('/').filter(Boolean)) {
      if (!d.enfants.has(nom)) d.enfants.set(nom, { nom, chemin: joindre(d.chemin, nom), notes: [], enfants: new Map(), total: 0 });
      d = d.enfants.get(nom)!;
      d.total++;
    }
    d.notes.push(n);
  }
  return racine;
}
const parNom = (a: string, b: string) => a.localeCompare(b, 'fr', { numeric: true });
/** Dossiers ouverts ou fermés à la main ; les autres suivent la taille de l'ensemble. */
const plis = signal<Map<string, boolean>>(new Map());
export function deplier(dossier: string): void {
  const m = new Map(plis.value);
  for (let d = dossier; d; d = dossierDe(d)) m.set(d, true);
  plis.value = m;
}

const Surligne = ({ l }: { l: Morceau[] }) => <>{l.map((x, i) => (x.oui ? <mark key={i}>{x.t}</mark> : x.t))}</>;
const cherche = signal('');
const MAX = 50;

function Liste({ courante }: { courante: string | undefined }) {
  const q = cherche.value;
  const r = useMemo(() => (q.trim() ? trouver(q, MAX) : null), [q, notes.value]);
  const racine = useMemo(() => ranger(notes.value.values()), [notes.value]);
  const petit = notes.value.size <= 60;
  useEffect(() => void (courante && deplier(dossierDe(courante))), [courante]);
  const actuelle = (n: NoteLue) => n.chemin === courante && { 'aria-current': 'true' as const };
  const lignes = (l: NoteLue[], p: number) => l.sort((a, b) => parNom(nomDe(a.chemin), nomDe(b.chemin))).map((n) => (
    <button type="button" key={n.chemin} style={{ paddingLeft: `${12 + p * 14}px` }} onClick={() => ouvrirNote(n.chemin)} {...actuelle(n)}><span>{nomDe(n.chemin)}</span></button>
  ));
  const dossier = (d: Noeud, p: number) => {
    const ouvert = plis.value.get(d.chemin) ?? petit;
    return (
      <details key={d.chemin} open={ouvert}>
        <summary class="dossier" style={{ paddingLeft: `${4 + p * 14}px` }} onClick={(e) => {
          e.preventDefault();
          plis.value = new Map(plis.value).set(d.chemin, !ouvert);
        }}><Icone nom="chevron-right" /><span>{d.nom}</span><span class="att" aria-label={d.total > 1 ? `${d.total} notes` : '1 note'}>{d.total}</span></summary>
        {ouvert && <>{[...d.enfants.values()].sort((a, b) => parNom(a.nom, b.nom)).map((x) => dossier(x, p + 1))}{lignes(d.notes, p + 1)}</>}
      </details>
    );
  };
  return (
    <div class="liste pile">
      <div class="rang entre"><h1>Notes</h1><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" title={touche('N')} onClick={proposerNouvelle}><Icone nom="plus" />Nouvelle</button></div>
      <input class="ui-input" id="cherche" type="search" title={touche('K')} placeholder="Chercher dans les notes" aria-label="Chercher dans les notes" value={q} onInput={(e) => (cherche.value = e.currentTarget.value)} />
      <div class="arbre">
        {r ? (
          <>
            {r.total > 0 && <p class="att compte" role="status">{r.total > MAX ? `${r.total} notes trouvées, les ${MAX} plus proches` : r.total > 1 ? `${r.total} notes trouvées` : '1 note trouvée'}</p>}
            {r.liste.map(({ n, titre, extrait }) => (
              <button type="button" class="trouvee" key={n.chemin} onClick={() => ouvrirNote(n.chemin)} {...actuelle(n)}>
                <span><Surligne l={titre} />{extrait.length > 0 && <span class="extrait"><Surligne l={extrait} /></span>}<span class="att sous">{dossierDe(n.chemin).replaceAll('/', ' / ') || 'Sans dossier'}</span></span>
              </button>
            ))}
            {!r.total && <div class="pile"><p class="att" role="status">Aucune note ne contient ces mots.</p><button type="button" onClick={() => creer(q, boite.value)}>Créer « {q.trim()} »</button></div>}
          </>
        ) : <>{[...racine.enfants.values()].sort((a, b) => parNom(a.nom, b.nom)).map((d) => dossier(d, 0))}{lignes(racine.notes, 0)}</>}
        {!r && !notes.value.size && <p class="att">Aucune note pour l’instant.</p>}
      </div>
    </div>
  );
}

// ---------- Boîtes ----------
function NomEtDossier({ titre, bouton, nom: nom0, dossier: d0, valider, fermer }: { titre: string; bouton: string; nom: string; dossier: string; valider: (nom: string, dossier: string) => void; fermer: () => void }) {
  const [nom, poserNom] = useState(nom0);
  const [dossier, poserDossier] = useState(d0);
  const choix = [...new Set(['', ...(dossiers.value.length > 1 ? [] : DOSSIERS_NEUFS), ...dossiers.value, d0])];
  return (
    <Dialogue titre={titre} fermer={fermer}>
      <form class="pile espace" onSubmit={(e) => {
        e.preventDefault();
        if (!nomFichier(nom)) return dire('Donne un nom à la note.', { erreur: true });
        fermer();
        valider(nom, dossier);
      }}>
        <label class="ui-field"><span class="ui-label">Nom</span><input class="ui-input" value={nom} onInput={(e) => poserNom(e.currentTarget.value)} /></label>
        <label class="ui-field"><span class="ui-label">Dossier</span><select class="ui-select" value={dossier} onChange={(e) => poserDossier(e.currentTarget.value)}>{choix.map((d) => <option key={d} value={d}>{d.replaceAll('/', ' / ') || 'Sans dossier'}</option>)}</select></label>
        <div class="rang"><button class="ui-btn">{bouton}</button><button type="button" class="ui-btn ui-btn--outline" onClick={fermer}>Annuler</button></div>
      </form>
    </Dialogue>
  );
}
export const NouvelleNote = () =>
  nouvelle.value === null ? null : <NomEtDossier titre="Nouvelle note" bouton="Créer" nom="" dossier={nouvelle.value} valider={creer} fermer={() => (nouvelle.value = null)} />;

// ---------- Note ouverte ----------
function Feuille({ n }: { n: NoteLue }) {
  const edite = enEdition.value === n.chemin;
  const [boiteOuverte, poserBoite] = useState<'deplacer' | 'supprimer' | 'menu' | null>(null);
  const citent = [...new Set(liens.value.filter(([, b]) => b === n.chemin).map(([a]) => a))];
  const bouton = (icone: 'sparkles' | 'folder' | 'trash-2', t: string, f: () => void, bloque = false) => <button type="button" class="ui-btn ui-btn--outline ui-btn--sm" disabled={bloque} onClick={f}><Icone nom={icone} />{t}</button>;
  const ia = (a: Action, t: string) => bouton('sparkles', t, () => (poserBoite(null), void lancer(a, [n.chemin])), Boolean(travail.value));
  const actions = (
    <>
      <div class="pile"><h3>Assistant</h3>{ia('resumer', 'Résumer la note')}{ia('relier', 'Proposer des liens')}{ia('taches', 'Extraire les tâches')}</div>
      <div class="pile"><h3>Fichier</h3>{bouton('folder', 'Renommer ou déplacer', () => poserBoite('deplacer'))}{bouton('trash-2', 'Supprimer', () => poserBoite('supprimer'))}</div>
    </>
  );
  const fermer = () => poserBoite(null);
  return (
    <>
      <article class="feuille pile">
        <div class="rang entre tete-note">
          <button type="button" class="ui-btn ui-btn--ghost ui-btn--sm retour" onClick={() => aller('notes')}><Icone nom="arrow-left" />Notes</button>
          <span class="att chemin">{n.chemin.replace(/\.md$/i, '').replaceAll('/', ' / ')}</span>
          <div class="rang serre">
            <div class="ui-tabs" role="group" aria-label="Affichage">
              <button type="button" class="ui-tabs__trigger" aria-pressed={!edite} onClick={() => (enEdition.value = null)}>Lire</button>
              <button type="button" class="ui-tabs__trigger" aria-pressed={edite} title={touche('E')} onClick={() => (enEdition.value = n.chemin)}>Modifier</button>
            </div>
            <button type="button" class="ui-btn ui-btn--outline ui-btn--icon menu-note" aria-label="Actions de la note" onClick={() => poserBoite('menu')}><Icone nom="ellipsis" /></button>
          </div>
        </div>
        {travail.value && <p class="att" role="status">{travail.value} : en cours…</p>}
        {edite ? <Suspense fallback={<p class="att">Ouverture de l’éditeur…</p>}><Editeur key={n.chemin} chemin={n.chemin} /></Suspense> : (
          <>
            {!/^# \S/m.test(n.corps) && <h2 class="titre-note">{n.titre}</h2>}
            {n.proprietes.length > 0 && <dl class="props">{n.proprietes.map(([k, v]) => <><dt>{k}</dt><dd><Propriete v={v} /></dd></>)}</dl>}
            <Rendu texte={n.texte} taches={n.taches} cocher={(t, f) => void cocherTache(n.chemin, t, f)} creer={(nom) => creer(nom, dossierDe(n.chemin))} />
          </>
        )}
      </article>
      <aside class="marge" aria-label="Liens et actions de la note">
        <div class="pile"><h3>Citée par</h3><ul class="pile">{citent.map((c) => <li key={c}><LienNote chemin={c} /></li>)}{!citent.length && <li class="att">Aucune note</li>}</ul></div>
        <div class="actions-note">{actions}</div>
      </aside>
      {boiteOuverte === 'menu' && <Dialogue titre={nomDe(n.chemin)} fermer={fermer} bas><div class="actions-menu">{actions}</div><button type="button" class="ui-btn ui-btn--ghost" onClick={fermer}>Fermer</button></Dialogue>}
      {boiteOuverte === 'deplacer' && (
        <NomEtDossier titre="Renommer ou déplacer" bouton="Enregistrer" nom={nomDe(n.chemin)} dossier={dossierDe(n.chemin)} fermer={fermer} valider={(nom, dossier) => {
          const vers = joindre(dossier, `${nomFichier(nom)}.md`);
          if (vers !== n.chemin) void deplacer(n.chemin, vers).then((c) => (dire('C’est fait, les liens sont à jour.'), ouvrirNote(c)), direErreur);
        }} />
      )}
      {boiteOuverte === 'supprimer' && (
        <Dialogue titre={`Supprimer « ${nomDe(n.chemin)} » ?`} fermer={fermer}>
          <p>Elle disparaît de tous tes appareils.</p>
          <div class="rang"><button type="button" class="ui-btn ui-btn--destructive" onClick={() => void supprimerNote(n).then(() => aller('notes'), direErreur)}>Supprimer</button><button type="button" class="ui-btn ui-btn--outline" onClick={fermer}>Annuler</button></div>
        </Dialogue>
      )}
    </>
  );
}
const Propriete = ({ v }: { v: string }) => <>{v.split(/(\[\[[^\]]+\]\])/).map((x) => {
  const m = /^\[\[([^\]|#]+).*\]\]$/.exec(x);
  const c = m && [...notes.value.keys()].find((k) => nomDe(k) === nomDe(m[1]!));
  return c ? <LienNote key={c} chemin={c} nom={nomDe(c)} /> : m ? m[1] : x;
})}</>;

export function Notes() {
  const { chemin } = route.value;
  const n = chemin ? notes.value.get(chemin) : undefined;
  // Quitter une note la referme : la suivante s'ouvre en lecture.
  useEffect(() => () => void (enEdition.value = null), []);
  useEffect(() => void (enEdition.value && enEdition.value !== chemin && (enEdition.value = null)), [chemin]);
  return (
    <section class={`ecran${chemin ? ' lit' : ''}`} id="e-notes">
      <Liste courante={chemin} />
      {n ? <Feuille key={n.chemin} n={n} /> : <div class="feuille pile">{chemin ? <><button type="button" class="ui-btn ui-btn--ghost ui-btn--sm retour" onClick={() => aller('notes')}><Icone nom="arrow-left" />Notes</button><p>Cette note n’est pas sur cet appareil : elle a été déplacée, supprimée, ou n’est pas encore synchronisée.</p></> : <p class="att">Choisis une note dans la liste.</p>}</div>}
    </section>
  );
}
