// Vues : les notes d'un même type en tableau, kanban, calendrier ou galerie. Modifier une case modifie la note.
import { useState } from 'preact/hooks';
import { nomChamp, nomValeur } from '../coeur/proprietes.ts';
import { jourLocal, plusJours } from '../coeur/taches.ts';
import { CHOIX_VUE, trier, valeur, type Affichage, type Choix, type Vue as TVue } from '../coeur/vues.ts';
import { changerPropriete, dossierPour, modeleDe, nomDeChemin, nomNote, valeursDe, vues } from '../coffre.ts';
import { actives, direErreur, viser, type NoteLue } from '../etat.ts';
import { regler, reglages } from '../reglages.ts';
import { Bic, dateLisible, Icone, leJour, LienNote, lisibleChemin, petit, suivre, type NomIcone } from './commun.tsx';
import { CarteNote, proposerNouvelle, Retour } from './notes.tsx';
import { ChampPropriete } from './note.tsx';

const AFFICHAGES: [Affichage, string, NomIcone][] = [['tableau', 'Tableau', 'table'], ['kanban', 'Kanban', 'columns-3'], ['calendrier', 'Calendrier', 'calendar'], ['galerie', 'Galerie', 'layout-grid']];
const DATE = /^\d{4}-\d\d-\d\d$/;

function Tableau({ v, l, c, poser }: { v: TVue; l: NoteLue[]; c: Choix; poser: (x: Partial<Choix>) => void }) {
  const cle = c.tri === 'jour' ? v.jour : c.tri;
  const Tete = ({ k, nom }: { k: string; nom: string }) => (
    <th scope="col" aria-sort={cle === k ? (c.sens === 1 ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => poser({ tri: k, sens: cle === k && c.sens === 1 ? -1 : 1 })}>{nom}{cle === k && <Icone nom={c.sens === 1 ? 'arrow-up' : 'arrow-down'} />}</button>
    </th>
  );
  return (
    <div class="vt" role="region" aria-label={`Tableau ${v.nom}`} tabIndex={0}>
      <table>
        <thead><tr><Tete k="nom" nom="Nom" />{v.colonnes.map((k) => <Tete key={k} k={k} nom={nomChamp(k)} />)}</tr></thead>
        <tbody>{l.map((n) => <tr key={n.chemin}><th scope="row"><LienNote chemin={n.chemin} /></th>{v.colonnes.map((k) => <td class={`cell c-${k}`} key={k}><ChampPropriete n={n} cle={k} annonce /></td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

function Kanban({ v, l, statut }: { v: TVue; l: NoteLue[]; statut: string }) {
  const [sur, poserSur] = useState<string | null>(null);
  const etats = [...new Set([...valeursDe(v.statut), ...l.map((n) => valeur(n, v.statut)).filter(Boolean)])];
  const cols = [...(l.some((n) => !valeur(n, v.statut)) ? [''] : []), ...etats].filter((s) => !statut || s === statut);
  const poser = (chemin: string, s: string) => {
    const n = l.find((x) => x.chemin === chemin);
    if (n && valeur(n, v.statut) !== s) void changerPropriete(chemin, v.statut, s, `« ${nomNote(n)} » passe en « ${nomValeur(s) || 'À compléter'} ».`).catch(direErreur);
  };
  return (
    <div class="kanban" role="region" aria-label={`Kanban ${v.nom}`} tabIndex={0}>
      {cols.map((s) => {
        const c = l.filter((n) => valeur(n, v.statut) === s);
        return (
          <section key={s} class={`colonne${sur === s ? ' dessus' : ''}`} aria-label={nomValeur(s) || 'À compléter'}
            onDragOver={(e) => (e.preventDefault(), sur !== s && poserSur(s))}
            onDragLeave={(e) => void (!e.currentTarget.contains(e.relatedTarget as Node | null) && poserSur(null))}
            onDrop={(e) => (e.preventDefault(), poserSur(null), poser(e.dataTransfer?.getData('text/plain') ?? '', s))}>
            <h2>{nomValeur(s) || 'À compléter'} <span class="att">{c.length}</span></h2>
            {c.map((n) => {
              const j = valeur(n, v.jour);
              const plus = v.colonnes.filter((k) => k !== v.statut && k !== v.jour).map((k) => valeur(n, k)).filter(Boolean).slice(0, 2);
              return (
                <div class="carte" key={n.chemin} draggable={!petit.value} onDragStart={(e) => e.dataTransfer?.setData('text/plain', n.chemin)} onDragEnd={() => poserSur(null)}>
                  <LienNote chemin={n.chemin} />
                  <p class="att">{DATE.test(j) ? <span class={j < jourLocal() && !['done', 'terminé'].includes(s) ? 'retard' : ''}>{nomChamp(v.jour)} : {dateLisible(j)}</span> : `${nomChamp(v.jour)} : à compléter`}{plus.map((x) => <><br />{nomDeChemin(viser(x) ?? x)}</>)}</p>
                  <div class="cell statut-carte"><ChampPropriete n={n} cle={v.statut} annonce /></div>
                </div>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}

function Calendrier({ v, l }: { v: TVue; l: NoteLue[] }) {
  const auj = jourLocal();
  const [mois, poser] = useState(auj.slice(0, 7));
  const changer = (n: number) => {
    const d = new Date(`${mois}-15T12:00:00`);
    d.setMonth(d.getMonth() + n);
    poser(jourLocal(d).slice(0, 7));
  };
  const premier = new Date(`${mois}-01T12:00:00`);
  const debut = plusJours(`${mois}-01`, -((premier.getDay() + 6) % 7));
  const nb = new Date(premier.getFullYear(), premier.getMonth() + 1, 0).getDate();
  const cases = Math.ceil((((premier.getDay() + 6) % 7) + nb) / 7) * 7;
  const jours = Array.from({ length: cases }, (_, i) => plusJours(debut, i));
  const de = (j: string) => l.filter((n) => valeur(n, v.jour).slice(0, 10) === j);
  const sans = l.filter((n) => !DATE.test(valeur(n, v.jour))).length;
  const nom = premier.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  const remplis = jours.filter((j) => j.startsWith(mois) && de(j).length);
  return (
    <div class="pile">
      <div class="rang serre"><Bic nom="Mois précédent" icone="arrow-left" faire={() => changer(-1)} /><h2 class="mois" aria-live="polite">{nom}</h2><Bic nom="Mois suivant" icone="arrow-right" faire={() => changer(1)} />
        {mois !== auj.slice(0, 7) && <button type="button" class="ui-btn ui-btn--outline ui-btn--sm" onClick={() => poser(auj.slice(0, 7))}>Ce mois-ci</button>}</div>
      {petit.value ? (
        <ul class="ui-card">{remplis.map((j) => <li class="ligne" key={j}><div><p class="att">{dateLisible(j)}</p>{de(j).map((n) => <p key={n.chemin}><LienNote chemin={n.chemin} /></p>)}</div></li>)}{!remplis.length && <li class="att">Rien ce mois-ci.</li>}</ul>
      ) : (
        <div class="cal">
          {['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.'].map((j) => <span class="j" key={j}>{j}</span>)}
          {jours.map((j) => <div key={j} class={`${j === auj ? 'auj' : ''}${j.startsWith(mois) ? '' : ' hors'}`}><span class="quantieme"><span class="sr">{leJour(j)}</span><span aria-hidden="true">{Number(j.slice(8))}</span></span>{de(j).map((n) => <button type="button" key={n.chemin} data-lien={n.chemin} onClick={(e) => suivre(e, n.chemin)}>{nomNote(n)}</button>)}</div>)}
        </div>
      )}
      {sans > 0 && <p class="att">{sans > 1 ? `${sans} fiches n’ont pas de date` : '1 fiche n’a pas de date'} ({nomChamp(v.jour).toLowerCase()}) : elles sont dans le tableau.</p>}
    </div>
  );
}

const NEUFS: Record<string, string> = { projet: 'Nouveau projet', client: 'Nouveau client' };
export function Vue({ id }: { id: string | undefined }) {
  const v = vues.value.find((x) => x.id === id) ?? vues.value[0]!;
  const c: Choix = { ...CHOIX_VUE, ...reglages.value.vues[v.id] };
  const poser = (x: Partial<Choix>) => regler({ vues: { ...reglages.value.vues, [v.id]: { ...reglages.value.vues[v.id], ...x } } });
  const toutes = actives.value.filter((n) => valeur(n, 'type') === v.type);
  const l = trier(toutes, v, c, nomNote);
  const affichage = c.affichage === 'kanban' && !v.statut ? 'tableau' : c.affichage;
  const etats = v.statut ? [...new Set([...valeursDe(v.statut), ...toutes.map((n) => valeur(n, v.statut)).filter(Boolean)])] : [];
  const clients = v.colonnes.includes('client') ? [...new Set(toutes.map((n) => valeur(n, 'client')).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr')) : [];
  const m = modeleDe(v.type);
  const neuf = NEUFS[v.type] ?? 'Nouvelle fiche';
  const creer = () => proposerNouvelle({ type: m?.nom ?? '', dossier: dossierPour(v.type) });
  return (
    <div class="scene"><section class="ecran large">
      <Retour />
      <div class="rang entre"><div><h1>{v.nom}</h1><p class="att">{toutes.length ? `${toutes.length > 1 ? `${toutes.length} fiches` : '1 fiche'}. Modifier une case modifie la fiche.` : `Les fiches de type « ${nomValeur(v.type)} » s’affichent ici.`}</p></div>
        <button type="button" class="ui-btn" onClick={creer}><Icone nom="plus" />{neuf}</button></div>
      {!toutes.length ? <p class="vide">Aucune fiche pour l’instant. « {neuf} » en crée une dans {lisibleChemin(dossierPour(v.type))}, avec ses propriétés.</p> : (
        <>
          <div class="vues">
            <div class="ui-tabs" role="group" aria-label="Affichage">{AFFICHAGES.filter(([a]) => a !== 'kanban' || v.statut).map(([a, nom, icone]) => <button type="button" key={a} class="ui-tabs__trigger" aria-pressed={affichage === a} onClick={() => poser({ affichage: a })}><Icone nom={icone} />{nom}</button>)}</div>
            <div class="filtres">
              {clients.length > 1 && <select class="ui-select" aria-label="Filtrer par client" value={c.client} onChange={(e) => poser({ client: e.currentTarget.value })}><option value="">Tous les clients</option>{clients.map((x) => <option key={x} value={x}>{nomDeChemin(viser(x) ?? x)}</option>)}</select>}
              {etats.length > 1 && <select class="ui-select" aria-label="Filtrer par statut" value={c.statut} onChange={(e) => poser({ statut: e.currentTarget.value })}><option value="">Tous les statuts</option>{etats.map((x) => <option key={x} value={x}>{nomValeur(x)}</option>)}</select>}
              {affichage !== 'calendrier' && <select class="ui-select" aria-label="Trier" value={c.tri === v.jour ? 'jour' : c.tri} onChange={(e) => poser({ tri: e.currentTarget.value, sens: 1 })}><option value="jour">Par date</option><option value="nom">Par nom</option>{!['jour', 'nom', v.jour].includes(c.tri) && <option value={c.tri}>{nomChamp(c.tri)}</option>}</select>}
            </div>
          </div>
          {!l.length ? <div class="vide rang entre"><span>Aucune fiche avec ces filtres.</span><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" onClick={() => poser({ statut: '', client: '' })}>Tout afficher</button></div>
            : affichage === 'tableau' ? <Tableau v={v} l={l} c={c} poser={poser} /> : affichage === 'kanban' ? <Kanban v={v} l={l} statut={c.statut} /> : affichage === 'calendrier' ? <Calendrier v={v} l={l} /> : <div class="galerie">{l.map((n) => <CarteNote key={n.chemin} n={n} />)}</div>}
        </>
      )}
    </section></div>
  );
}
