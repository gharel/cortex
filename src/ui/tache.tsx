// Champs d'une tâche, communs à l'ajout et à la modification.
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import type { Tache } from '../coeur/md.ts';
import { jourLocal, lireRegle, plusJours, saisieDe, suivante, texteRegle, type Saisie } from '../coeur/taches.ts';
import { changerTache, dire, direErreur, type NoteLue } from '../etat.ts';
import { activerRappels } from '../rappels.ts';
import { reglages } from '../reglages.ts';
import { Dialogue, Icone, ouvrirNote } from './commun.tsx';

const REPETER: [string, string][] = [['', 'Jamais'], ['every day', 'Tous les jours'], ['every weekday', 'Jours ouvrés'], ['every week', 'Chaque semaine'], ['every 2 weeks', 'Toutes les 2 semaines'], ['every month', 'Chaque mois'], ['every year', 'Chaque année']];

/** Un rappel ne sonne pas si les notifications sont coupées : autant le dire avant. */
const RappelMuet = () => (
  <div class="alerte" role="alert"><Icone nom="bell" /><p>Les notifications sont coupées sur cet appareil : ce rappel ne sonnera pas.</p><button type="button" class="ui-btn ui-btn--secondary ui-btn--sm" onClick={() => void activerRappels(true).then(() => dire('Notifications activées.'), direErreur)}>Activer</button></div>
);
export function ChampsTache({ v, poser, replie, children }: { v: Saisie; poser: (x: Partial<Saisie>) => void; replie?: boolean; children?: ComponentChildren }) {
  const [plus, deplierPlus] = useState(!replie);
  const auj = jourLocal();
  const raccourcis: [string, string][] = [['Aujourd’hui', auj], ['Demain', plusJours(auj, 1)], ['Lundi prochain', suivante(lireRegle('every monday')!, auj)], ['Sans date', '']];
  return (
    <>
      <div class="dates" role="group" aria-label="Échéance rapide">
        {raccourcis.map(([nom, j]) => (
          <button type="button" key={nom} class="ui-btn ui-btn--outline ui-btn--sm" aria-pressed={v.echeance === j} onClick={() => poser(j ? { echeance: j } : { echeance: '', heure: '', repeter: '' })}>{nom}</button>
        ))}
        {replie && <button type="button" class="ui-btn ui-btn--ghost ui-btn--sm" aria-expanded={plus} onClick={() => deplierPlus(!plus)}>{plus ? 'Moins d’options' : 'Plus d’options'}<Icone nom="chevron-down" /></button>}
      </div>
      {plus && <div class="champs">
        <label class="ui-field"><span class="ui-label">Échéance</span><input class="ui-input" type="date" value={v.echeance} onInput={(e) => poser({ echeance: e.currentTarget.value })} /></label>
        <label class="ui-field"><span class="ui-label">Rappel à</span><input class="ui-input" type="time" value={v.heure} onInput={(e) => poser({ heure: e.currentTarget.value })} /></label>
        <label class="ui-field"><span class="ui-label">Répéter</span>
          <select class="ui-select" value={v.repeter} onChange={(e) => poser({ repeter: e.currentTarget.value })}>
            {REPETER.map(([r, t]) => <option key={r} value={r}>{t}</option>)}
            {!REPETER.some(([r]) => r === v.repeter) && <option value={v.repeter}>{texteRegle(v.repeter)}</option>}
          </select></label>
        {children}
      </div>}
      {v.heure && !reglages.value.rappels && <RappelMuet />}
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
