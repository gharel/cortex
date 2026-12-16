// Champs d'une tâche, communs à l'ajout et à la modification.
import { useState } from 'preact/hooks';
import type { Tache } from '../coeur/md.ts';
import { jourLocal, lireRegle, plusJours, saisieDe, suivante, texteRegle, type Saisie } from '../coeur/taches.ts';
import { changerTache, dire, direErreur, type NoteLue } from '../etat.ts';
import { Dialogue, Icone, ouvrirNote } from './commun.tsx';

const REPETER: [string, string][] = [['', 'Jamais'], ['every day', 'Tous les jours'], ['every weekday', 'Jours ouvrés'], ['every week', 'Chaque semaine'], ['every 2 weeks', 'Toutes les 2 semaines'], ['every month', 'Chaque mois'], ['every year', 'Chaque année']];

export function ChampsTache({ v, poser }: { v: Saisie; poser: (x: Partial<Saisie>) => void }) {
  const auj = jourLocal();
  const raccourcis: [string, string][] = [['Aujourd’hui', auj], ['Demain', plusJours(auj, 1)], ['Lundi prochain', suivante(lireRegle('every monday')!, auj)], ['Sans date', '']];
  return (
    <>
      <div class="dates" role="group" aria-label="Échéance rapide">
        {raccourcis.map(([nom, j]) => (
          <button type="button" key={nom} class="ui-btn ui-btn--outline ui-btn--sm" aria-pressed={v.echeance === j} onClick={() => poser(j ? { echeance: j } : { echeance: '', heure: '', repeter: '' })}>{nom}</button>
        ))}
      </div>
      <div class="champs">
        <label class="ui-field"><span class="ui-label">Échéance</span><input class="ui-input" type="date" value={v.echeance} onInput={(e) => poser({ echeance: e.currentTarget.value })} /></label>
        <label class="ui-field"><span class="ui-label">Rappel à</span><input class="ui-input" type="time" value={v.heure} onInput={(e) => poser({ heure: e.currentTarget.value })} /></label>
        <label class="ui-field"><span class="ui-label">Répéter</span>
          <select class="ui-select" value={v.repeter} onChange={(e) => poser({ repeter: e.currentTarget.value })}>
            {REPETER.map(([r, t]) => <option key={r} value={r}>{t}</option>)}
            {!REPETER.some(([r]) => r === v.repeter) && <option value={v.repeter}>{texteRegle(v.repeter)}</option>}
          </select></label>
      </div>
    </>
  );
}

export function ModifierTache({ n, t, fermer }: { n: NoteLue; t: Tache; fermer: () => void }) {
  const [v, poser] = useState<Saisie>(() => saisieDe(t));
  const garder = (s: Saisie | null) => {
    fermer();
    void changerTache(n.chemin, t, s).catch(direErreur);
  };
  return (
    <Dialogue titre="Modifier la tâche" fermer={fermer}>
      <form class="pile espace" onSubmit={(e) => {
        e.preventDefault();
        if (!v.titre.trim()) return dire('Donne un titre à la tâche.', { erreur: true });
        garder(v);
      }}>
        <label class="ui-field"><span class="ui-label">Titre</span><input class="ui-input" value={v.titre} onInput={(e) => poser({ ...v, titre: e.currentTarget.value })} /></label>
        <ChampsTache v={v} poser={(x) => poser({ ...v, ...x })} />
        <div class="rang"><button class="ui-btn">Enregistrer</button><button type="button" class="ui-btn ui-btn--outline" onClick={fermer}>Annuler</button></div>
        <div class="rang pied-dialogue">
          <button type="button" class="ui-btn ui-btn--ghost ui-btn--sm" onClick={() => (fermer(), ouvrirNote(n.chemin))}><Icone nom="file-text" />Ouvrir la note</button>
          <button type="button" class="ui-btn ui-btn--ghost ui-btn--sm" onClick={() => garder(null)}><Icone nom="trash-2" />Supprimer la tâche</button>
        </div>
      </form>
    </Dialogue>
  );
}
