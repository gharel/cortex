// Sur le web sans synchro, les notes ne sont que dans ce navigateur : le dire, et de quoi en garder une copie.
import { useEffect, useState } from 'preact/hooks';
import { jourLocal } from '../coeur/taches.ts';
import { zip } from '../coeur/zip.ts';
import { dire, direErreur, estModele, fichiers, notes, synchro } from '../etat.ts';
import { exemple } from '../exemple.ts';
import { pf } from '../plateforme/index.ts';
import { aller, Icone } from './commun.tsx';

async function telecharger(): Promise<void> {
  const l: [string, Uint8Array][] = [];
  for (const c of [...fichiers.value.keys()].sort()) {
    const o = await pf.lire(c);
    if (o) l.push([c, o]);
  }
  const url = URL.createObjectURL(new Blob(zip(l), { type: 'application/zip' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `notes-cortex-${jourLocal()}.zip`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  dire(`Copie préparée : ${notes.value.size} ${notes.value.size > 1 ? 'notes' : 'note'}, dans un fichier ZIP.`);
}
export function Telecharger() {
  const [occupe, poser] = useState(false);
  return <button type="button" class="ui-btn ui-btn--outline ui-btn--sm" disabled={occupe || !fichiers.value.size} onClick={() => (poser(true), void telecharger().catch(direErreur).finally(() => poser(false)))}>{occupe ? 'Préparation…' : 'Télécharger une copie'}</button>;
}
/** Notes écrites par l'utilisateur : ni les modèles, ni l'exemple resté tel quel. */
const personnelles = () => [...notes.value.values()].some((n) => !estModele(n.chemin) && exemple.value?.[n.chemin] !== n.sha);
export function SansSynchro() {
  const [reglee, poser] = useState(true);
  useEffect(() => void pf.synchroReglee().then(poser, direErreur), [synchro.value.etat]);
  if (pf.genre !== 'web' || reglee || !personnelles()) return null;
  return (
    <div class="alerte" role="note"><Icone nom="cloud-off" /><p><strong>Tes notes ne sont que dans ce navigateur.</strong> Il peut les effacer, par exemple si tu vides ses données ou si tu n’ouvres plus Cortex.</p>
      <div class="rang"><button type="button" class="ui-btn ui-btn--sm" onClick={() => aller('synchro')}>Activer la synchro</button><Telecharger /></div></div>
  );
}
