import { useState } from 'preact/hooks';
import type { Tache } from '../coeur/md.ts';
import { dossierDe, nomDe } from '../coeur/chemins.ts';
import { ecrireTache, jourLocal, plusJours, texteRegle, type Saisie } from '../coeur/taches.ts';
import { teinteType } from '../coeur/teintes.ts';
import { valeur } from '../coeur/vues.ts';
import { ajouterTache, nomDeChemin, nomNote } from '../coffre.ts';
import { actives, aTrier, boite, cocherTache, dire, direErreur, lisible, recentes, type NoteLue } from '../etat.ts';
import { Exemple } from './bienvenue.tsx';
import { Bic, dateLisible, Icone, leJour, LienNote, ouvrirNote, Ronds } from './commun.tsx';
import { menuDossiers, jeter } from './note.tsx';
import { ouvrirJour } from './palette.tsx';
import { ChampsTache, ModifierTache } from './tache.tsx';

const jourDe = (t: Tache) => t.echeance ?? t.rappel?.slice(0, 10);
const heureDe = (t: Tache) => (t.rappel && t.rappel.slice(0, 10) === jourDe(t) ? `rappel à ${t.rappel.slice(11).replace(':', ' h ')}` : '');
type Ligne = { n: NoteLue; t: Tache };
type Genre = 'retard' | 'auj' | 'sept' | 'sans' | 'tard';

function LigneTache({ n, t, genre, modifier }: Ligne & { genre: Genre; modifier: () => void }) {
  const j = jourDe(t);
  // Dans « Aujourd'hui », répéter la date sous chaque tâche n'apprend rien.
  const infos = [j && genre !== 'auj' && <span class={genre === 'retard' ? 'retard' : ''}>{dateLisible(j)}</span>, heureDe(t), t.repeter && texteRegle(t.repeter), <LienNote chemin={n.chemin} />].filter(Boolean);
  return (
    <li class="ligne">
      <label class="case"><input type="checkbox" aria-label={`Terminer : ${t.titre}`} checked={t.faite} onChange={(e) => void cocherTache(n.chemin, t, e.currentTarget.checked)} /></label>
      <div>
        <button type="button" class="titre-tache" aria-label={`Modifier : ${t.titre}`} onClick={modifier}>{t.titre || 'Tâche sans titre'}</button>
        <p class="att">{infos.map((x, i) => <>{i > 0 && ', '}{x}</>)}</p>
      </div>
    </li>
  );
}

const vide = (): Saisie => ({ titre: '', echeance: jourLocal(), heure: '', repeter: '' });
function Ajouter() {
  const [v, poser] = useState(vide);
  const [vers, viser] = useState('');
  const projets = actives.value.filter((n) => valeur(n, 'type') === 'projet' && valeur(n, 'statut_projet') !== 'done').sort((a, b) => nomNote(a).localeCompare(nomNote(b), 'fr'));
  return (
    <form class="pile" onSubmit={(e) => {
      e.preventDefault();
      if (!v.titre.trim()) return;
      // Une heure ou une répétition sans date n'a pas de point de départ : on prend aujourd'hui.
      const echeance = v.echeance || (v.heure || v.repeter ? jourLocal() : '');
      ajouterTache(ecrireTache({ ...v, echeance }), vers).then((c) => {
        poser(vide());
        viser('');
        dire(`Tâche ajoutée, ${echeance ? `pour ${leJour(echeance)}` : 'sans date'}, dans « ${nomDeChemin(c)} ».`, { action: { nom: 'Ouvrir', faire: () => ouvrirNote(c) } });
      }, direErreur);
    }}>
      <div class="saisie">
        <input class="ui-input" aria-label="Nouvelle tâche" placeholder="Ajouter une tâche" autocomplete="off" value={v.titre} onInput={(e) => poser({ ...v, titre: e.currentTarget.value })} />
        <button class="ui-btn">Ajouter</button>
      </div>
      {v.titre && (
        <ChampsTache v={v} poser={(x) => poser({ ...v, ...x })} replie>
          <label class="ui-field"><span class="ui-label">Ranger dans</span><select class="ui-select" value={vers} onChange={(e) => viser(e.currentTarget.value)}><option value="">Note du jour</option>{projets.map((n) => <option key={n.chemin} value={n.chemin}>{nomNote(n)}</option>)}</select></label>
        </ChampsTache>
      )}
    </form>
  );
}

const LIMITE = 5;
function Groupe({ titre, l, genre, modifier, replie, ouvert, basculer }: { titre: string; l: Ligne[]; genre: Genre; modifier: (x: Ligne) => void; replie?: boolean; ouvert?: boolean; basculer?: () => void }) {
  const [tout, poserTout] = useState(false);
  if (!l.length) return null;
  const vues = replie ? (ouvert ? l : []) : tout ? l : l.slice(0, LIMITE);
  const reste = l.length - vues.length;
  return (
    <section class="groupe" id={`g-${genre}`} aria-label={titre}>
      {replie ? <h3><button type="button" class="el" aria-expanded={Boolean(ouvert)} onClick={basculer}><span class="fl"><Icone nom="chevron-right" /></span><span>{titre}</span><span class="att">{l.length}</span></button></h3>
        : <h3>{titre} <span class="att">{l.length}</span></h3>}
      {vues.length > 0 && <ul>{vues.map((x) => <LigneTache key={`${x.n.chemin}|${x.t.ligne}|${x.t.brut}`} {...x} genre={genre} modifier={() => modifier(x)} />)}</ul>}
      {!replie && l.length > LIMITE && (
        <div><button type="button" class="ui-btn ui-btn--ghost ui-btn--sm retrait" aria-expanded={tout} aria-label={`${titre} : ${tout ? 'réduire' : 'tout afficher'}`} onClick={() => poserTout(!tout)}>{tout ? 'Réduire' : reste > 1 ? `Afficher les ${reste} autres` : 'Afficher la dernière'}</button></div>
      )}
    </section>
  );
}

function ATrier() {
  const [tout, poser] = useState(false);
  const l = tout ? aTrier.value : aTrier.value.slice(0, 6);
  const reste = aTrier.value.length - l.length;
  return (
    <div class="ui-card" id="a-trier">
      <div class="rang entre"><h2>À trier</h2><span class="att">Dossier {nomDe(boite.value)}</span></div>
      {l.length > 0 ? (
        <ul>{l.map((n) => {
          const t = lisible(n.corps.replace(/^#{1,6} .*$/gm, '')).trim();
          return (
            <li class="ligne" key={n.chemin}>
              <div><LienNote chemin={n.chemin} />{t && <p class="att">{t.slice(0, 84)}{t.length > 84 && '…'}</p>}</div>
              <Bic nom={`Déplacer ${nomNote(n)}`} icone="folder-input" faire={(e) => menuDossiers(e.currentTarget as HTMLElement, n)} />
              <Bic nom={`Mettre ${nomNote(n)} à la corbeille`} icone="trash-2" faire={() => void jeter(n.chemin)} />
            </li>
          );
        })}</ul>
      ) : <p class="att">Rien à trier. Tes captures arrivent ici.</p>}
      {reste > 0 && <div><button type="button" class="ui-btn ui-btn--ghost ui-btn--sm retrait" onClick={() => poser(true)}>{reste > 1 ? `Voir les ${reste} autres` : 'Voir la dernière'}</button></div>}
    </div>
  );
}

/** Faite aujourd'hui, ou prévue aujourd'hui et déjà cochée. */
const faiteLe = (t: Tache, auj: string) => t.faite && (jourDe(t) === auj || t.brut.includes(`[completion:: ${auj}]`) || new RegExp(`✅\\s*${auj}`, 'u').test(t.brut));
function Accroche({ attend, faites }: { attend: number; faites: number }) {
  const h = new Date().getHours();
  const suite = attend > 1 ? `${attend} tâches t’attendent.` : attend ? 'Une tâche t’attend.' : faites ? 'Tout est fait pour aujourd’hui.' : 'Rien de prévu aujourd’hui.';
  const total = attend + faites;
  return (
    <div class="accroche">
      <Ronds />
      <div>
        <h1><span class="sr">Aujourd’hui : </span>{h < 5 || h >= 18 ? 'Bonsoir ! On fait le point ?' : 'Bonjour ! Belle journée pour avancer.'}</h1>
        <p class="date">{new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}. {suite}</p>
        {total > 0 && <div class="avance"><progress aria-label="Tâches du jour faites" max={total} value={faites} /><span>{faites} {faites > 1 ? 'faites' : 'faite'} sur {total}</span></div>}
      </div>
      <button type="button" class="ui-btn ui-btn--outline" onClick={ouvrirJour}><Icone nom="book-open" />Note du jour</button>
    </div>
  );
}
/** La semaine en cours : un point par tâche à faire, de la couleur de sa note. Un jour choisi montre ses tâches. */
function Semaine({ l, auj, choisi, choisir }: { l: Ligne[]; auj: string; choisi: string; choisir: (j: string) => void }) {
  const lundi = plusJours(auj, -((new Date(`${auj}T12:00:00`).getDay() + 6) % 7));
  return (
    <div class="semaine" role="group" aria-label="Cette semaine">
      {Array.from({ length: 7 }, (_, i) => plusJours(lundi, i)).map((j) => {
        const du = l.filter(({ t }) => jourDe(t) === j);
        const d = new Date(`${j}T12:00:00`);
        return (
          <button type="button" key={j} class={j === auj ? 'la' : ''} aria-pressed={j === choisi} onClick={() => choisir(j === choisi ? '' : j)}>
            <span class="sr">{d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}, {du.length > 1 ? `${du.length} tâches` : du.length ? '1 tâche' : 'aucune tâche'}</span>
            <span aria-hidden="true">{d.toLocaleDateString('fr-FR', { weekday: 'short' })}</span><b aria-hidden="true">{d.getDate()}</b>
            <span class="points" aria-hidden="true">{du.slice(0, 4).map(({ n }, k) => <i key={k} data-t={teinteType(valeur(n, 'type'))} />)}</span>
          </button>
        );
      })}
    </div>
  );
}

export function Jour() {
  const [jour, voir] = useState('');
  const [choisie, choisir] = useState<Ligne | null>(null);
  const [ouverts, poserOuverts] = useState<Partial<Record<Genre, boolean>>>({});
  const auj = jourLocal();
  const limite = plusJours(auj, 7);
  const toutes: Ligne[] = actives.value.flatMap((n) => n.taches.filter((t) => !t.faite && t.titre).map((t) => ({ n, t })));
  const datees = toutes.filter(({ t }) => jourDe(t)).sort((a, b) => `${jourDe(a.t)}${a.t.rappel ?? ''}`.localeCompare(`${jourDe(b.t)}${b.t.rappel ?? ''}`));
  const entre = (f: (j: string) => boolean) => datees.filter(({ t }) => f(jourDe(t)!));
  const sans = toutes.filter(({ t }) => !jourDe(t));
  const faites = actives.value.reduce((s, n) => s + n.taches.filter((t) => t.titre && faiteLe(t, auj)).length, 0);
  const duJour = entre((j) => j === jour);
  const basculer = (g: Genre) => () => poserOuverts({ ...ouverts, [g]: !ouverts[g] });
  const sauter = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
  return (
    <div class="scene"><section class="ecran">
      <Accroche attend={entre((j) => j <= auj).length} faites={faites} />
      <Semaine l={datees} auj={auj} choisi={jour} choisir={voir} />
      <Exemple />
      {(aTrier.value.length > 0 || sans.length > 0) && (
        <div class="rang sauts">
          {aTrier.value.length > 0 && <button type="button" class="puce" data-t="client" onClick={() => sauter('a-trier')}><Icone nom="folder-input" />À trier <span class="att">{aTrier.value.length}</span></button>}
          {sans.length > 0 && <button type="button" class="puce" data-t="ressource" onClick={() => (voir(''), poserOuverts({ ...ouverts, sans: true }), sauter('g-sans'))}><Icone nom="list-todo" />Sans date <span class="att">{sans.length}</span></button>}
        </div>
      )}
      <div class="deux">
        <div class="ui-card">
          <h2>Tâches</h2>
          <Ajouter />
          {jour ? (
            <>
              <div class="rang entre"><p class="date"><strong>{new Date(`${jour}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}</strong></p><button type="button" class="ui-btn ui-btn--ghost ui-btn--sm" onClick={() => voir('')}>Toutes les tâches</button></div>
              {duJour.length ? <ul>{duJour.map((x) => <LigneTache key={`${x.n.chemin}|${x.t.ligne}|${x.t.brut}`} {...x} genre="auj" modifier={() => choisir(x)} />)}</ul> : <p class="att">Rien de prévu ce jour-là.</p>}
            </>
          ) : <>
          <Groupe titre="En retard" genre="retard" l={entre((j) => j < auj)} modifier={choisir} />
          <Groupe titre="Aujourd’hui" genre="auj" l={entre((j) => j === auj)} modifier={choisir} />
          <Groupe titre="Sept prochains jours" genre="sept" l={entre((j) => j > auj && j <= limite)} modifier={choisir} />
          <Groupe titre="Sans date" genre="sans" l={sans} modifier={choisir} replie ouvert={Boolean(ouverts.sans)} basculer={basculer('sans')} />
          <Groupe titre="Plus tard" genre="tard" l={entre((j) => j > limite)} modifier={choisir} replie ouvert={Boolean(ouverts.tard)} basculer={basculer('tard')} />
          {!toutes.length && <p class="att">Aucune tâche en cours.</p>}
          </>}
        </div>
        <div class="col">
          <ATrier />
          <div class="ui-card"><h2>Notes récentes</h2><ul>
            {recentes.value.slice(0, 6).map((n) => <li class="ligne" key={n.chemin}><div><LienNote chemin={n.chemin} /></div><span class="att lieu">{nomDe(dossierDe(n.chemin)) || 'Racine'}</span></li>)}
            {!recentes.value.length && <li class="att">Les notes que tu modifies arrivent ici.</li>}
          </ul></div>
        </div>
      </div>
      {choisie && <ModifierTache {...choisie} fermer={() => choisir(null)} />}
    </section></div>
  );
}
