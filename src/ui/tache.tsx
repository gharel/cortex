// Champs d'une tâche, communs à l'ajout et à la modification.
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { comprendre } from '../coeur/lecture.ts';
import type { Tache } from '../coeur/md.ts';
import { ecrireTache, jourLocal, lireRegle, plusJours, saisieDe, suivante, texteRegle, type Saisie } from '../coeur/taches.ts';
import { estFini } from '../coeur/teintes.ts';
import { valeur } from '../coeur/vues.ts';
import { ajouterTache, nomDeChemin, nomNote } from '../coffre.ts';
import { actives, changerTache, dire, direErreur, type NoteLue } from '../etat.ts';
import { activerRappels } from '../rappels.ts';
import { reglages } from '../reglages.ts';
import { dateLisible, Dialogue, Icone, leJour, ouvrirNote } from './commun.tsx';

const REPETER: [string, string][] = [['', 'Jamais'], ['every day', 'Tous les jours'], ['every weekday', 'Jours ouvrés'], ['every week', 'Chaque semaine'], ['every 2 weeks', 'Toutes les 2 semaines'], ['every month', 'Chaque mois'], ['every year', 'Chaque année']];

/** Un rappel ne sonne pas si les notifications sont coupées : autant le dire avant. */
const RappelMuet = () => (
  <div class="alerte" role="alert"><Icone nom="bell" /><p>Les notifications sont coupées sur cet appareil : ce rappel ne sonnera pas.</p><button type="button" class="ui-btn ui-btn--secondary ui-btn--sm" onClick={() => void activerRappels(true).then(() => dire('Notifications activées.'), direErreur)}>Activer</button></div>
);
export const raccourcis = (auj: string): [string, string][] => [['Aujourd’hui', auj], ['Demain', plusJours(auj, 1)], ['Lundi prochain', suivante(lireRegle('every monday')!, auj)], ['Sans date', '']];
export function ChampsTache({ v, poser, replie, children }: { v: Saisie; poser: (x: Partial<Saisie>) => void; replie?: boolean; children?: ComponentChildren }) {
  const [plus, deplierPlus] = useState(!replie);
  const l = raccourcis(jourLocal());
  return (
    <>
      <div class="dates" role="group" aria-label="Échéance rapide">
        {!l.some(([, j]) => j === v.echeance) && <button type="button" class="ui-btn ui-btn--outline ui-btn--sm" aria-pressed="true"><span class="phrase">{dateLisible(v.echeance)}</span></button>}
        {l.map(([nom, j]) => (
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

const heureEcrite = (h: string) => `${Number(h.slice(0, 2))} h${h.endsWith('00') ? '' : ` ${h.slice(3)}`}`;
/** Champ d'ajout : la date, l'heure et la répétition se lisent dans le titre, ou se choisissent dessous. */
export function AjouterTache({ jour = '', ouvert }: { /** Jour proposé d'office ; aujourd'hui sinon. */ jour?: string; ouvert?: boolean }) {
  const vide = { titre: '', echeance: null as string | null, heure: '', repeter: '' };
  const [v, poser] = useState(vide);
  const [telQuel, laisser] = useState(false);
  const [vers, viser] = useState('');
  const auj = jourLocal();
  const lu = telQuel ? null : comprendre(v.titre, auj);
  const s: Saisie = { titre: lu?.titre ?? v.titre, echeance: lu?.echeance || (v.echeance ?? (jour || auj)), heure: lu?.heure || v.heure, repeter: lu?.repeter || v.repeter };
  const projets = actives.value.filter((n) => valeur(n, 'type') === 'projet' && !estFini(valeur(n, 'statut_projet'))).sort((a, b) => nomNote(a).localeCompare(nomNote(b), 'fr'));
  return (
    <form class="pile" onSubmit={(e) => {
      e.preventDefault();
      if (!s.titre.trim()) return;
      // Une heure ou une répétition sans date n'a pas de point de départ : on prend aujourd'hui.
      const echeance = s.echeance || (s.heure || s.repeter ? auj : '');
      ajouterTache(ecrireTache({ ...s, echeance }), vers).then((c) => {
        poser(vide);
        laisser(false);
        viser('');
        dire(`Tâche ajoutée, ${echeance ? `pour ${leJour(echeance)}` : 'sans date'}, dans « ${nomDeChemin(c)} ».`, { action: { nom: 'Ouvrir', faire: () => ouvrirNote(c) } });
      }, direErreur);
    }}>
      <div class="saisie">
        <input class="ui-input" aria-label="Nouvelle tâche" placeholder={jour && jour !== auj ? `Ajouter une tâche pour ${leJour(jour)}` : 'Ajouter une tâche'} autocomplete="off" enterkeyhint="done" value={v.titre} onInput={(e) => (poser({ ...v, titre: e.currentTarget.value }), !e.currentTarget.value && laisser(false))} />
        <button class="ui-btn">Ajouter</button>
      </div>
      {lu && <div class="compris"><p role="status">Compris : {[lu.echeance && `pour ${leJour(lu.echeance)}`, lu.heure && `rappel à ${heureEcrite(lu.heure)}`, lu.repeter && texteRegle(lu.repeter)].filter(Boolean).join(', ')}.</p><button type="button" class="ui-btn ui-btn--ghost ui-btn--sm" onClick={() => laisser(true)}>Garder le texte tel quel</button></div>}
      {(v.titre || ouvert) && (
        // Régler une date ou une heure à la main garde le reste de ce qui a été compris.
        <ChampsTache v={s} poser={(x) => poser({ ...s, ...x })} replie>
          <label class="ui-field"><span class="ui-label">Ranger dans</span><select class="ui-select" value={vers} onChange={(e) => viser(e.currentTarget.value)}><option value="">Note du jour</option>{projets.map((n) => <option key={n.chemin} value={n.chemin}>{nomNote(n)}</option>)}</select></label>
        </ChampsTache>
      )}
    </form>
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
