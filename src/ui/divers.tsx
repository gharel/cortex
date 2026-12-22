// Corbeille, et menu du téléphone.
import { useState } from 'preact/hooks';
import { dossierDe, estNote, fichierDe, nomDe } from '../coeur/chemins.ts';
import { jourLocal } from '../coeur/taches.ts';
import { jetees, relireCorbeille, vues } from '../coffre.ts';
import { dire, direErreur, restaurer } from '../etat.ts';
import { pf } from '../plateforme/index.ts';
import { aller, Dialogue, Icone, leJour, lisibleChemin, ouvrirNote, type NomIcone } from './commun.tsx';
import { BoutonTheme } from './theme.tsx';

export function Corbeille() {
  const [vider, poser] = useState(false);
  const l = jetees.value;
  const nom = (c: string) => (estNote(c) ? nomDe(c) : fichierDe(c));
  const rendre = (c: string) => void restaurer(c).then(async (vers) => {
    await relireCorbeille();
    dire(estNote(vers) ? 'Note restaurée.' : 'Fichier restauré.', estNote(vers) ? { action: { nom: 'Ouvrir', faire: () => ouvrirNote(vers) } } : {});
  }).catch(direErreur);
  return (
    <div class="scene"><section class="ecran etroit">
      <div><h1>Corbeille</h1><p class="att">Ce que tu supprimes sur cet appareil reste ici jusqu’à ce que tu vides la corbeille.</p></div>
      {l.length > 0 ? (
        <>
          <div class="ui-card"><ul>{l.map((x) => <li class="ligne" key={x.chemin}><div>{nom(x.chemin)}<p class="att">{lisibleChemin(dossierDe(x.chemin)) || 'Racine du coffre'}{x.quand > 0 && `, supprimé ${leJour(jourLocal(new Date(x.quand)))}`}</p></div><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" aria-label={`Restaurer ${nom(x.chemin)}`} onClick={() => rendre(x.chemin)}><Icone nom="rotate-ccw" />Restaurer</button></li>)}</ul></div>
          <div><button type="button" class="ui-btn ui-btn--outline" onClick={() => poser(true)}><Icone nom="trash-2" />Vider la corbeille</button></div>
        </>
      ) : <p class="vide">La corbeille est vide.</p>}
      {vider && (
        <Dialogue titre="Vider la corbeille ?" fermer={() => poser(false)}>
          <p>{l.length > 1 ? `Les ${l.length} fichiers seront supprimés` : 'Le fichier sera supprimé'} pour de bon de cet appareil.</p>
          <div class="rang"><button type="button" class="ui-btn ui-btn--destructive" onClick={() => (poser(false), void pf.viderCorbeille().then(relireCorbeille).then(() => dire('Corbeille vidée.'), direErreur))}>Vider</button><button type="button" class="ui-btn ui-btn--outline" onClick={() => poser(false)}>Annuler</button></div>
        </Dialogue>
      )}
    </section></div>
  );
}

export function MenuTelephone() {
  const el = (nom: string, h: string, icone: NomIcone, nb = 0) => <button type="button" class="el" onClick={() => aller(h)}><Icone nom={icone} /><span>{nom}</span>{nb > 0 && <span class="att">{nb}</span>}</button>;
  return (
    <div class="scene"><section class="ecran">
      <h1>Menu</h1>
      <div class="arbre-tel"><nav class="nav" aria-label="Autres écrans">
        {el('Graphe', 'graphe', 'waypoints')}
        {vues.value.map((v) => el(v.nom, `vue/${encodeURIComponent(v.id)}`, v.type === 'client' ? 'user' : 'table'))}
        {el('Corbeille', 'corbeille', 'trash-2', jetees.value.length)}
        {el('Réglages', 'reglages', 'settings')}
        <BoutonTheme ligne />
      </nav></div>
    </section></div>
  );
}
