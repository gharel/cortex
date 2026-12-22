// Contrôle du coffre, sans IA : ce qui est cassé, dépassé ou vide, à corriger sur place.
import { useMemo } from 'preact/hooks';
import { controler, type Probleme } from '../assistant.ts';
import { nomDe } from '../coeur/chemins.ts';
import { nomChamp } from '../coeur/proprietes.ts';
import { valeur } from '../coeur/vues.ts';
import { boite, fichiers, notes } from '../etat.ts';
import { Icone, leJour, LienNote } from './commun.tsx';
import { useMorceaux } from './morceaux.tsx';
import { ChampPropriete } from './note.tsx';
import { creerEtOuvrir } from './notes.tsx';

const GENRES: [Probleme['genre'], string, string][] = [
  ['retard', 'Échéances dépassées', 'Projets pas encore terminés et prochaines actions de clients. Change la date, ou ouvre la note.'],
  ['statut', 'Statuts vides', 'Choisis un statut pour que la note trouve sa place dans le kanban.'],
  ['date', 'Dates illisibles', 'Ces dates ne sont comprises ni par les vues, ni par le calendrier.'],
  ['lien', 'Liens cassés', 'La note visée n’existe pas : crée-la, ou ouvre la note pour corriger le lien.'],
  ['fichier', 'Fichiers introuvables', 'L’image ou le fichier montré dans la note n’est pas dans le coffre. Ouvre la note pour corriger son nom ou le retirer.'],
];
function Partie({ titre, aide, l }: { titre: string; aide: string; l: Probleme[] }) {
  const [vus, suite] = useMorceaux(l, 30, titre);
  return (
    <section class="ui-card" aria-label={titre}>
      <div><h2>{titre} <span class="att">{l.length}</span></h2><p class="att">{aide}</p></div>
      <ul>{vus.map((p) => {
        const n = notes.value.get(p.chemin);
        if (!n) return null;
        return (
          <li class="ligne corriger" key={`${p.chemin}|${p.cle}`}>
            <div><LienNote chemin={p.chemin} /><p class="att">{p.genre === 'fichier' ? p.cle : p.genre === 'lien' ? <>vise « {nomDe(p.cle)} »</> : p.genre === 'date' ? `${nomChamp(p.cle)} : ${valeur(n, p.cle)}` : p.genre === 'retard' ? `${nomChamp(p.cle)} ${leJour(valeur(n, p.cle).slice(0, 10))}` : nomChamp(p.cle)}</p></div>
            {p.genre === 'lien' ? <button type="button" class="ui-btn ui-btn--outline ui-btn--sm" aria-label={`Créer la note ${nomDe(p.cle)}`} onClick={() => void creerEtOuvrir(nomDe(p.cle), boite.value)}><Icone nom="plus" />Créer</button>
              : p.genre !== 'fichier' && <span class="cell encadre"><ChampPropriete n={n} cle={p.cle} annonce /></span>}
          </li>
        );
      })}</ul>
      {suite}
    </section>
  );
}
export function Controle() {
  const l = useMemo(controler, [notes.value, fichiers.value]);
  return (
    <div class="scene"><section class="ecran etroit">
      <div><h1>Vérifier le coffre</h1><p class="att">{l.length ? `${l.length > 1 ? `${l.length} points à revoir` : 'Un point à revoir'}. La liste se met à jour toute seule, sans IA.` : 'Liens, fichiers, échéances, statuts et dates sont relus à chaque changement, sans IA.'}</p></div>
      {GENRES.map(([g, titre, aide]) => { const x = l.filter((p) => p.genre === g); return x.length > 0 && <Partie key={g} titre={titre} aide={aide} l={x} />; })}
      {!l.length && <p class="vide">Tout est en ordre.</p>}
    </section></div>
  );
}
