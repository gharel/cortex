import '@fontsource-variable/inter';
import './styles/socle-shadcn.css';
import './styles/notes.css';
import './styles/cortex.css';
import { effect } from '@preact/signals';
import { render } from 'preact';
import { chargerPlan, chargerPropositions, executerPlan, lireCles, traiterDemandes } from './assistant.ts';
import { demarrerBrouillons } from './brouillons.ts';
import { completerLiens } from './capture.ts';
import { demarrer, direErreur, fichiers, pret } from './etat.ts';
import { lireExemple } from './exemple.ts';
import { abonnerMaj, appliquerMaj, demarrerMaj, etatMaj } from './maj.ts';
import { demarrerMajWindows, portable } from './maj-windows.ts';
import { pf } from './plateforme/index.ts';
import { demarrerRappels } from './rappels.ts';
import { transcrireEnAttente } from './transcription.ts';
import { App } from './ui/App.tsx';

render(<App />, document.getElementById('app')!);

demarrerRappels();
demarrerBrouillons();
lireCles().catch(direErreur);
demarrer().catch(direErreur);

// Ce qui arrive par la synchro ou le disque : propositions, demandes du téléphone, sons et pages à compléter.
effect(() => {
  if (!pret.value || !fichiers.value) return;
  setTimeout(() => {
    void chargerPropositions().catch(direErreur);
    void chargerPlan().catch(direErreur);
    void lireExemple().catch(direErreur);
    void traiterDemandes().catch(direErreur);
    void transcrireEnAttente().catch(direErreur);
    void completerLiens().catch(direErreur);
  });
});
setInterval(() => {
  void traiterDemandes().catch(direErreur);
  void executerPlan().catch(direErreur);
}, 60_000);

if (pf.maj) void pf.maj.portable().then((p) => {
  portable.value = p;
  if (import.meta.env.PROD) demarrerMajWindows();
}, direErreur);
// Sur le web, la nouvelle version s'applique quand l'application passe en arrière-plan, jamais pendant l'usage.
if (pf.genre === 'web' && import.meta.env.PROD) {
  abonnerMaj(() => {
    if (etatMaj() !== 'prete') return;
    document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && void appliquerMaj());
  });
  demarrerMaj({ url: `${import.meta.env.BASE_URL}sw.js` });
}
