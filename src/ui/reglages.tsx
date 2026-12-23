import type { ComponentChildren } from 'preact';
import { signal } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import { acces, lireCles, manque, moteurDe } from '../assistant.ts';
import { listerModeles, MOTEURS, nomModele, type IdMoteur, type Moteur } from '../coeur/ia.ts';
import { estNote } from '../coeur/chemins.ts';
import { archives, boite, creerNote, dire, direErreur, dossierModeles, dossiers, DOSSIERS_NEUFS, fichiers, journal, lancerSynchro, notes, ouvert, relire, synchro } from '../etat.ts';
import { abonnerMaj, appliquerMaj, etatMaj, majOccupee, rechercherMaj, TEXTES_MAJ } from '../maj.ts';
import { compte, connexionPossible, lireConnexion } from '../connexion.ts';
import { Exemple } from './bienvenue.tsx';
import { CompteGitHub } from './connexion.tsx';
import { chercherMajWindows, installerMajWindows, majWindows, portable } from '../maj-windows.ts';
import { ouvrirNotes } from '../notes.ts';
import { NOTES } from '../notes-version.ts';
import { pf } from '../plateforme/index.ts';
import { activerRappels, relier } from '../rappels.ts';
import { regler, reglages, type Reglages as TReglages } from '../reglages.ts';
import { Telecharger } from './sauvegarde.tsx';
import { aller, heureLisible, Icone, lisibleChemin, ouvrirNote, route, touche, type NomIcone } from './commun.tsx';

/** Champ secret : la valeur enregistrée n'est jamais réaffichée. */
function Secret({ nom, titre, aide, change, verifier }: { nom: string; titre: string; aide?: string; change?: () => void; verifier?: () => Promise<string> }) {
  const [v, poser] = useState('');
  const [present, poserPresent] = useState(false);
  useEffect(() => void pf.secret(nom).then((s) => poserPresent(Boolean(s))), [nom]);
  const [occupe, poserOccupe] = useState(false);
  const garder = async (x: string) => {
    poserOccupe(true);
    try {
      const avant = verifier ? await pf.secret(nom) : '';
      await pf.poserSecret(nom, x.trim());
      if (x.trim() && verifier) {
        const refus = await verifier();
        if (refus) {
          await pf.poserSecret(nom, avant);
          return dire(refus, { erreur: true });
        }
      }
      poser('');
      poserPresent(Boolean(x.trim()));
      if (!verifier || !x.trim()) dire(x.trim() ? 'Enregistré.' : 'Effacé.');
      change?.();
    } catch (e) {
      direErreur(e);
    } finally {
      poserOccupe(false);
      void lireCles();
    }
  };
  return (
    <form class="ui-field" onSubmit={(e) => (e.preventDefault(), void (v.trim() && garder(v)))}>
      <label class="ui-label" for={`s-${nom}`}>{titre}</label>
      <div class="rang serre"><input class="ui-input" id={`s-${nom}`} type="password" autocomplete="off" placeholder={present ? 'Enregistré' : ''} value={v} onInput={(e) => poser(e.currentTarget.value)} />
        {present && !v ? <button type="button" class="ui-btn ui-btn--outline" onClick={() => void garder('')}>Effacer</button> : <button class="ui-btn" disabled={!v.trim() || occupe}>{occupe && verifier ? 'Vérification…' : 'Enregistrer'}</button>}</div>
      {aide && <p class="ui-field__description">{aide}</p>}
    </form>
  );
}

/** Toujours proposés pour Claude, avant même d'avoir lu la liste du compte. */
const CONSEILS: Record<string, string> = { 'claude-opus-5-6': 'conseillé', 'claude-sonnet-5-6': 'plus rapide', 'claude-haiku-5-5': 'moins cher' };
const listes = signal<Partial<Record<IdMoteur, string[]>>>({});
function UnMoteur({ m }: { m: Moteur }) {
  const r = reglages.value.moteurs[m.id];
  const v = moteurDe(m.id);
  const modeles = [...new Set([...(m.id === 'claude' ? Object.keys(CONSEILS) : []), ...(v.modele ? [v.modele] : []), ...(listes.value[m.id] ?? [])])];
  const [etat, poserEtat] = useState<{ ok: boolean; t: string } | null>(null);
  const poser = (x: { url?: string; modele?: string }) => regler({ moteurs: { ...reglages.value.moteurs, [m.id]: { ...r, ...x } } });
  /** Rend le message d'un refus de clé, sinon une chaîne vide : un service injoignable ne condamne pas la clé. */
  const tester = async (neuve = false): Promise<string> => {
    poserEtat({ ok: true, t: 'Connexion…' });
    try {
      const l = await listerModeles(await acces(m.id));
      listes.value = { ...listes.value, [m.id]: l };
      if (!v.modele && l.length === 1) poser({ modele: l[0]! });
      poserEtat({ ok: true, t: l.length ? `${neuve ? 'Clé acceptée' : 'Connecté'} : ${l.length} modèle${l.length > 1 ? 's' : ''} disponible${l.length > 1 ? 's' : ''}.` : 'Connecté, mais aucun modèle n’est chargé.' });
    } catch (e) {
      const t = e instanceof Error ? e.message : String(e);
      const refus = /refuse/.test(t);
      poserEtat({ ok: false, t: neuve ? (refus ? t : `Clé enregistrée, mais pas vérifiée. ${t}`) : t });
      if (refus) return t;
    }
    return '';
  };
  return (
    <details class="moteur" open={sessionStorage.getItem('cortex:ia') === m.id}>
      <summary>{m.nom}<span class="att"> {manque(m.id) === 'cle' ? 'clé à ajouter' : nomModele(v.modele) || 'modèle à choisir'}</span></summary>
      <div class="pile espace">
        {m.local && pf.genre === 'web' && <p class="att">Ce serveur tourne sur ton PC. Depuis un autre appareil, les demandes passent par l’application Windows.</p>}
        {m.local && <label class="ui-field"><span class="ui-label">Adresse</span><input class="ui-input" type="url" value={v.url} onChange={(e) => poser({ url: e.currentTarget.value.trim() })} /></label>}
        <Secret nom={m.id} verifier={() => tester(true)} titre={m.local ? 'Clé (si le serveur en demande une)' : 'Clé d’accès'} {...(!m.local && { aide: pf.genre === 'web' ? 'Vérifiée dès que tu l’enregistres. Chiffrée sur cet appareil, envoyée seulement à ce service. Fixe un plafond de dépense chez lui.' : 'Vérifiée dès que tu l’enregistres. Gardée dans le coffre de Windows, envoyée seulement à ce service.' })} />
        {m.cle && <div class="rang"><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" onClick={() => pf.ouvrirLien(m.cle!.page)}><Icone nom="external-link" />Créer une clé</button><span class="att">Payant à l’usage, à part d’un abonnement {m.cle.abonnement}.</span></div>}
        <label class="ui-field"><span class="ui-label">Modèle</span><select class="ui-select" value={v.modele} onChange={(e) => poser({ modele: e.currentTarget.value })}>{!v.modele && <option value="">{modeles.length ? 'À choisir' : 'Teste la connexion pour voir la liste'}</option>}{modeles.map((x) => <option key={x} value={x}>{nomModele(x)}{m.id === 'claude' && CONSEILS[x] && ` (${CONSEILS[x]})`}</option>)}</select></label>
        <div class="rang"><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" onClick={() => void tester()}>Tester la connexion</button>{etat && <span role="status" class={etat.ok ? 'att' : 'retard'}>{etat.t}</span>}</div>
      </div>
    </details>
  );
}

// Le code commun vouvoie ; Cortex tutoie partout.
const TEXTES: typeof TEXTES_MAJ = { ...TEXTES_MAJ, 'a-jour': 'Tu as la dernière version.', 'hors-ligne': 'Pas de connexion. Réessaie une fois en ligne.', echec: 'La recherche a échoué. Réessaie dans un instant.' };
function MiseAJour() {
  const [web, poser] = useState(etatMaj);
  useEffect(() => abonnerMaj(() => poser(etatMaj())), []);
  const windows = pf.genre === 'windows';
  const etat = windows ? majWindows.value.etat : web;
  const [rechercher, appliquer] = windows ? [() => chercherMajWindows(true), installerMajWindows] : [rechercherMaj, appliquerMaj];
  return <div class="rang"><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" aria-disabled={majOccupee(etat)} onClick={() => void (etat === 'prete' ? appliquer() : rechercher())}>{etat === 'prete' ? (portable.value ? 'Télécharger' : windows ? 'Redémarrer pour mettre à jour' : 'Mettre à jour') : 'Rechercher une mise à jour'}</button><span class="att" role="status">{portable.value && etat === 'prete' ? `Cortex ${majWindows.value.version} est disponible. Remplace ton fichier par le nouveau : tes réglages restent à côté.` : TEXTES[etat]}</span></div>;
}

const CONSIGNES = '# Consignes de l’assistant\n\n- Réponses courtes, en français.\n- Zéro invention : une information manquante s’écrit « À compléter ».\n- Un élément à trier va dans la note qu’il complète ; sinon, il a sa propre note.\n';
function Organisation() {
  const r = reglages.value;
  const choix: ['boite' | 'archives' | 'journal' | 'modeles', string, string][] = [['boite', 'Captures et notes à trier', boite.value], ['archives', 'Archives', archives.value], ['journal', 'Notes du jour', journal.value], ['modeles', 'Modèles', dossierModeles.value]];
  const agents = notes.value.has('AGENTS.md');
  return (
    <div class="ui-card"><div><h2>Coffre</h2><p class="att">Cortex reprend l’organisation de tes notes. Change un dossier s’il s’est trompé.</p></div>
      <Exemple />
      {choix.map(([k, nom, vu]) => (
        <label class="ui-field" key={k}><span class="ui-label">{nom}</span>
          <select class="ui-select" value={r[k]} onChange={(e) => regler({ [k]: e.currentTarget.value })}><option value="">{r[k] ? 'Reconnaître tout seul' : vu ? `${lisibleChemin(vu)} (reconnu)` : 'Modèles fournis par Cortex'}</option>{[...new Set([...(r[k] ? [r[k]] : []), ...(dossiers.value.length ? dossiers.value : DOSSIERS_NEUFS)])].map((d) => <option key={d} value={d}>{lisibleChemin(d)}</option>)}</select></label>
      ))}
      <div class="ligne"><div>Consignes de l’assistant<p class="att">{agents ? 'Lues dans AGENTS.md à chaque demande.' : 'Écris dans AGENTS.md comment ranger et rédiger : l’assistant le lit à chaque demande.'}</p></div>
        <button type="button" class="ui-btn ui-btn--outline ui-btn--sm" onClick={() => (agents ? ouvrirNote('AGENTS.md') : void creerNote('', 'AGENTS', CONSIGNES).then(ouvrirNote, direErreur))}>{agents ? 'Ouvrir' : 'Créer'}</button></div>
    </div>
  );
}
function Coffre() {
  const r = reglages.value;
  const s = synchro.value;
  const etat = s.etat === 'ok' ? `Synchronisé à ${heureLisible(s.quand!)}.` : s.etat === 'echec' ? s.message : s.etat === 'cours' ? 'Synchronisation…' : s.etat === 'hors-ligne' ? 'Hors ligne.' : '';
  useEffect(() => void lireConnexion(pf).catch(direErreur), [s.etat]);
  const [relie, poserRelie] = useState<{ depot: string; connexion: boolean } | null>(null);
  useEffect(() => void pf.depot?.relie().then(poserRelie, direErreur), [ouvert.value, s.etat]);
  // Sur Windows, un dossier relié par l'accès git du PC se passe de la connexion.
  const connecte = compte.value && (pf.genre === 'web' ? r.depot : relie?.connexion) ? compte.value : null;
  // Réglé à la main, au choix ; le dépôt déjà relié reste visible.
  const guide = useRef(!r.depot);
  if (connecte) guide.current = true;
  const champs = (
    <>
      <label class="ui-field"><span class="ui-label">Dépôt GitHub privé</span><input class="ui-input" placeholder="compte/depot" autocapitalize="none" autocorrect="off" spellcheck={false} value={r.depot} onChange={(e) => regler({ depot: e.currentTarget.value.trim().replace(/^https:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, '') })} /></label>
      <Secret nom="github" titre="Clé d’accès GitHub" aide="Elle commence par « github_pat_ » et reste sur cet appareil." change={() => void lancerSynchro()} />
    </>
  );
  const medias = [...fichiers.value.keys()].filter((c) => !estNote(c) && !c.startsWith('.')).length;
  return (
    <div class="ui-card"><h2>Notes et synchro</h2>
      {pf.genre === 'windows' ? (
        <>
          <div class="ligne"><div>Dossier sur ce PC<p class="att">{ouvert.value}</p></div><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" onClick={() => void pf.choisirDossier?.().then(async (d) => { if (d) { ouvert.value = d; await relire(); void lancerSynchro(); } }).catch(direErreur)}>Changer</button></div>
          {connecte ? <CompteGitHub {...connecte}>{etat}</CompteGitHub>
            : s.etat !== 'non' ? <p class="att">{etat}{relie && ' Cortex utilise l’accès git déjà réglé sur ce PC.'}</p>
            : connexionPossible.value ? <div class="pile"><p>Retrouve tes notes sur tous tes appareils, avec toutes leurs versions, par un dépôt GitHub privé.</p><div><button type="button" class="ui-btn" onClick={() => aller('synchro')}><Icone nom="cloud-check" />Se connecter avec GitHub</button></div></div>
            : <p class="att">Pour synchroniser, ce dossier doit être un dépôt git relié à un dépôt GitHub privé. Cortex utilise alors l’accès git déjà réglé sur ce PC.</p>}
        </>
      ) : (
        <>
          <p class="att">Sur cet appareil, lisibles hors ligne : {notes.value.size} {notes.value.size > 1 ? 'notes' : 'note'}{medias > 0 && `, ${medias} ${medias > 1 ? 'fichiers joints' : 'fichier joint'}`}.</p>
          {connecte && <CompteGitHub {...connecte}>{etat}</CompteGitHub>}
          {s.etat === 'non' && !connecte && <div class="pile"><p>Retrouve tes notes sur tous tes appareils, avec toutes leurs versions, par un dépôt GitHub privé.</p><div><button type="button" class="ui-btn" onClick={() => aller('synchro')}><Icone nom="cloud-check" />{connexionPossible.value ? 'Se connecter avec GitHub' : 'Activer la synchro'}</button></div></div>}
          <div><Telecharger /></div>
          {connecte ? null : guide.current ? <details><summary>J’ai déjà un dépôt et une clé</summary><div class="pile espace">{champs}</div></details> : champs}
          {etat && !connecte && <p class={s.etat === 'echec' ? 'retard' : 'att'} role="status">{etat}</p>}
        </>
      )}
      {s.etat !== 'non' && !connecte && <div><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" disabled={s.etat === 'cours'} onClick={() => void lancerSynchro()}>Synchroniser</button></div>}
      <label class="ui-field"><span class="ui-label">Nom de cet appareil</span><input class="ui-input" value={r.appareil} onChange={(e) => regler({ appareil: e.currentTarget.value.trim() || 'Appareil' })} /></label>
      {pf.genre === 'web' && <details><summary>Réglage avancé</summary><div><label class="ui-field"><span class="ui-label">Branche du dépôt</span><input class="ui-input" autocapitalize="none" spellcheck={false} value={r.branche} onChange={(e) => regler({ branche: e.currentTarget.value.trim() || 'main' })} /></label></div></details>}
    </div>
  );
}

function Rappels() {
  const r = reglages.value;
  return (
    <div class="ui-card"><h2>Rappels</h2>
      <div class="ligne"><div><label for="r-actifs">Notifications sur cet appareil</label><p class="att">{pf.genre === 'windows' ? 'Tant que Cortex tourne, fenêtre fermée comprise.' : 'Cortex te prévient à l’heure dite, tant qu’il est ouvert.'}</p></div><input class="ui-switch" id="r-actifs" type="checkbox" role="switch" checked={r.rappels} onChange={(e) => void activerRappels(e.currentTarget.checked).catch(direErreur)} /></div>
      <label class="ui-field"><span class="ui-label">Heure des échéances sans heure</span><input class="ui-input" type="time" value={r.heureRappel} onChange={(e) => e.currentTarget.value && regler({ heureRappel: e.currentTarget.value })} /></label>
      <details><summary>{pf.genre === 'web' ? 'Être prévenu quand Cortex est fermé' : 'Prévenir aussi le téléphone'}</summary>
          <div class="pile espace">
            <p class="att">Il faut installer un petit programme gratuit, le relais, sur ton compte Cloudflare. Il ne reçoit que les heures, jamais le texte de tes tâches. Compte dix minutes.</p>
            <label class="ui-field"><span class="ui-label">Adresse du relais</span><input class="ui-input" type="url" placeholder="https://" value={r.relais} onChange={(e) => regler({ relais: e.currentTarget.value.trim() })} /></label>
            <Secret nom="relais" titre="Mot de passe du relais" />
            <div class="rang"><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" disabled={!r.relais} onClick={() => void (pf.genre === 'web' ? activerRappels(true) : Promise.resolve()).then(relier).then(() => dire('Cet appareil est relié au relais.'), direErreur)}>Relier cet appareil</button><button type="button" class="lien" onClick={() => pf.ouvrirLien('https://github.com/gharel/cortex/blob/main/docs/RELAIS.md')}>Installer le relais</button></div>
          </div>
      </details>
    </div>
  );
}

const Ia = () => {
  useEffect(() => () => sessionStorage.removeItem('cortex:ia'), []);
  return <div class="ui-card"><h2>IA</h2><p class="att">Une seule suffit. Elle reçoit ta demande, les notes utiles et leurs titres. Pour ranger ou modifier tes notes, les titres de toutes les autres et les noms de tes dossiers partent aussi.</p>{MOTEURS.map((m) => <UnMoteur key={m.id} m={m} />)}</div>;
};
function Dictee() {
  const r = reglages.value;
  return (
    <div class="ui-card"><h2>Dictée</h2>
      <label class="ui-field"><span class="ui-label">Transcrire les notes vocales</span><select class="ui-select" value={r.transcription} onChange={(e) => regler({ transcription: e.currentTarget.value as TReglages['transcription'] })}><option value="non">Pas sur cet appareil</option><option value="appareil">Sur cet appareil, gratuitement</option><option value="openai">Avec OpenAI</option></select>
        <span class="ui-field__description">{r.transcription === 'appareil' ? 'Le modèle Whisper est téléchargé une fois, au premier usage. Le son ne quitte pas l’appareil. À réserver au PC : c’est lourd pour un téléphone.' : r.transcription === 'openai' ? 'Le son est envoyé à OpenAI avec la clé enregistrée dans IA.' : 'Un autre appareil où elle est activée s’en charge.'}</span></label>
      <div class="ligne"><div><label for="r-son">Garder le son après transcription</label></div><input class="ui-switch" id="r-son" type="checkbox" role="switch" checked={r.garderSon} onChange={(e) => regler({ garderSon: e.currentTarget.checked })} /></div>
    </div>
  );
}
const RACCOURCIS: [string, string][] = [
  [touche('K'), 'Chercher une note ou une action'], [touche('N'), 'Nouvelle note'], [touche('J'), 'Note du jour'], ['/', 'Insérer un bloc, dans une note'], ['[[', 'Lier une autre note'],
  [touche('B'), 'Gras'], [touche('I'), 'Italique'], [touche('F'), 'Chercher dans la note'], ['Alt + ↑ ou ↓', 'Déplacer le bloc'], ['Ctrl + Entrée', 'Ouvrir le lien sous le curseur'], ['Ctrl + clic', 'Ouvrir un lien à côté'],
];
const Raccourcis = () => <div class="ui-card"><h2>Raccourcis clavier</h2><dl class="touches">{RACCOURCIS.map(([k, t]) => <><dt><kbd>{k}</kbd></dt><dd>{t}</dd></>)}</dl></div>;
const Version = () => <div class="ui-card"><h2>Version</h2><p class="att">Cortex {__VERSION__}</p><MiseAJour /><div><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" onClick={() => ouvrirNotes('Cortex', NOTES)}>Notes de version</button></div>{pf.genre === 'windows' && <p><button type="button" class="lien" onClick={() => pf.ouvrirLien('https://github.com/gharel/cortex/releases')}>Télécharger une autre version</button></p>}</div>;

const PARTIES: { id: string; nom: string; icone: NomIcone; etat: () => string; vue: () => ComponentChildren; clavier?: boolean }[] = [
  { id: 'notes', nom: 'Notes et synchro', icone: 'cloud-check', vue: () => <Coffre />, etat: () => ({ non: 'Synchro non activée', cours: 'Synchronisation…', ok: 'Synchronisées', 'hors-ligne': 'Hors ligne', echec: 'La synchro a échoué' })[synchro.value.etat] },
  { id: 'coffre', nom: 'Coffre', icone: 'folder', vue: () => <Organisation />, etat: () => 'Dossiers et consignes' },
  { id: 'ia', nom: 'IA', icone: 'sparkles', vue: () => <Ia />, etat: () => (manque(reglages.value.moteur) ? 'À régler' : nomModele(moteurDe(reglages.value.moteur).modele)) },
  { id: 'dictee', nom: 'Dictée', icone: 'mic', vue: () => <Dictee />, etat: () => ({ non: 'Transcription désactivée ici', appareil: 'Transcrite sur cet appareil', openai: 'Transcrite par OpenAI' })[reglages.value.transcription] },
  { id: 'rappels', nom: 'Rappels', icone: 'bell', vue: () => <Rappels />, etat: () => (reglages.value.rappels ? 'Activés' : 'Désactivés') },
  { id: 'raccourcis', nom: 'Raccourcis clavier', icone: 'keyboard', vue: () => <Raccourcis />, etat: () => '', clavier: true },
  { id: 'version', nom: 'Version', icone: 'info', vue: () => <Version />, etat: () => `Cortex ${__VERSION__}` },
];

/** Sur grand écran, sommaire et partie côte à côte ; sur téléphone, le sommaire puis la partie. */
export function Reglages() {
  const { mode } = route.value;
  const p = PARTIES.find((x) => x.id === mode);
  const vue = p ?? PARTIES[0]!;
  return (
    <div class="scene"><section class={`ecran reglages${p ? ' lit' : ''}`}>
      <div class="sommaire">
        <h1>Réglages</h1>
        <nav class="arbre" aria-label="Parties des réglages">
          {PARTIES.map((x) => (
            <button type="button" key={x.id} class={x.clavier ? 'clavier' : ''} onClick={() => aller(`reglages/${x.id}`)} {...(x === vue && { 'aria-current': 'true' as const })}><Icone nom={x.icone} /><span>{x.nom}<span class="att sous">{x.etat()}</span></span></button>
          ))}
        </nav>
      </div>
      <div class="partie pile">
        <button type="button" class="ui-btn ui-btn--ghost ui-btn--sm retour" onClick={() => aller('reglages')}><Icone nom="arrow-left" />Réglages</button>
        {vue.vue()}
      </div>
    </section></div>
  );
}
export type { IdMoteur };
