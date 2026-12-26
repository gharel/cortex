// Premier lancement, et rappel de l'exemple tant qu'il est là.
import { computed } from '@preact/signals';
import { useState } from 'preact/hooks';
import { boite, dire, direErreur, lancerSynchro, notes, ouvert, relire, synchro } from '../etat.ts';
import { connexionPossible } from '../connexion.ts';
import { creerExemple, creerStructure, exemple, modifiees, retirerExemple } from '../exemple.ts';
import type { Teinte } from '../coeur/teintes.ts';
import { pf } from '../plateforme/index.ts';
import { aller, Dialogue, Icone, type NomIcone } from './commun.tsx';
import { creerEtOuvrir } from './notes.tsx';

export const neuf = computed(() => !notes.value.size && synchro.value.etat !== 'cours');
type Depart = 'exemple' | 'structure' | 'vide' | 'reprendre';
const CHOIX: [Depart, string, string, NomIcone, Teinte][] = [
  ['exemple', 'Découvrir avec un exemple', 'Dix notes reliées : projets, clients, tâches. Tu les retires en un geste.', 'book-open', 'projet'],
  ['structure', 'Partir d’une structure prête', 'Dossiers À trier, Projets, Clients, Ressources, Journal, Archives et Modèles, avec quatre modèles de notes.', 'folder-plus', 'client'],
  ['vide', 'Commencer vide', 'Une seule note, et tu organises à ta façon.', 'file-text', 'ressource'],
  ['reprendre', 'Reprendre mes notes', pf.genre === 'web' ? 'Depuis ton dépôt GitHub. Dans l’application Windows, aussi depuis un dossier.' : 'Depuis un dossier de ce PC, Obsidian compris. Rien n’est converti.', 'cloud-check', 'cr'],
];
const retirer = (garder?: string[]) => void retirerExemple(garder).then(() => dire('Exemple retiré. Ses notes sont dans la corbeille.'), direErreur);
export function Bienvenue() {
  const [occupe, poser] = useState(false);
  const partir = async (k: Depart) => {
    poser(true);
    try {
      if (k === 'exemple') {
        await creerExemple();
        dire('Exemple ajouté : dix notes à explorer.', { action: { nom: 'Retirer', faire: () => retirer() } });
      } else if (k === 'structure') {
        await creerStructure();
        dire('Structure créée : sept dossiers, dont « Modèles » avec ses quatre modèles.');
      } else if (k === 'vide') return await creerEtOuvrir('Ma première note', boite.value);
      else if (pf.genre === 'web') return aller('synchro/reprendre');
      else if (connexionPossible.value) return aller('synchro/source');
      else {
        const d = await pf.choisirDossier?.();
        if (!d) return;
        ouvert.value = d;
        await relire();
        void lancerSynchro();
      }
      aller('jour');
    } catch (e) {
      direErreur(e);
    } finally {
      poser(false);
    }
  };
  return (
    <div class="scene"><section class="ecran etroit">
      <div><h1>Bienvenue dans Cortex</h1><p class="att">Tes notes restent des fichiers à toi. Comment veux-tu commencer ?</p>{pf.genre === 'web' && <p class="att">Sans synchro, elles ne sont que dans ce navigateur : tu pourras l’activer ensuite pour ne pas les perdre.</p>}</div>
      <div class="departs">{CHOIX.map(([k, t, d, i, c]) => <button type="button" key={k} data-t={c} disabled={occupe} onClick={() => void partir(k)}><span class="jeton"><Icone nom={i} /></span><span><strong>{t}</strong><span class="att">{d}</span></span><Icone nom="chevron-right" /></button>)}</div>
      <p class="att">Tu pourras changer d’avis : rien n’est définitif.</p>
    </section></div>
  );
}
/** Rappelle que ces notes sont un exemple, et propose de les retirer. */
export function Exemple() {
  const [demande, poser] = useState<string[] | null>(null);
  if (!exemple.value) return null;
  const agir = () => {
    const l = modifiees();
    if (l.length) poser(l);
    else retirer();
  };
  return (
    <div class="alerte neutre"><Icone nom="book-open" /><p>Ces notes sont un exemple : explore, modifie, puis retire-les quand tu veux.</p><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" onClick={agir}>Retirer l’exemple</button>
      {demande && (
        <Dialogue titre="Retirer l’exemple ?" fermer={() => poser(null)}>
          <p>{demande.length > 1 ? `Tu as modifié ${demande.length} de ces notes.` : 'Tu as modifié une de ces notes.'} Tout ce qui est retiré reste dans la corbeille.</p>
          <div class="rang"><button type="button" class="ui-btn" onClick={() => (poser(null), retirer())}>Tout retirer</button><button type="button" class="ui-btn ui-btn--outline" onClick={() => (poser(null), retirer(demande))}>{demande.length > 1 ? 'Garder mes notes modifiées' : 'Garder ma note modifiée'}</button></div>
        </Dialogue>
      )}</div>
  );
}
