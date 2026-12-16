import { useState } from 'preact/hooks';
import { dossierDe } from '../coeur/chemins.ts';
import type { Tache } from '../coeur/md.ts';
import { ecrireTache, jourLocal, plusJours, texteRegle } from '../coeur/taches.ts';
import { ajouterTache, aTrier, cocherTache, direErreur, notes, recentes, synchro, type NoteLue } from '../etat.ts';
import { pf } from '../plateforme/index.ts';
import { aller, dateLisible, LienNote } from './commun.tsx';

const jourDe = (t: Tache) => t.echeance ?? t.rappel?.slice(0, 10);
const heureDe = (t: Tache) => (t.rappel && t.rappel.slice(0, 10) === jourDe(t) ? t.rappel.slice(11).replace(':', ' h ') : '');

function LigneTache({ n, t }: { n: NoteLue; t: Tache }) {
  const j = jourDe(t);
  const id = `j-${n.chemin}-${t.ligne}`;
  return (
    <li class="ligne">
      <input type="checkbox" id={id} checked={t.faite} onChange={(e) => void cocherTache(n.chemin, t, e.currentTarget.checked)} />
      <div>
        <label for={id}>{t.titre}</label>
        <p class="att">
          {j && <span class={j < jourLocal() ? 'retard' : ''}>{dateLisible(j)}{heureDe(t) && `, ${heureDe(t)}`} · </span>}
          {t.repeter && `${texteRegle(t.repeter)} · `}
          <LienNote chemin={n.chemin} />
        </p>
      </div>
    </li>
  );
}

function Ajouter() {
  const [titre, poserTitre] = useState('');
  const [echeance, poserEcheance] = useState('');
  const [heure, poserHeure] = useState('');
  const [repeter, poserRepeter] = useState('');
  return (
    <form class="pile" onSubmit={(e) => {
      e.preventDefault();
      if (!titre.trim()) return;
      // Une heure ou une répétition sans date n'a pas de point de départ : on prend aujourd'hui.
      const jour = echeance || (heure || repeter ? jourLocal() : '');
      ajouterTache(ecrireTache({ titre, echeance: jour, heure, repeter })).then(() => {
        poserTitre(''); poserEcheance(''); poserHeure(''); poserRepeter('');
      }, direErreur);
    }}>
      <div class="rang serre">
        <input class="ui-input" aria-label="Nouvelle tâche" placeholder="Ajouter une tâche" value={titre} onInput={(e) => poserTitre(e.currentTarget.value)} />
        <button class="ui-btn">Ajouter</button>
      </div>
      {titre && (
        <div class="champs">
          <label class="ui-field"><span class="ui-label">Échéance</span><input class="ui-input" type="date" value={echeance} onInput={(e) => poserEcheance(e.currentTarget.value)} /></label>
          <label class="ui-field"><span class="ui-label">Rappel à</span><input class="ui-input" type="time" value={heure} onInput={(e) => poserHeure(e.currentTarget.value)} /></label>
          <label class="ui-field"><span class="ui-label">Répéter</span>
            <select class="ui-select" value={repeter} onChange={(e) => poserRepeter(e.currentTarget.value)}>
              <option value="">Jamais</option><option value="every day">Tous les jours</option><option value="every weekday">Jours ouvrés</option>
              <option value="every week">Chaque semaine</option><option value="every 2 weeks">Toutes les 2 semaines</option><option value="every month">Chaque mois</option><option value="every year">Chaque année</option>
            </select></label>
        </div>
      )}
    </form>
  );
}

const ListeNotes = ({ l, vide }: { l: NoteLue[]; vide: string }) => (
  <ul>
    {l.map((n) => <li class="ligne" key={n.chemin}><div><LienNote chemin={n.chemin} /><p class="att">{dossierDe(n.chemin) || 'Racine'}</p></div></li>)}
    {!l.length && <li class="att">{vide}</li>}
  </ul>
);

export function Jour() {
  const [tout, poserTout] = useState(false);
  const toutes = [...notes.value.values()].flatMap((n) => n.taches.filter((t) => !t.faite).map((t) => ({ n, t })));
  const datees = toutes.filter(({ t }) => jourDe(t)).sort((a, b) => `${jourDe(a.t)}${a.t.rappel ?? ''}`.localeCompare(`${jourDe(b.t)}${b.t.rappel ?? ''}`));
  const limite = plusJours(jourLocal(), 7);
  const proches = datees.filter(({ t }) => jourDe(t)! <= limite);
  const libres = toutes.filter(({ t }) => !jourDe(t));
  const reste = datees.length - proches.length + libres.length;
  const vues = tout ? [...datees, ...libres] : proches;
  return (
    <section class="ecran">
      <div><h1>Aujourd’hui</h1><p class="att date">{new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}</p></div>
      {pf.genre === 'web' && !notes.value.size && synchro.value.etat !== 'cours' && (
        <div class="ui-card">
          <h2>Bienvenue</h2>
          <p>Commence par une note, ou relie le dépôt GitHub privé de ton coffre pour retrouver tes notes sur tous tes appareils.</p>
          <div class="rang"><button type="button" class="ui-btn" onClick={() => aller('reglages')}>Relier mon coffre</button><button type="button" class="ui-btn ui-btn--outline" onClick={() => aller('capture/texte')}>Écrire une note</button></div>
        </div>
      )}
      <div class="deux">
        <div class="ui-card">
          <h2>Tâches</h2>
          <Ajouter />
          <ul>
            {vues.map(({ n, t }) => <LigneTache key={`${n.chemin}|${t.ligne}|${t.brut}`} n={n} t={t} />)}
            {!vues.length && <li class="att">Rien de prévu dans les sept jours.</li>}
          </ul>
          {reste > 0 && <div><button type="button" class="ui-btn ui-btn--ghost ui-btn--sm" onClick={() => poserTout(!tout)}>{tout ? 'Seulement les sept jours' : `Voir aussi les ${reste} autres`}</button></div>}
        </div>
        <div class="pile espace">
          <div class="ui-card"><h2>À trier</h2><ListeNotes l={aTrier.value.slice(0, 8)} vide="Rien à trier" />{aTrier.value.length > 8 && <p class="att">et {aTrier.value.length - 8} de plus</p>}</div>
          <div class="ui-card"><h2>Modifiées récemment</h2><ListeNotes l={recentes.value} vide="Aucune note modifiée sur cet appareil" /></div>
        </div>
      </div>
    </section>
  );
}
