import { useState } from 'preact/hooks';
import type { Tache } from '../coeur/md.ts';
import { dossierDe } from '../coeur/chemins.ts';
import { ecrireTache, jourLocal, plusJours, texteRegle, type Saisie } from '../coeur/taches.ts';
import { ajouterTache, aTrier, boite, cocherTache, dire, direErreur, notes, recentes, synchro, type NoteLue } from '../etat.ts';
import { pf } from '../plateforme/index.ts';
import { aller, dateLisible, LienNote } from './commun.tsx';
import { deplier } from './notes.tsx';
import { ChampsTache, ModifierTache } from './tache.tsx';

const jourDe = (t: Tache) => t.echeance ?? t.rappel?.slice(0, 10);
const heureDe = (t: Tache) => (t.rappel && t.rappel.slice(0, 10) === jourDe(t) ? t.rappel.slice(11).replace(':', ' h ') : '');
type Ligne = { n: NoteLue; t: Tache };

function LigneTache({ n, t, modifier }: Ligne & { modifier: () => void }) {
  const j = jourDe(t);
  return (
    <li class="ligne">
      <label class="case"><input type="checkbox" aria-label={`Terminer : ${t.titre}`} checked={t.faite} onChange={(e) => void cocherTache(n.chemin, t, e.currentTarget.checked)} /></label>
      <div>
        <button type="button" class="titre-tache" aria-label={`Modifier : ${t.titre}`} onClick={modifier}>{t.titre || 'Tâche sans titre'}</button>
        <p class="att">
          {j && <><span class={j < jourLocal() ? 'retard' : ''}>{dateLisible(j)}{heureDe(t) && `, ${heureDe(t)}`}</span> · </>}
          {t.repeter && `${texteRegle(t.repeter)} · `}
          <LienNote chemin={n.chemin} />
        </p>
      </div>
    </li>
  );
}

const VIDE: Saisie = { titre: '', echeance: '', heure: '', repeter: '' };
function Ajouter() {
  const [v, poser] = useState(VIDE);
  return (
    <form class="pile" onSubmit={(e) => {
      e.preventDefault();
      if (!v.titre.trim()) return;
      // Une heure ou une répétition sans date n'a pas de point de départ : on prend aujourd'hui.
      const echeance = v.echeance || (v.heure || v.repeter ? jourLocal() : '');
      ajouterTache(ecrireTache({ ...v, echeance })).then(() => {
        poser(VIDE);
        dire(echeance ? `Tâche ajoutée : ${dateLisible(echeance)}.` : 'Tâche ajoutée, sans date.');
      }, direErreur);
    }}>
      <div class="rang serre">
        <input class="ui-input" aria-label="Nouvelle tâche" placeholder="Ajouter une tâche" value={v.titre} onInput={(e) => poser({ ...v, titre: e.currentTarget.value })} />
        <button class="ui-btn">Ajouter</button>
      </div>
      {v.titre && <ChampsTache v={v} poser={(x) => poser({ ...v, ...x })} />}
    </form>
  );
}

const LIMITE = 5;
function Groupe({ titre, l, modifier, replie }: { titre: string; l: Ligne[]; modifier: (x: Ligne) => void; replie?: boolean }) {
  const [tout, poserTout] = useState(false);
  if (!l.length) return null;
  const vues = tout ? l : l.slice(0, replie ? 0 : LIMITE);
  const reste = l.length - vues.length;
  return (
    <div class="groupe">
      <h3>{titre} <span class="att">{l.length}</span></h3>
      {vues.length > 0 && <ul>{vues.map((x) => <LigneTache key={`${x.n.chemin}|${x.t.ligne}|${x.t.brut}`} {...x} modifier={() => modifier(x)} />)}</ul>}
      {(reste > 0 || tout) && l.length > (replie ? 0 : LIMITE) && (
        <div><button type="button" class="ui-btn ui-btn--ghost ui-btn--sm retrait" aria-expanded={tout} aria-label={`${titre} : ${tout ? 'réduire' : 'tout afficher'}`} onClick={() => poserTout(!tout)}>{tout ? 'Réduire' : replie ? 'Afficher' : reste > 1 ? `Afficher les ${reste} autres` : 'Afficher la dernière'}</button></div>
      )}
    </div>
  );
}

const ListeNotes = ({ l, vide, dossier }: { l: NoteLue[]; vide: string; dossier?: boolean }) => (
  <ul>
    {l.map((n) => <li class="ligne" key={n.chemin}><div><LienNote chemin={n.chemin} />{dossier && <p class="att">{dossierDe(n.chemin) || 'Sans dossier'}</p>}</div></li>)}
    {!l.length && <li class="att">{vide}</li>}
  </ul>
);

export function Jour() {
  const [choisie, choisir] = useState<Ligne | null>(null);
  const auj = jourLocal();
  const limite = plusJours(auj, 7);
  const toutes: Ligne[] = [...notes.value.values()].flatMap((n) => n.taches.filter((t) => !t.faite).map((t) => ({ n, t })));
  const datees = toutes.filter(({ t }) => jourDe(t)).sort((a, b) => `${jourDe(a.t)}${a.t.rappel ?? ''}`.localeCompare(`${jourDe(b.t)}${b.t.rappel ?? ''}`));
  const entre = (f: (j: string) => boolean) => datees.filter(({ t }) => f(jourDe(t)!));
  const neuf = !notes.value.size && synchro.value.etat !== 'cours';
  const enPlus = aTrier.value.length - 6;
  return (
    <section class="ecran">
      <div><h1>Aujourd’hui</h1><p class="att date">{new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}</p></div>
      {neuf && (
        <div class="ui-card">
          <h2>Bienvenue</h2>
          {pf.genre === 'web' ? <p>Écris ta première note : elle reste sur cet appareil. Pour la retrouver sur les autres, active la synchro quand tu veux.</p> : <p>Ton dossier est prêt. Écris ta première note : elle y sera rangée dans un fichier à elle.</p>}
          <div class="rang"><button type="button" class="ui-btn" onClick={() => aller('capture/texte')}>Écrire une note</button>{pf.genre === 'web' && <button type="button" class="ui-btn ui-btn--outline" onClick={() => aller('reglages/notes')}>Activer la synchro</button>}</div>
        </div>
      )}
      <div class="deux">
        <div class="ui-card">
          <h2>Tâches</h2>
          <Ajouter />
          <Groupe titre="En retard" l={entre((j) => j < auj)} modifier={choisir} />
          <Groupe titre="Aujourd’hui" l={entre((j) => j === auj)} modifier={choisir} />
          <Groupe titre="Sept prochains jours" l={entre((j) => j > auj && j <= limite)} modifier={choisir} />
          <Groupe titre="Sans date" l={toutes.filter(({ t }) => !jourDe(t))} modifier={choisir} />
          <Groupe titre="Plus tard" l={entre((j) => j > limite)} modifier={choisir} replie />
          {!toutes.length && <p class="att">Aucune tâche en cours.</p>}
        </div>
        <div class="pile espace">
          <div class="ui-card"><h2>À trier</h2><ListeNotes l={aTrier.value.slice(0, 6)} vide="Rien à trier. Tes captures arrivent ici." />
            {enPlus > 0 && <div><button type="button" class="ui-btn ui-btn--ghost ui-btn--sm retrait" onClick={() => (deplier(boite.value), aller('notes'))}>{enPlus > 1 ? `Voir les ${enPlus} autres` : 'Voir la dernière'}</button></div>}</div>
          <div class="ui-card"><h2>Modifiées récemment</h2><ListeNotes l={recentes.value} vide="Aucune note modifiée sur cet appareil." dossier /></div>
        </div>
      </div>
      {choisie && <ModifierTache {...choisie} fermer={() => choisir(null)} />}
    </section>
  );
}
