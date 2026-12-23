// Coque : barre latérale et onglets sur ordinateur, barre du bas sur téléphone.
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useState } from 'preact/hooks';
import { propositions } from '../assistant.ts';
import { voix } from '../capture.ts';
import { gardeOnglet, jetees, nomDeChemin, onglets, vues } from '../coffre.ts';
import { avis, direErreur, lancerSynchro, notes, ouvert, pret, relire, synchro } from '../etat.ts';
import { installerMajWindows, majWindows, portable } from '../maj-windows.ts';
import { connexionPossible } from '../connexion.ts';
import { pf } from '../plateforme/index.ts';
import { progres } from '../transcription.ts';
import { Assistant } from './assistant.tsx';
import { ActiverSynchro } from './activer-synchro.tsx';
import { Connexion } from './connexion.tsx';
import { Bienvenue, neuf } from './bienvenue.tsx';
import { Capture } from './capture.tsx';
import { aller, Bic, heureLisible, Icone, Menu, ouvrirNote, petit, replacer, route, touche, type Ecran, type NomIcone } from './commun.tsx';
import { Controle } from './controle.tsx';
import { Corbeille, MenuTelephone } from './divers.tsx';
import { Graphe } from './graphe.tsx';
import { Jour } from './jour.tsx';
import { Arbre, Etiquette, Liste, Notes, NouvelleNote, proposerNouvelle, Reperes } from './notes.tsx';
import { Apercu, basculerPalette, ouvrirJour, ouvrirPalette, Palette } from './palette.tsx';
import { Reglages } from './reglages.tsx';
import { BoutonTheme } from './theme.tsx';
import { NommerVersion, Versions } from './versions.tsx';
import { ReglerVue, Vue } from './vues.tsx';

const NOMS: Record<Ecran, string> = { bienvenue: 'Bienvenue', synchro: 'Activer la synchro', versions: 'Versions', jour: 'Aujourd’hui', notes: 'Notes', capture: 'Capturer', assistant: 'Assistant', graphe: 'Graphe', reglages: 'Réglages', vue: 'Vue', etiquette: 'Étiquette', corbeille: 'Corbeille', controle: 'Vérifier le coffre', liste: 'Toutes les notes', menu: 'Menu' };
const COTE: [Ecran, NomIcone][] = [['jour', 'calendar-check'], ['notes', 'file-text'], ['capture', 'plus'], ['assistant', 'sparkles'], ['graphe', 'waypoints']];
const BAS: [Ecran, NomIcone][] = [['jour', 'calendar-check'], ['notes', 'file-text'], ['capture', 'plus'], ['assistant', 'sparkles'], ['menu', 'menu']];

const Marque = () => (
  <span class="ui-appbar__brand">
    <svg class="ui-appbar__icon" aria-hidden="true" viewBox="0 0 64 64">
      <rect width="64" height="64" rx="14" fill="var(--primary)" />
      <path fill="var(--primary-foreground)" d="M17 26a15 15 0 0 1 30 0v12H17Z" />
      <path fill="none" stroke-linecap="round" stroke-linejoin="round" stroke="var(--primary-foreground)" stroke-width="6.5" d="M20.5 35c0 7-2.5 10-8.5 10M28.2 37c0 8-1.7 13-7.2 15M43.5 35c0 7 2.5 10 8.5 10M35.8 37c0 8 1.7 13 7.2 15" />
      <g fill="var(--primary)"><circle cx="26" cy="27" r="3" /><circle cx="38" cy="27" r="3" /></g>
    </svg>
    Cortex
  </span>
);
// Pas de lien dans l'application Windows, comme pour Clean.
const LienPerso = () =>
  pf.genre === 'web' ? <a class="ui-btn ui-btn--ghost ui-btn--icon ui-gh" href="https://gharel.github.io/perso/" aria-label="Projets perso de Guillaume Harel" dangerouslySetInnerHTML={{ __html: GH }} /> : null;
const GH = '<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false"> <rect class="ui-gh__tuile" width="100" height="100" rx="24" /> <path class="ui-gh__lettres" d="M29.88 55.24Q25.46 55.24 22.6 54.51Q19.74 53.78 18.37 52.3Q17 50.82 17 48.58Q17 46.5 18.34 44.96Q19.68 43.42 22.52 42.55Q25.37 41.68 29.88 41.68Q30.78 41.68 31.71 41.68Q32.65 41.68 33.55 41.68H45.43V45.6Q43.41 45.69 41.34 45.4Q39.27 45.1 37.53 44.6L37.19 44.14Q38.59 44.57 39.85 45.26Q41.11 45.94 41.89 46.9Q42.66 47.87 42.66 49.21Q42.66 51.14 41.34 52.49Q40.02 53.84 37.21 54.54Q34.39 55.24 29.88 55.24ZM36.51 64.08V63.24Q36.51 62.3 35.68 62.13Q34.86 61.96 33.08 61.96H24.4Q22.2 61.96 20.84 61.65Q19.49 61.34 18.79 60.81Q18.09 60.28 17.86 59.64Q17.62 59.01 17.62 58.38Q17.62 57.05 18.62 56.28Q19.61 55.52 21.67 55.21Q23.72 54.9 26.89 54.9L29.88 55.24Q27.27 55.24 26.24 55.51Q25.21 55.77 25.21 56.55Q25.21 56.98 25.62 57.19Q26.02 57.39 26.71 57.39H35.88Q38.96 57.39 40.74 57.84Q42.51 58.29 43.24 59.36Q43.97 60.44 43.97 62.3V64.08ZM29.88 51.17Q31.93 51.17 33.19 50.84Q34.45 50.51 35.01 49.95Q35.57 49.39 35.57 48.71Q35.57 47.93 35.01 47.37Q34.45 46.81 33.21 46.5Q31.96 46.19 29.88 46.19Q27.83 46.19 26.55 46.5Q25.27 46.81 24.68 47.37Q24.09 47.93 24.09 48.71Q24.09 49.39 24.67 49.95Q25.24 50.51 26.52 50.84Q27.79 51.17 29.88 51.17ZM67.3 57.39V51.73Q67.3 50.33 66.74 49.36Q66.18 48.4 64.77 47.92Q63.35 47.43 60.77 47.43Q59.31 47.43 57.92 47.7Q56.54 47.96 55.43 48.34Q54.33 48.71 53.68 49.08L53.61 47.59Q53.74 47.12 54.47 46.17Q55.2 45.22 56.6 44.18Q58 43.14 60.13 42.41Q62.26 41.68 65.19 41.68Q67.02 41.68 68.73 42.02Q70.44 42.36 71.8 43.16Q73.15 43.95 73.96 45.29Q74.77 46.62 74.77 48.62V57.39ZM46.52 57.39V35.92H53.99V57.39Z" /> <circle class="ui-gh__point" cx="79.65" cy="54.03" r="3.35" /> </svg>';

function EtatSynchro({ court }: { court?: boolean }) {
  const s = synchro.value;
  const [icone, texte]: [NomIcone, string] = {
    non: ['cloud-off', 'Synchro non réglée'] as [NomIcone, string],
    cours: ['refresh-cw', 'Synchronisation…'] as [NomIcone, string],
    ok: ['cloud-check', `Synchronisé à ${s.quand ? heureLisible(s.quand) : ''}`] as [NomIcone, string],
    'hors-ligne': ['cloud-off', 'Hors ligne : tout est gardé ici'] as [NomIcone, string],
    echec: ['cloud-alert', s.reconnecter ? 'À reconnecter' : (s.message ?? 'La synchro a échoué')] as [NomIcone, string],
  }[s.etat];
  const agir = () => (s.etat === 'non' ? aller(pf.genre === 'web' || connexionPossible.value ? 'synchro' : 'reglages/notes') : s.reconnecter ? aller('reglages/notes') : void lancerSynchro());
  return court ? (
    <button type="button" class={`ui-btn ui-btn--ghost ui-btn--icon etat-court ${s.etat}`} onClick={agir} aria-label={`${texte}. ${s.etat === 'non' ? 'Régler' : 'Synchroniser'}`}><Icone nom={icone} /></button>
  ) : (
    <button type="button" class={`el etat att ${s.etat}`} onClick={agir} title={s.etat === 'non' ? 'Régler la synchro' : 'Synchroniser'}><Icone nom={icone} /><span>{texte}</span></button>
  );
}

/** Nombre de propositions qui attendent un accord. */
const Pastille = () => (propositions.value.length ? <span class="nb" aria-label={`, ${propositions.value.length} à valider`}>{propositions.value.length}</span> : null);
const El = ({ id, icone, children }: { id: Ecran; icone: NomIcone; children?: ComponentChildren }) => {
  const { ecran, chemin } = route.value;
  return <button type="button" class="el" onClick={() => aller(id)} {...(ecran === id && !chemin && { 'aria-current': 'page' as const })}><Icone nom={icone} /><span>{NOMS[id]}</span>{children}</button>;
};
function Bas() {
  const { ecran, chemin, mode } = route.value;
  const ici: Ecran = ['vue', 'etiquette', 'liste', 'versions'].includes(ecran) ? 'notes' : ['graphe', 'reglages', 'corbeille', 'controle', 'synchro'].includes(ecran) ? 'menu' : ecran === 'bienvenue' ? 'jour' : ecran;
  // Appuyer sur l'écran déjà ouvert revient à son début.
  const ouvrir = (id: Ecran) => (ecran === id && !chemin && !mode ? scrollTo({ top: 0, behavior: 'smooth' }) : aller(id));
  return <nav class="bas" aria-label="Écrans">{BAS.map(([id, icone]) => <button type="button" key={id} onClick={() => ouvrir(id)} {...(ici === id && { 'aria-current': 'page' as const })}><Icone nom={icone} /><span>{NOMS[id]}</span>{id === 'assistant' && <Pastille />}</button>)}</nav>;
}
function Cote() {
  return (
    <aside class="cote" aria-label="Barre latérale">
      <div class="ui-appbar"><Marque /><div class="ui-appbar__actions"><BoutonTheme /><LienPerso /></div></div>
      <button type="button" class="chercher" onClick={ouvrirPalette}><Icone nom="search" />Chercher ou agir <kbd>{touche('K')}</kbd></button>
      <nav class="nav" aria-label="Écrans">{COTE.map(([id, icone]) => <El key={id} id={id} icone={icone}>{id === 'assistant' && <Pastille />}</El>)}</nav>
      <Reperes />
      <div class="defile"><Arbre /></div>
      <div class="pied"><El id="controle" icone="list-checks" /><El id="corbeille" icone="trash-2">{jetees.value.length > 0 && <span class="att">{jetees.value.length}</span>}</El><El id="reglages" icone="settings" /><EtatSynchro /></div>
    </aside>
  );
}
function Onglets() {
  const { chemin } = route.value;
  const l = onglets.value.filter((c) => notes.value.has(c));
  const fermer = (c: string) => {
    const i = l.indexOf(c);
    onglets.value = onglets.value.filter((x) => x !== c);
    if (c !== chemin) return;
    const suite = l[i + 1] ?? l[i - 1];
    if (suite) ouvrirNote(suite);
    else aller('notes');
  };
  // Une seule note ouverte : l'onglet répéterait son titre.
  if (l.length < 2) return null;
  return (
    <nav class="onglets" aria-label="Onglets">
      {l.map((c) => (
        <div class={`onglet${c === chemin ? ' on' : ''}`} key={c} onAuxClick={(e) => void (e.button === 1 && (e.preventDefault(), fermer(c)))}>
          <button type="button" onClick={() => ouvrirNote(c)} {...(c === chemin && { 'aria-current': 'page' as const })}>{nomDeChemin(c)}</button>
          <button type="button" class="fermer" aria-label={`Fermer l’onglet ${nomDeChemin(c)}`} onClick={() => fermer(c)}><Icone nom="x" /></button>
        </div>
      ))}
      <Bic nom="Ouvrir une autre note" icone="plus" faire={ouvrirPalette} />
    </nav>
  );
}

function Accueil() {
  const [occupe, poser] = useState(false);
  const [github, poserGithub] = useState(false);
  const ouvrir = (f: (() => Promise<string | null>) | undefined) => {
    if (!f) return;
    poser(true);
    void f().then(async (d) => {
      if (!d) return;
      ouvert.value = d;
      await relire();
      void lancerSynchro();
    }).catch(direErreur).finally(() => poser(false));
  };
  if (github) return <Connexion retour={() => poserGithub(false)} />;
  return (
    <div class="accueil">
      <h1>Où sont tes notes ?</h1>
      <p>Cortex lit et écrit de simples fichiers dans un dossier de ton PC. Ils restent à toi, lisibles par n’importe quel éditeur.</p>
      <div class="deux">
        <div class="ui-card"><h2>Je commence</h2><p class="att">{portable.value ? 'Crée le dossier « Mes notes » à côté de Cortex.' : 'Crée le dossier « Cortex » dans tes Documents.'}</p><div><button type="button" class="ui-btn" disabled={occupe} onClick={() => ouvrir(pf.creerDossier)}>Créer mon dossier</button></div></div>
        <div class="ui-card"><h2>J’ai déjà des notes</h2><p class="att">Ouvre un dossier de fichiers Markdown, par exemple celui d’Obsidian. Rien n’est converti.</p><div><button type="button" class="ui-btn ui-btn--outline" disabled={occupe} onClick={() => ouvrir(pf.choisirDossier)}>Choisir le dossier</button></div></div>
        {connexionPossible.value && <div class="ui-card"><h2>Mes notes sont sur GitHub</h2><p class="att">Cortex les récupère dans un dossier de ce PC, puis les garde à jour.</p><div><button type="button" class="ui-btn ui-btn--outline" disabled={occupe} onClick={() => poserGithub(true)}>Se connecter avec GitHub</button></div></div>}
      </div>
    </div>
  );
}

const Avis = () => (
  <div id="avis" role={avis.value?.erreur ? 'alert' : 'status'} hidden={!avis.value}>
    {avis.value && <><span>{avis.value.texte}</span>{avis.value.action && <button type="button" onClick={() => { const a = avis.value?.action; avis.value = null; a?.faire(); }}>{avis.value.action.nom}</button>}</>}
  </div>
);

const ecranDe = () => {
  const { ecran, chemin, mode, version } = route.value;
  switch (ecran) {
    // Un coffre vide commence par un choix ; le reste de l'application reste accessible.
    case 'jour': return neuf.value ? <Bienvenue /> : <Jour />;
    case 'bienvenue': return <Bienvenue />;
    case 'synchro': {
      if (connexionPossible.value && !mode?.startsWith('cle')) return <Connexion mode={mode} retour={() => aller(['source', 'reprendre'].includes(mode ?? '') ? 'bienvenue' : 'reglages/notes')} />;
      return pf.genre === 'web' ? <ActiverSynchro reprise={Boolean(mode?.endsWith('reprendre'))} /> : <Reglages />;
    }
    case 'notes': return <Notes />;
    case 'versions': return notes.value.has(chemin!) ? <Versions key={chemin} chemin={chemin!} version={version} /> : <Notes />;
    case 'capture': return <Capture />;
    case 'assistant': return <Assistant />;
    case 'graphe': return <Graphe choisie={mode} />;
    case 'vue': return <Vue key={mode} id={mode} />;
    case 'etiquette': return <Etiquette nom={mode ?? ''} />;
    case 'corbeille': return <Corbeille />;
    case 'liste': return <Liste />;
    case 'controle': return <Controle />;
    case 'menu': return <MenuTelephone />;
    case 'reglages': return <Reglages />;
  }
};
export function App() {
  const { ecran, chemin, mode } = route.value;
  useLayoutEffect(replacer, [route.value]);
  useEffect(() => {
    const auClavier = (e: KeyboardEvent) => {
      if ((pf.genre === 'windows' && ouvert.value === null) || e.shiftKey) return;
      const ctrl = (e.ctrlKey || e.metaKey) && !e.altKey;
      const k = e.key.toLowerCase();
      const boiteOuverte = document.querySelector('dialog[open]:not(.palette)');
      if (ctrl && k === 'k' && !boiteOuverte) basculerPalette();
      else if (document.querySelector('dialog[open]')) return;
      else if (ctrl && k === 'j') ouvrirJour();
      else if (pf.genre === 'web' ? e.altKey && !e.ctrlKey && e.code === 'KeyN' : ctrl && k === 'n') proposerNouvelle();
      else return;
      e.preventDefault();
    };
    const message = (e: MessageEvent<{ type?: string; hash?: string }>) => void (e.data?.type === 'ouvrir' && e.data.hash && (location.hash = e.data.hash));
    addEventListener('keydown', auClavier);
    navigator.serviceWorker?.addEventListener('message', message);
    return () => {
      removeEventListener('keydown', auClavier);
      navigator.serviceWorker?.removeEventListener('message', message);
    };
  }, []);
  // Une proposition se lit et s'accepte ici : le message qui l'annonce ne doit pas la recouvrir.
  useEffect(() => void (ecran === 'assistant' && (avis.value = null)), [ecran]);
  const presente = Boolean(chemin && notes.value.has(chemin));
  useEffect(() => void (presente && gardeOnglet(chemin!)), [chemin, presente]);
  useEffect(() => {
    const nom = chemin ? nomDeChemin(chemin) : ecran === 'vue' ? (vues.value.find((v) => v.id === mode)?.nom ?? NOMS.vue) : ecran === 'etiquette' ? `#${mode}` : NOMS[ecran];
    document.title = `${nom} · Cortex`;
  }, [route.value, vues.value]);
  const ferme = pf.genre === 'windows' && ouvert.value === null;
  if (ferme) return <><header class="haut ui-appbar seul"><Marque /><div class="ui-appbar__actions"><BoutonTheme /></div></header><main class="scene"><Accueil /></main><Avis /></>;
  const bandeaux = (
    <>
      {voix.value.etat === 'cours' && ecran !== 'capture' && <button type="button" class="ui-btn ui-btn--outline bandeau" onClick={() => aller('capture/voix')}><Icone nom="mic" />Dictée en cours : y revenir</button>}
      {majWindows.value.etat === 'prete' && <button type="button" class="ui-btn ui-btn--outline bandeau" onClick={() => void installerMajWindows()}><Icone nom="refresh-cw" />Cortex {majWindows.value.version} est {portable.value ? 'disponible : télécharger' : 'prêt : redémarrer'}</button>}
      {progres.value && ecran !== 'capture' && <p class="att bandeau" role="status">{progres.value}</p>}
    </>
  );
  return (
    <>
      <div class="app">
        {!petit.value && <Cote />}
        <div class="centre">
          {petit.value ? (
            <header class="haut ui-appbar"><Marque /><div class="ui-appbar__actions"><Bic nom="Chercher ou agir" icone="search" faire={ouvrirPalette} /><EtatSynchro court /><LienPerso /></div></header>
          ) : <Onglets />}
          <main>{bandeaux}{pret.value ? ecranDe() : <div class="scene"><p class="att">Lecture des notes…</p></div>}</main>
        </div>
      </div>
      {petit.value && <Bas />}
      <NouvelleNote />
      <NommerVersion />
      <ReglerVue />
      <Palette />
      <Menu />
      <Apercu />
      <Avis />
    </>
  );
}
