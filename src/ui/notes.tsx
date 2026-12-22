// Dossiers, favoris, vues et étiquettes ; écran Notes ; création d'une note.
import { signal } from '@preact/signals';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { dossierDe, joindre, nomDe, nomFichier } from '../coeur/chemins.ts';
import { nomValeur } from '../coeur/proprietes.ts';
import { teinteStatut, teinteType } from '../coeur/teintes.ts';
import { plurielType, valeur } from '../coeur/vues.ts';
import { creerDepuis, dossierPour, favoris, modeleDe, modeles, nomDeChemin, nomNote, nomTri, vuesVisibles, type Modele } from '../coffre.ts';
import { boite, dateDe, direErreur, dire, dossierModeles, dossiers, DOSSIERS_NEUFS, enLignes, estModele, notes, recentes, viserMedia, type NoteLue } from '../etat.ts';
import { aller, Bic, dateCourte, dateLisible, Dialogue, Icone, ICONE_TYPE, Jeton, LienNote, lisibleChemin, Media, ouvrirNote, petit, route, suivre, touche, type NomIcone } from './commun.tsx';
import { aEcrire } from './edition.ts';
import { propsOuvertes, Volets } from './note.tsx';
import { useMorceaux } from './morceaux.tsx';
import { reglerVue } from './vues.tsx';

// ---------- Nouvelle note ----------
interface Neuve {
  titre: string;
  dossier: string;
  type: string;
  /** Titre de la boîte quand le modèle est déjà choisi par l'endroit d'où l'on vient. */
  intitule?: string;
  /** Propriétés remplies d'avance. */
  props?: Record<string, string>;
}
/** Boîte « Nouvelle note », ou null si elle est fermée. */
const neuve = signal<Neuve | null>(null);
export function proposerNouvelle(x: Partial<Neuve> = {}): void {
  const { chemin } = route.value;
  const ici = chemin && notes.value.has(chemin) && !estModele(chemin) ? dossierDe(chemin) : '';
  neuve.value = { titre: '', type: '', dossier: x.type ? dossierPour(x.type) : ici || boite.value, ...x };
}
export async function creerEtOuvrir(titre: string, dossier: string, m: Modele | null = null, props: Record<string, string> = {}): Promise<void> {
  try {
    const c = await creerDepuis(m, titre, dossier, props);
    aEcrire.value = c;
    // Née d'un modèle, elle montre d'emblée ce qu'il reste à remplir ; sur téléphone, le texte garde la place.
    if (m && !petit.value) propsOuvertes.value = new Set([...propsOuvertes.value, c]);
    ouvrirNote(c);
  } catch (e) {
    direErreur(e);
  }
}
function Boite({ x }: { x: Neuve }) {
  const [v, poser] = useState(x);
  const fermer = () => void (neuve.value = null);
  const choix = [...new Set([v.dossier, ...(dossiers.value.length > 1 ? [] : DOSSIERS_NEUFS), ...dossiers.value, ''])];
  const icone = (m: Modele): NomIcone => ICONE_TYPE[m.type] ?? 'file-text';
  return (
    <Dialogue titre={v.intitule ?? 'Nouvelle note'} fermer={fermer}>
      <form class="pile espace" onSubmit={(e) => {
        e.preventDefault();
        if (!nomFichier(v.titre)) return dire('Donne un nom à la note.', { erreur: true });
        fermer();
        void creerEtOuvrir(v.titre, v.dossier, modeles.value.find((m) => m.nom === v.type) ?? modeleDe(v.type) ?? null, v.props);
      }}>
        <label class="ui-field"><span class="ui-label">Titre</span><input class="ui-input" autofocus value={v.titre} onInput={(e) => poser({ ...v, titre: e.currentTarget.value })} /></label>
        {!v.intitule && <div class="ui-field"><span class="ui-label" id="l-modele">Modèle{dossierModeles.value && `, lu dans ${lisibleChemin(dossierModeles.value)}`}</span>
          <div class="modeles" role="group" aria-labelledby="l-modele">
            <button type="button" aria-pressed={!v.type} onClick={() => poser({ ...v, type: '' })}><Icone nom="file-text" />Vide</button>
            {modeles.value.map((m) => <button type="button" key={m.nom} data-t={teinteType(m.type)} aria-pressed={v.type === m.nom || (Boolean(m.type) && v.type === m.type)} onClick={() => poser({ ...v, type: m.nom, dossier: m.type ? dossierPour(m.type) : v.dossier })}><Icone nom={icone(m)} />{m.nom}</button>)}
          </div></div>}
        <label class="ui-field"><span class="ui-label">Dossier</span><select class="ui-select" value={v.dossier} onChange={(e) => poser({ ...v, dossier: e.currentTarget.value })}>{choix.map((d) => <option key={d} value={d}>{lisibleChemin(d) || 'Racine du coffre'}</option>)}</select></label>
        <div class="rang"><button class="ui-btn">Créer</button><button type="button" class="ui-btn ui-btn--outline" onClick={fermer}>Annuler</button></div>
      </form>
    </Dialogue>
  );
}
export const NouvelleNote = () => (neuve.value ? <Boite x={neuve.value} /> : null);

// ---------- Dossiers ----------
interface Noeud {
  nom: string;
  chemin: string;
  notes: NoteLue[];
  enfants: Map<string, Noeud>;
  total: number;
}
function ranger(l: Iterable<NoteLue>, vides: string[]): Noeud {
  const racine: Noeud = { nom: '', chemin: '', notes: [], enfants: new Map(), total: 0 };
  const descendre = (chemin: string, un: number) => {
    let d = racine;
    d.total += un;
    for (const nom of chemin.split('/').filter(Boolean)) {
      if (!d.enfants.has(nom)) d.enfants.set(nom, { nom, chemin: joindre(d.chemin, nom), notes: [], enfants: new Map(), total: 0 });
      d = d.enfants.get(nom)!;
      d.total += un;
    }
    return d;
  };
  vides.forEach((c) => descendre(c, 0));
  for (const n of l) descendre(dossierDe(n.chemin), 1).notes.push(n);
  return racine;
}
const parNom = (a: string, b: string) => a.localeCompare(b, 'fr', { numeric: true });
/** Dossiers ouverts à la main, ou parce qu'ils contiennent la note affichée. Les autres restent repliés. */
const plis = signal<Map<string, boolean>>(new Map());
export function deplier(dossier: string): void {
  const m = new Map(plis.value);
  for (let d = dossier; d; d = dossierDe(d)) m.set(d, true);
  plis.value = m;
}
const DATE = /^\d{4}-\d\d-\d\d$/;
const actuelle = (oui: boolean) => oui && { 'aria-current': 'page' as const };

function LigneNote({ chemin, p = 0, icone }: { chemin: string; p?: number; icone?: NomIcone }) {
  const n = notes.value.get(chemin);
  const type = n && !estModele(chemin) ? valeur(n, 'type') : '';
  return (
    <button type="button" class="el" {...(ICONE_TYPE[type] && { 'data-t': teinteType(type) })} data-lien={chemin} style={{ paddingLeft: `${10 + p * 14}px` }} onClick={(e) => suivre(e, chemin)} {...actuelle(route.value.chemin === chemin)}>
      <Icone nom={icone ?? ICONE_TYPE[type] ?? 'file-text'} /><span>{nomDeChemin(chemin)}{!chemin.includes('/') && <span class="att">.md</span>}</span>
    </button>
  );
}
function Feuilles({ d, p }: { d: Noeud; p: number }) {
  const l = useMemo(() => [...d.notes].sort((a, b) => parNom(nomDe(a.chemin), nomDe(b.chemin))), [d]);
  // La note ouverte est toujours là, même loin dans un grand dossier.
  const i = l.findIndex((n) => n.chemin === route.value.chemin);
  const [vues, suite] = useMorceaux(l, Math.max(60, i + 20), d.chemin);
  return <>{vues.map((n) => <LigneNote key={n.chemin} chemin={n.chemin} p={p} />)}{suite}</>;
}
/** Vues et favoris : hors de la partie qui défile, une note ouverte au fond d'un dossier ne les chasse plus. */
export function Reperes() {
  const { ecran, mode } = route.value;
  const f = favoris.value.filter((c) => notes.value.has(c));
  return (
    <div class="reperes">
      <nav class="nav" aria-label="Vues"><h2>Vues<Bic nom="Nouvelle vue" icone="plus" faire={() => reglerVue()} /></h2>
        {vuesVisibles.value.map((v) => <button type="button" class="el" data-t={teinteType(v.type)} key={v.id} onClick={() => aller(`vue/${encodeURIComponent(v.id)}`)} {...actuelle(ecran === 'vue' && mode === v.id)}><Icone nom="table" /><span>{v.nom}</span></button>)}
        {notes.value.size > 0 && <button type="button" class="el" onClick={() => aller('liste')} {...actuelle(ecran === 'liste')}><Icone nom="list" /><span>Toutes les notes</span></button>}</nav>
      {f.length > 0 && <nav class="nav" aria-label="Favoris"><h2>Favoris</h2>{f.map((c) => <LigneNote key={c} chemin={c} icone="star" />)}</nav>}
    </div>
  );
}
export function Arbre() {
  const { chemin, ecran, mode } = route.value;
  const racine = useMemo(() => ranger(notes.value.values(), notes.value.size ? dossiers.value : []), [notes.value, dossiers.value]);
  useEffect(() => {
    if (!chemin) return;
    deplier(dossierDe(chemin));
    if (!petit.value) requestAnimationFrame(() => document.querySelector('.defile [aria-label=Dossiers] [aria-current=page]')?.scrollIntoView({ block: 'nearest' }));
  }, [chemin]);
  const dossier = (d: Noeud, p: number) => {
    const ouvert = plis.value.get(d.chemin) ?? false;
    return (
      <div key={d.chemin} class="branche">
        <button type="button" class="el" aria-expanded={ouvert} style={{ paddingLeft: `${10 + p * 14}px` }} onClick={() => void (plis.value = new Map(plis.value).set(d.chemin, !ouvert))}>
          <span class="fl"><Icone nom="chevron-right" /></span><span>{d.nom}</span>{d.total > 0 && <span class="att" aria-label={d.total > 1 ? `${d.total} notes` : '1 note'}>{d.total}</span>}
        </button>
        {ouvert && <>{[...d.enfants.values()].sort((a, b) => parNom(a.nom, b.nom)).map((x) => dossier(x, p + 1))}{feuilles(d, p + 1)}</>}
      </div>
    );
  };
  const feuilles = (d: Noeud, p: number) => <Feuilles key={`${d.chemin}/`} d={d} p={p} />;
  const etiquettes = useMemo(() => {
    const m = new Map<string, number>();
    for (const n of notes.value.values()) if (!estModele(n.chemin)) for (const t of new Set(n.etiquettes)) m.set(t, (m.get(t) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1] || parNom(a[0], b[0])).slice(0, 24);
  }, [notes.value]);
  return (
    <>
      <nav class="nav" aria-label="Dossiers"><h2>Dossiers{!petit.value && <Bic nom={`Nouvelle note (${touche('N')})`} icone="plus" faire={() => proposerNouvelle()} />}</h2>
        {[...racine.enfants.values()].sort((a, b) => parNom(a.nom, b.nom)).map((d) => dossier(d, 0))}{feuilles(racine, 0)}
        {!notes.value.size && <p class="att creux">Aucune note pour l’instant.</p>}</nav>
      {etiquettes.length > 0 && <nav class="nav" aria-label="Étiquettes"><h2>Étiquettes</h2><div class="rang creux">{etiquettes.map(([t, n]) => <button type="button" class="puce" key={t} onClick={() => aller(`etiquette/${encodeURIComponent(t)}`)} {...actuelle(ecran === 'etiquette' && mode === t)}>#{t} <span class="att">{n}</span></button>)}</div></nav>}
    </>
  );
}

// ---------- Cartes ----------
const IMAGE = /\.(png|jpe?g|gif|webp|svg|avif)$/i;
export function CarteNote({ n }: { n: NoteLue }) {
  const cible = [...n.corps.matchAll(/!\[\[([^\]|#]+)|!\[[^\]]*\]\((?![a-z]+:)([^)\s]+)\)/gi)].map((m) => viserMedia((m[1] ?? m[2]!).trim())).find((c) => c && IMAGE.test(c));
  const etat = valeur(n, 'statut_projet') || valeur(n, 'statut_client');
  const jour = valeur(n, 'echeance') || valeur(n, 'prochaine_action');
  const type = valeur(n, 'type');
  const corps = enLignes(n.corps);
  return (
    <button type="button" class="carte-note" data-lien={n.chemin} onClick={(e) => suivre(e, n.chemin)}>
      <span class={`visuel${cible ? ` image${/\.svg$/i.test(cible) ? ' dessin' : ''}` : ''}`} data-t={teinteType(type)} aria-hidden="true">{cible ? <Media chemin={cible} /> : <><Jeton type={type} /><span class="lignes">{corps.slice(0, 240) || 'Note vide'}</span></>}</span>
      <span class="pied-carte"><strong>{nomNote(n)}</strong>{etat || DATE.test(jour) ? <span class="rang">{etat && <span class="puce fixe" data-t={teinteStatut(etat)}>{nomValeur(etat)}</span>}{DATE.test(jour) && <span class="att phrase">{dateLisible(jour)}</span>}</span> : <span class="att">{lisibleChemin(dossierDe(n.chemin)) || 'Racine du coffre'}</span>}</span>
    </button>
  );
}

// ---------- Écrans ----------
export const Retour = () => (petit.value ? <button type="button" class="ui-btn ui-btn--ghost ui-btn--sm retour" onClick={() => aller('notes')}><Icone nom="arrow-left" />Notes</button> : null);

const Reprendre = () => <div class="rang entre"><h2>Reprendre</h2><button type="button" class="ui-btn ui-btn--ghost ui-btn--sm" onClick={() => aller('liste')}>Voir toutes les notes</button></div>;
export function Notes() {
  if (route.value.chemin) return <Volets chemin={route.value.chemin} />;
  const tete = <div class="rang entre"><h1>Notes</h1><button type="button" class="ui-btn ui-btn--outline" title={touche('N')} onClick={() => proposerNouvelle({ dossier: boite.value })}><Icone nom="plus" />Nouvelle</button></div>;
  if (petit.value)
    return (
      <div class="scene"><section class="ecran">
        {tete}
        {recentes.value.length > 0 && <div class="pile"><Reprendre /><div class="reprendre">{recentes.value.map((n) => <CarteNote key={n.chemin} n={n} />)}</div></div>}
        <div class="arbre-tel"><Reperes /><Arbre /></div>
      </section></div>
    );
  return (
    <div class="scene"><section class="ecran">
      {tete}
      {recentes.value.length > 0 ? <div class="pile"><Reprendre /><div class="galerie">{recentes.value.map((n) => <CarteNote key={n.chemin} n={n} />)}</div></div>
        : <p class="vide">Tes notes récentes s’affichent ici. Crée la première, ou pars d’un modèle.</p>}
      <div class="pile"><h2>Partir d’un modèle</h2><div class="rang">{modeles.value.map((m) => <button type="button" class="ui-btn ui-btn--outline" data-t={teinteType(m.type)} key={m.nom} onClick={() => proposerNouvelle({ type: m.nom, dossier: m.type ? dossierPour(m.type) : boite.value })}><Icone nom={ICONE_TYPE[m.type] ?? 'file-text'} />{m.nom}</button>)}</div></div>
    </section></div>
  );
}
/** Filtres gardés tant que l'application est ouverte : revenir d'une note retrouve la même liste. */
const tri = signal({ type: '', dossier: '', etiquette: '', ordre: 'date' });
export function Liste() {
  const c = tri.value;
  const poser = (x: Partial<typeof c>) => void (tri.value = { ...c, ...x });
  const toutes = useMemo(() => [...notes.value.values()].filter((n) => !estModele(n.chemin)), [notes.value]);
  const compter = (f: (n: NoteLue) => string[]) => {
    const m = new Map<string, number>();
    for (const n of toutes) for (const x of new Set(f(n))) if (x) m.set(x, (m.get(x) ?? 0) + 1);
    return [...m].sort((a, b) => parNom(a[0], b[0]));
  };
  // Un dossier compte aussi ce que contiennent ses sous-dossiers.
  const parents = (n: NoteLue) => { const l: string[] = []; for (let d = dossierDe(n.chemin); d; d = dossierDe(d)) l.push(d); return l; };
  const [types, places, marques] = useMemo(() => [compter((n) => [valeur(n, 'type')]), compter(parents), compter((n) => n.etiquettes)] as const, [toutes]);
  const l = toutes.filter((n) => (!c.type || valeur(n, 'type') === c.type) && (!c.dossier || n.chemin.startsWith(`${c.dossier}/`)) && (!c.etiquette || n.etiquettes.includes(c.etiquette)))
    .sort((a, b) => (c.ordre === 'date' ? dateDe(b).localeCompare(dateDe(a)) : 0) || parNom(nomTri(a), nomTri(b)));
  const [vus, suite] = useMorceaux(l, 60, Object.values(c).join('|'));
  const filtre = Boolean(c.type || c.dossier || c.etiquette);
  const Filtre = (k: 'type' | 'dossier' | 'etiquette', nom: string, x: readonly [string, number][], dit: (x: string) => string) => x.length > 0 && (
    <select class="ui-select" aria-label={`Filtrer par ${nom.toLowerCase()}`} value={c[k]} onChange={(e) => poser({ [k]: e.currentTarget.value })}><option value="">{nom}</option>{c[k] && !x.some(([y]) => y === c[k]) && <option value={c[k]}>{dit(c[k])}</option>}{x.map(([y, nb]) => <option key={y} value={y}>{dit(y)} ({nb})</option>)}</select>
  );
  return (
    <div class="scene"><section class="ecran">
      <Retour />
      <div><h1>Toutes les notes</h1><p class="att" role="status">{filtre ? `${l.length} sur ${toutes.length}` : toutes.length} {toutes.length > 1 ? 'notes' : 'note'}</p></div>
      <div class="filtres quatre">
        {Filtre('type', 'Type', types, plurielType)}
        {Filtre('dossier', 'Dossier', places, lisibleChemin)}
        {Filtre('etiquette', 'Étiquette', marques, (x) => `#${x}`)}
        <select class="ui-select" aria-label="Trier" value={c.ordre} onChange={(e) => poser({ ordre: e.currentTarget.value })}><option value="date">Plus récentes d’abord</option><option value="nom">Par nom</option></select>
      </div>
      {l.length > 0 ? <ul class="ui-card liste-notes">{vus.map((n) => {
        const type = valeur(n, 'type');
        const etat = valeur(n, 'statut_projet') || valeur(n, 'statut_client');
        const j = dateDe(n).slice(0, 10);
        return (
          <li class="ligne" key={n.chemin} data-t={teinteType(type)}>
            <Icone nom={ICONE_TYPE[type] ?? 'file-text'} />
            <div><LienNote chemin={n.chemin} /><p class="att">{lisibleChemin(dossierDe(n.chemin)) || 'Racine du coffre'}{n.etiquettes.slice(0, 3).map((t) => ` #${t}`).join('')}</p></div>
            {etat && <span class="puce fixe" data-t={teinteStatut(etat)}>{nomValeur(etat)}</span>}
            {DATE.test(j) && <span class="att jr">{dateCourte(j)}</span>}
          </li>
        );
      })}</ul> : <div class="vide rang entre"><span>{filtre ? 'Aucune note avec ces filtres.' : 'Aucune note pour l’instant.'}</span>{filtre && <button type="button" class="ui-btn ui-btn--outline ui-btn--sm" onClick={() => poser({ type: '', dossier: '', etiquette: '' })}>Tout afficher</button>}</div>}
      {suite}
    </section></div>
  );
}
export function Etiquette({ nom }: { nom: string }) {
  const l = [...notes.value.values()].filter((n) => !estModele(n.chemin) && n.etiquettes.includes(nom)).sort((a, b) => parNom(nomTri(a), nomTri(b)));
  const [vus, suite] = useMorceaux(l, 24, nom);
  return (
    <div class="scene"><section class="ecran">
      <Retour />
      <div><h1>#{nom}</h1><p class="att">{l.length > 1 ? `${l.length} notes` : l.length ? '1 note' : 'Aucune note'}</p></div>
      <div class="galerie">{vus.map((n) => <CarteNote key={n.chemin} n={n} />)}</div>{suite}
    </section></div>
  );
}
