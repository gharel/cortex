// Versions d'une note : la liste, ce qui a changé depuis, et de quoi reprendre un passage ou toute la version.
import { signal } from '@preact/signals';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { nomDe } from '../coeur/chemins.ts';
import { finDeLigne, separer } from '../coeur/md.ts';
import { DISCRETES, nomChamp, nomValeur } from '../coeur/proprietes.ts';
import { jourLocal } from '../coeur/taches.ts';
import { compter, corpsDe, ecarts, JOURS_GARDES, lu, mots, proprietesChangees, rangs, reprendre, type Ecart, type Morceau, type Mot, type Version } from '../coeur/versions.ts';
import { dater, memeNom, nomDeChemin, nomNote } from '../coffre.ts';
import { dire, direErreur, ecrireNote, notes, synchro, type NoteLue } from '../etat.ts';
import { lister, marqueNommees, nommer, prendre, remettre, restaurerVersion, texteDe, type Liste } from '../versions.ts';
import { Bic, dateLisible, Dialogue, heureLisible, Icone, leJour, ouvrirNote, ouvrirVersions, petit } from './commun.tsx';
import { editions } from './edition.ts';
import { Rendu } from './rendu.tsx';

const capitale = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const jourDe = (v: Version) => jourLocal(new Date(v.quand));
const quandDit = (v: Version) => `${capitale(dateLisible(jourDe(v)))}, ${heureLisible(new Date(v.quand))}`;
const deltaDit = ({ plus, moins }: { plus: number; moins: number }) => (plus + moins ? `${[plus && `+${plus}`, moins && `−${moins}`].filter(Boolean).join(' ')} ${plus + moins > 1 ? 'lignes' : 'ligne'}` : '');

// ---------- Nommer ----------
const aNommer = signal<{ chemin: string; v: Version | null; fini: () => void } | null>(null);
/** Demande un nom, puis garde l'état actuel de la note. */
export async function garderVersion(chemin: string, ici = false): Promise<void> {
  await editions.get(chemin)?.enregistrer();
  aNommer.value = { chemin, v: null, fini: () => dire('Version gardée.', ici ? {} : { action: { nom: 'Voir', faire: () => ouvrirVersions(chemin) } }) };
}
export function NommerVersion() {
  const x = aNommer.value;
  if (!x) return null;
  const fermer = () => void (aNommer.value = null);
  const garder = (nom: string, t: () => void) => (fermer(), void nommer(x.chemin, x.v, nom).then(t, direErreur));
  return (
    <Dialogue titre={!x.v ? 'Garder cette version' : x.v.nom ? 'Renommer cette version' : 'Nommer cette version'} fermer={fermer}>
      <form class="pile espace" onSubmit={(e) => {
        e.preventDefault();
        const nom = String(new FormData(e.currentTarget).get('nom')).trim();
        if (!nom) return dire('Donne un nom à la version.', { erreur: true });
        garder(nom, x.fini);
      }}>
        <label class="ui-field"><span class="ui-label">Nom de la version</span><input class="ui-input" name="nom" autofocus maxLength={80} defaultValue={x.v?.nom ?? ''} placeholder="Envoyée au client" /></label>
        <div class="rang"><button class="ui-btn">Garder</button><button type="button" class="ui-btn ui-btn--outline" onClick={fermer}>Annuler</button>
          {x.v?.nom && <button type="button" class="ui-btn ui-btn--ghost" onClick={() => garder('', () => dire('Nom retiré.'))}>Retirer le nom</button>}</div>
      </form>
    </Dialogue>
  );
}

// ---------- Différences ----------
const Mots = ({ l }: { l: Mot[] }) => <>{l.map((x, i) => (x.s === '-' ? <del key={i}>{x.t}</del> : x.s === '+' ? <ins key={i}>{x.t}</ins> : x.t))}</>;
const MD = ({ m, n }: { m: Morceau; n: number }) => <Rendu texte={m.lignes.join('\n')} decalage={n * 1000} />;
function Passage({ x, n, prendreCe }: { x: Exclude<Ecart, { s: '=' }>; n: number; prendreCe: () => void }) {
  const bouton = (t: string) => <div><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" onClick={prendreCe}><Icone nom="undo-2" />{t}</button></div>;
  if (x.s === '-') return <div class="ecart"><div class="moins" role="deletion"><MD m={x.a} n={n} /></div>{bouton('Reprendre ce passage')}</div>;
  if (x.s === '+') return <div class="ecart"><div class="plus" role="insertion"><MD m={x.b} n={n} /></div></div>;
  const [a, b] = [x.a.lignes.join('\n'), x.b.lignes.join('\n')];
  const t = x.a.bloc.genre === 'table' ? rangs(x.a.lignes, x.b.lignes) : null;
  if (t)
    return (
      <div class="ecart"><div class="tab-zone" tabIndex={0} role="region" aria-label="Tableau modifié"><table>{t.map((r, i) => <tr key={i}>{r.cases.map((c, k) => { const v = lu(c); const d = r.s === '-' ? <del>{v}</del> : r.s === '+' ? <ins>{v}</ins> : v; return i ? <td key={k}>{d}</td> : <th key={k} scope="col">{d}</th>; })}</tr>)}</table></div>{bouton('Reprendre ce tableau')}</div>
    );
  if (['code', 'img', 'hr', 'table'].includes(x.a.bloc.genre)) return <div class="ecart"><div class="moins" role="deletion"><MD m={x.a} n={n} /></div><div class="plus" role="insertion"><MD m={x.b} n={n + 0.5} /></div>{bouton('Reprendre ce passage')}</div>;
  const g = `t-${x.a.bloc.genre}`;
  if (lu(a) === lu(b)) {
    const faite = /^\s*[-*+] \[[xX]\]/.test(b);
    return <div class="ecart"><MD m={x.b} n={n} /><p class="att">{x.b.bloc.genre !== 'todo' || faite === /^\s*[-*+] \[[xX]\]/.test(a) ? 'Seuls un lien, une date ou la mise en forme ont changé.' : faite ? 'Cochée depuis.' : 'Décochée depuis.'}</p>{bouton('Reprendre ce passage')}</div>;
  }
  const m = mots(a, b);
  return <div class="ecart"><p class={g}><Mots l={m.avant} /></p><p class={g}><Mots l={m.apres} /></p>{bouton('Reprendre ce passage')}</div>;
}
function Differences({ n, v, texte }: { n: NoteLue; v: Version; texte: string }) {
  const nom = (t: string) => memeNom(n.chemin)(t) || memeNom(v.chemin)(t);
  const l = useMemo(() => ecarts(corpsDe(texte, nom), corpsDe(n.texte, nom)), [texte, n.texte]);
  const props = proprietesChangees(texte, n.texte, [...DISCRETES, 'transcription', 'page']);
  if (nomDe(v.chemin) !== nomDe(n.chemin)) props.unshift({ cle: 'title', avant: nomDe(v.chemin), apres: nomDe(n.chemin) });
  const dit = (x: string) => (/^\d{4}-\d\d-\d\d$/.test(x) ? dateLisible(x) : nomValeur(x)) || 'vide';
  const reprendreUn = async (i: number) => {
    const actuel = notes.value.get(n.chemin);
    if (actuel?.texte !== n.texte) return dire('La note vient de changer : réessaie.');
    await prendre(n.chemin);
    const { tete, corps } = separer(n.texte, nom);
    const nl = finDeLigne(n.texte);
    const neuf = dater(`${tete}${reprendre(corps.replace(/\r\n/g, '\n').split('\n'), l, i).join(nl)}`);
    const ecrit = await ecrireNote(n.chemin, neuf, n.texte);
    dire('Passage repris dans la note.', { action: { nom: 'Annuler', faire: () => void ecrireNote(n.chemin, n.texte, ecrit).catch(direErreur) } });
  };
  if (!props.length && l.every((x) => x.s === '=')) return <p class="vide">Cette version est identique à la note actuelle.</p>;
  // Autour de chaque changement, le bloc voisin et les titres situent ; le reste est résumé en une ligne.
  const montre = (i: number) => l[i]!.s !== '=' || (l[i - 1] && l[i - 1]!.s !== '=') || (l[i + 1] && l[i + 1]!.s !== '=') || ['h1', 'h2', 'h3'].includes((l[i] as { b: Morceau }).b.bloc.genre);
  return (
    <>
      <p class="att legende"><del>Texte de cette version, disparu depuis</del> <ins>Texte ajouté depuis</ins></p>
      {props.length > 0 && <div class="ecart"><strong>Propriétés</strong>{props.map((p) => <p key={p.cle}>{p.cle === 'title' ? 'Nom' : nomChamp(p.cle)} : <del>{dit(p.avant)}</del> <ins>{dit(p.apres)}</ins></p>)}</div>}
      {l.map((x, i) => {
        if (!montre(i)) return i && !montre(i - 1) ? null : <p class="att saut" key={i}>Passage identique</p>;
        return x.s === '=' ? <MD key={i} m={x.b} n={i} /> : <Passage key={i} x={x} n={i} prendreCe={() => void reprendreUn(i).catch(direErreur)} />;
      })}
    </>
  );
}

// ---------- Écran ----------
const LOT = 25;
export function Versions({ chemin, version }: { chemin: string; version: string | undefined }) {
  const n = notes.value.get(chemin);
  const [liste, poserListe] = useState<Liste | null>(null);
  const [textes, poserTextes] = useState<ReadonlyMap<string, string | null>>(new Map());
  const [nb, poserNb] = useState(LOT);
  const [nommees, poserNommees] = useState(false);
  const [entier, poserEntier] = useState(false);
  const [occupe, poserOccupe] = useState(false);
  const marque = `${n?.sha}|${marqueNommees()}|${synchro.value.quand?.getTime()}`;
  useEffect(() => {
    let fini = false;
    void lister(chemin).then((l) => !fini && poserListe(l), direErreur);
    return () => void (fini = true);
  }, [chemin, marque]);
  // Textes lus quelques-uns à la fois : ils servent à compter les lignes changées, puis à comparer.
  useEffect(() => {
    let fini = false;
    const aLire = (liste?.versions ?? []).filter((v, i) => (i <= nb || v.id === version || v.nom) && !textes.has(v.id));
    const lus = new Map(textes);
    const un = async (): Promise<void> => {
      const v = aLire.shift();
      if (!v || fini) return;
      const t = await texteDe(v).catch(() => undefined);
      if (t !== undefined && !fini) poserTextes(new Map(lus.set(v.id, t)));
      return un();
    };
    void Promise.all([un(), un(), un(), un()]);
    return () => void (fini = true);
  }, [liste, nb, version]);
  if (!n) return null;

  // Une version vide (la note n'existait pas) ou identique à la précédente n'apprend rien.
  const utiles = (liste?.versions ?? []).filter((v, i, l) => {
    const t = textes.get(v.id);
    const avant = l[i + 1];
    return v.nom || (t !== null && (t === undefined || !avant || textes.get(avant.id) !== t));
  });
  const vues = utiles.slice(0, nb).filter((v) => !nommees || v.nom);
  const pareil = (v: Version) => { const t = textes.get(v.id); const d = t != null && compter(t, n.texte); return d && !d.plus && !d.moins; };
  const parDefaut = petit.value ? undefined : utiles.find((v) => typeof textes.get(v.id) === 'string' && !pareil(v));
  const v = version === 'actuelle' ? undefined : version ? liste?.versions.find((x) => x.id === version) : parDefaut;
  const texte = v && textes.get(v.id);
  const jours = [...new Set(vues.map(jourDe))];
  const delta = (x: Version): string => {
    const [t, avant] = [textes.get(x.id), utiles[utiles.indexOf(x) + 1]];
    if (typeof t !== 'string') return '';
    if (!avant) return liste?.suite ? '' : 'création';
    const a = textes.get(avant.id);
    return typeof a === 'string' ? deltaDit(compter(a, t)) : '';
  };
  const choisir = (id: string) => ouvrirVersions(chemin, id);
  const plus = () => {
    poserNb(nb + LOT);
    if (liste?.suite && utiles.length <= nb + LOT) {
      poserOccupe(true);
      void lister(chemin, true).then(poserListe, direErreur).finally(() => poserOccupe(false));
    }
  };
  const derniere = utiles[0] && textes.get(utiles[0].id);
  const depuis = typeof derniere === 'string' ? deltaDit(compter(derniere, n.texte)) : '';
  const restaurer = async () => {
    if (!v || typeof texte !== 'string') return;
    const retour = await restaurerVersion(chemin, remettre(v, texte, chemin));
    ouvrirNote(chemin);
    dire(`Version ${v.nom ? `« ${v.nom} »` : `${leJour(jourDe(v)).replace(/^le /, 'du ')}`} restaurée. L’état d’avant est gardé.`, { action: { nom: 'Annuler', faire: () => void retour().catch(direErreur) } });
  };
  const panneau = (
    <>
      <div class="rang entre"><h2>Versions</h2>{!petit.value && <Bic nom="Fermer les versions" icone="x" faire={() => ouvrirNote(chemin)} />}</div>
      <button type="button" class="el ver" onClick={() => (petit.value ? ouvrirNote(chemin) : choisir('actuelle'))} {...(!v && !petit.value && { 'aria-current': 'true' as const })}><Icone nom="file-text" /><span><strong>Version actuelle</strong><small class="att">{depuis ? `${depuis} depuis la dernière version` : 'Identique à la dernière version'}</small></span></button>
      <div class="rang"><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" onClick={() => void garderVersion(chemin, true).catch(direErreur)}><Icone nom="bookmark" />Garder cette version</button>
        <label class="rang coche"><input type="checkbox" checked={nommees} onChange={(e) => poserNommees(e.currentTarget.checked)} />Nommées seulement</label></div>
      {liste?.coupe && <p class="att" role="status">Ton dépôt ne répond pas : seules les versions de cet appareil s’affichent.</p>}
      {jours.map((j) => (
        <div class="nav" key={j}><h3>{capitale(dateLisible(j))}</h3>
          {vues.filter((x) => jourDe(x) === j).map((x) => (
            <button type="button" class="el ver" key={x.id} onClick={() => choisir(x.id)} {...(x === v && { 'aria-current': 'true' as const })}><Icone nom={x.nom ? 'bookmark' : 'clock'} />
              <span><strong>{x.nom || heureLisible(new Date(x.quand))}</strong><small class="att">{[x.nom && heureLisible(new Date(x.quand)), x.appareil || 'autre outil', delta(x)].filter(Boolean).join(', ')}</small></span></button>
          ))}</div>
      ))}
      {!vues.length && <p class="vide" role="status">{!liste ? 'Lecture des versions…' : nommees ? 'Aucune version nommée. « Garder cette version » en crée une.' : 'Aucune version pour l’instant. La première arrive dès que tu modifies la note.'}</p>}
      {(utiles.length > nb || liste?.suite) && !nommees && <div><button type="button" class="ui-btn ui-btn--ghost ui-btn--sm" disabled={occupe} onClick={plus}>{occupe ? 'Lecture…' : 'Voir les versions plus anciennes'}</button></div>}
      <p class="att">Cortex crée une version à chaque période d’écriture. {synchro.value.etat === 'non' ? `Elles restent ${JOURS_GARDES} jours sur cet appareil ; celles que tu nommes ne s’effacent pas. Avec la synchro, toutes seraient gardées dans ton dépôt.` : 'Elles viennent de ton dépôt et y restent toutes.'}</p>
    </>
  );
  if (petit.value && !version)
    return <div class="scene"><section class="ecran" aria-label="Versions"><div><button type="button" class="ui-btn ui-btn--ghost ui-btn--sm retour" onClick={() => ouvrirNote(chemin)}><Icone nom="arrow-left" />Note</button></div><h1 class="petit-titre">{nomNote(n)}</h1><div class="col">{panneau}</div></section></div>;
  return (
    <div class={`volets${petit.value ? '' : ' avec vers'}`}>
      <article class="note version" aria-label={v ? `Version ${v.nom || quandDit(v)}` : 'Version actuelle'}>
        <div class="corps">
          {petit.value && <div><button type="button" class="ui-btn ui-btn--ghost ui-btn--sm retour" onClick={() => choisir('')}><Icone nom="arrow-left" />Versions</button></div>}
          {v ? (
            <>
              <p class="att">{nomDeChemin(chemin)}</p>
              <div class="bandeau-v">
                <div><h1>{v.nom || quandDit(v)}</h1><p class="att">{v.nom && `${quandDit(v)}, `}{v.appareil ? `${v.nom ? 'écrite' : 'Écrite'} sur ${v.appareil}` : `${v.nom ? 'écrite' : 'Écrite'} avec un autre outil`}</p></div>
                <div class="rang"><button type="button" class="ui-btn" disabled={typeof texte !== 'string'} onClick={() => void restaurer().catch(direErreur)}><Icone nom="rotate-ccw" />Restaurer</button>
                  <button type="button" class="ui-btn ui-btn--outline" disabled={typeof texte !== 'string'} onClick={() => void (aNommer.value = { chemin, v, fini: () => dire('Nom enregistré.') })}><Icone nom="bookmark" />{v.nom ? 'Renommer' : 'Nommer'}</button></div>
              </div>
              <div class="ui-tabs" role="group" aria-label="Affichage de la version">{([[false, 'Différences'], [true, 'Version entière']] as const).map(([k, t]) => <button type="button" key={t} class="ui-tabs__trigger" aria-pressed={entier === k} onClick={() => poserEntier(k)}>{t}</button>)}</div>
              <div class="fil-v">{typeof texte !== 'string' ? <p class="att" role="status">{texte === null ? 'La note n’existait pas à ce moment-là.' : 'Lecture de la version…'}</p> : entier ? <Rendu texte={separer(texte, (t) => memeNom(chemin)(t) || memeNom(v.chemin)(t)).corps} /> : <Differences n={n} v={v} texte={texte} />}</div>
            </>
          ) : (
            <>
              <div class="bandeau-v"><div><h1>{nomNote(n)}</h1><p class="att">Version actuelle. Choisis une version pour voir ce qui a changé depuis.</p></div></div>
              <div class="fil-v"><Rendu texte={separer(n.texte, memeNom(chemin)).corps} /></div>
            </>
          )}
        </div>
      </article>
      {!petit.value && <aside class="marge" aria-label="Versions">{panneau}</aside>}
    </div>
  );
}
