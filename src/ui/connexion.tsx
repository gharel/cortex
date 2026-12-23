// « Se connecter avec GitHub » : un code à coller, un dépôt à choisir, et les notes arrivent.
import { signal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { ConnexionFinie, ConnexionMuette, demander, interroger, PAGE_CODE, type Demande } from '../coeur/connexion.ts';
import { depotsOuverts, preparerDepot, type Ouverts } from '../coeur/github.ts';
import { jourLocal } from '../coeur/taches.ts';
import { arrivee, connexionPossible, envoiDe, garderConnexion, garderDemande, jetonDe, lireConnexion, lireDemande, pageAcces } from '../connexion.ts';
import { dire, direErreur, lancerSynchro, notes, ouvert, relire, synchro } from '../etat.ts';
import { exemple, modifiees, retirerExemple } from '../exemple.ts';
import { pf } from '../plateforme/index.ts';
import { regler, reglages } from '../reglages.ts';
import { pageDepot } from './activer-synchro.tsx';
import { aller, Icone, leJour, type NomIcone } from './commun.tsx';

type Etape = 'depart' | 'code' | 'attente' | 'acces' | 'depot' | 'arrivee' | 'perime' | 'refus' | 'panne';
const windows = pf.genre === 'windows';
// Hors du composant : quitter l'écran un instant ne perd ni le code, ni l'étape.
const etape = signal<Etape>('depart');
const demande = signal<Demande | null>(null);
const ouverts = signal<Ouverts | null>(null);

/** Copie dans le geste même : juste après, GitHub passe devant et le navigateur refuserait. */
function copier(t: string): void {
  const z = document.createElement('textarea');
  z.value = t;
  z.style.cssText = 'position:fixed;top:0;opacity:0';
  document.body.append(z);
  z.select();
  const fait = document.execCommand('copy');
  z.remove();
  if (!fait) void navigator.clipboard?.writeText(t).catch(() => {});
}
const echouer = (e: unknown) => {
  if (e instanceof ConnexionMuette || e instanceof TypeError) etape.value = 'panne';
  else if (e instanceof ConnexionFinie) etape.value = 'depart';
  else direErreur(e);
};
async function commencer(): Promise<void> {
  try {
    const d = await demander(await envoiDe(pf));
    await garderDemande(pf, d);
    demande.value = d;
    etape.value = 'code';
  } catch (e) {
    echouer(e);
  }
}
/** Dépôts ouverts à Cortex : l'étape suivante en dépend. */
async function chercherDepots(): Promise<void> {
  const o = await depotsOuverts(await jetonDe(pf), pf.fetch);
  ouverts.value = o;
  if (etape.value !== 'acces' && etape.value !== 'attente' && etape.value !== 'depart') return;
  etape.value = o.depots.length ? 'depot' : 'acces';
}
async function annuler(): Promise<void> {
  // Sans dépôt relié, la connexion ne servirait à rien : elle ne reste pas sur l'appareil.
  if (!reglages.value.depot) await garderConnexion(pf, null);
  await garderDemande(pf, null);
  [demande.value, ouverts.value, etape.value] = [null, null, 'depart'];
}

const Attente = ({ children }: { children: ComponentChildren }) => <p class="attente" role="status"><span class="tourne" aria-hidden="true" />{children}</p>;
const Etapes = ({ n }: { n: number }) => <p class="pas att">{[1, 2, 3].map((x) => <span key={x} class={x <= n ? 'fait' : ''} aria-hidden="true" />)}Étape {n} sur 3</p>;
const Tete = ({ titre, children }: { titre: string; children?: ComponentChildren }) => <div><h1>{titre}</h1>{children && <p class="att">{children}</p>}</div>;
const Depart = ({ icone, teinte, titre, faire, children }: { icone: NomIcone; teinte: string; titre: string; faire: () => void; children: ComponentChildren }) => (
  <button type="button" data-t={teinte} onClick={faire}><span class="jeton"><Icone nom={icone} /></span><span><strong>{titre}</strong><span class="att">{children}</span></span><Icone nom="chevron-right" /></button>
);

function Code() {
  const d = demande.value!;
  const [reste, poser] = useState(() => d.fin - Date.now());
  useEffect(() => {
    const t = setInterval(() => poser(d.fin - Date.now()), 10_000);
    return () => clearInterval(t);
  }, [d]);
  const ouvrir = () => {
    copier(d.code);
    pf.ouvrirLien(PAGE_CODE);
    etape.value = 'attente';
  };
  const minutes = Math.max(1, Math.round(reste / 60_000));
  const parti = etape.value === 'attente';
  return (
    <>
      <Etapes n={1} />
      <Tete titre="Donne ton accord sur GitHub">{parti ? `Le code est copié. Il reste valable ${minutes} minute${minutes > 1 ? 's' : ''}.` : 'Copie ce code, puis colle-le sur la page qui s’ouvre.'}</Tete>
      <div class="ui-card pile espace">
        <p class={`code${parti ? ' petit' : ''}`}><span>{d.code}</span>{parti && <button type="button" class="ui-btn ui-btn--ghost ui-btn--icon" aria-label="Copier le code" onClick={() => (copier(d.code), dire('Code copié.'))}><Icone nom="copy" /></button>}</p>
        {parti ? (
          <>
            <ol class="numeros"><li>Colle le code, puis touche « Continue ».</li><li>Touche « Authorize ».</li><li>Reviens ici : la suite s’affiche toute seule.</li></ol>
            <Attente>En attente de ton accord…</Attente>
            <div><button type="button" class="ui-btn ui-btn--outline" onClick={ouvrir}><Icone nom="external-link" />Rouvrir GitHub</button></div>
          </>
        ) : (
          <>
            <button type="button" class="ui-btn large" onClick={ouvrir}><Icone nom="external-link" />Copier et ouvrir GitHub</button>
            <p class="att centre-t">Ce code ne sert qu’à toi : ne l’envoie à personne.</p>
          </>
        )}
      </div>
    </>
  );
}

function Acces() {
  const [creer, poser] = useState(false);
  return (
    <>
      <Etapes n={2} />
      <Tete titre="Quel dépôt Cortex peut-il ouvrir ?">Une seule fois : tes autres appareils passeront cette étape.</Tete>
      <div class="departs">
        <Depart icone="folder" teinte="projet" titre={creer ? 'Autoriser ce nouveau dépôt' : 'J’ai déjà un dépôt de notes'} faire={() => pf.ouvrirLien(pageAcces())}>Sur GitHub, choisis « Only select repositories », ton dépôt, puis « Install » ou « Save ».</Depart>
        <Depart icone="folder-plus" teinte="client" titre="Créer un dépôt privé" faire={() => (poser(true), pf.ouvrirLien(pageDepot()))}>La page s’ouvre déjà remplie. Reviens ensuite ici pour l’autoriser.</Depart>
      </div>
      {ouverts.value?.publics && <p class="retard" role="alert">Le dépôt choisi est public : tout le monde pourrait lire tes notes. Choisis un dépôt privé.</p>}
      <Attente>La suite s’affiche dès que ton dépôt est choisi.</Attente>
    </>
  );
}

const Choix = ({ nom, oui, faire, titre, children }: { nom: string; oui: boolean; faire: () => void; titre: string; children: ComponentChildren }) => (
  <label><input type="radio" name={nom} checked={oui} onChange={faire} /><span>{titre}<span class="att">{children}</span></span></label>
);
const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`;
function Confirmer() {
  const o = ouverts.value!;
  const [depot, poserDepot] = useState(() => o.depots.find((x) => x.nom === reglages.value.depot)?.nom ?? o.depots[0]!.nom);
  const [retirer, poserRetirer] = useState(true);
  const [dossier, poserDossier] = useState('');
  const [parent, poserParent] = useState<string>();
  /** Dossier déjà ouvert : `ici` s'il peut être relié, `deja` s'il l'est à ce dépôt. */
  const [place, poserPlace] = useState<'neuf' | 'ici' | 'deja' | null>(windows ? null : 'ici');
  const [reliable, poserReliable] = useState(false);
  const [git, poserGit] = useState(true);
  const [occupe, poserOccupe] = useState(false);
  const duModele = Object.keys(exemple.value ?? {}).filter((c) => notes.value.has(c));
  const miennes = notes.value.size - duModele.length;
  useEffect(() => {
    if (!pf.depot) return;
    let fini = false;
    void (async () => {
      const [g, r, d] = await Promise.all([pf.depot!.git(), pf.depot!.relie(), pf.depot!.proposer(depot.split('/')[1]!, parent)]);
      if (fini) return;
      const libre = Boolean(ouvert.value && !r && miennes > 0);
      poserGit(g);
      poserDossier(d);
      poserReliable(libre);
      poserPlace(r?.connexion && r.depot === depot ? 'deja' : libre && !parent ? 'ici' : 'neuf');
    })().catch(direErreur);
    return () => void (fini = true);
  }, [depot, parent, miennes > 0]);
  const recevoir = async () => {
    poserOccupe(true);
    const avant = { depot: reglages.value.depot, branche: reglages.value.branche };
    try {
      const branche = await preparerDepot(depot, await jetonDe(pf), pf.fetch);
      if (place === 'ici' && exemple.value && retirer) await retirerExemple(modifiees());
      regler({ depot, branche });
      etape.value = 'arrivee';
      if (windows && place !== 'deja') {
        const d = place === 'ici' ? ouvert.value! : dossier;
        const b = await pf.depot!.relier(d, depot, branche, reglages.value.appareil);
        ouvert.value = d;
        await relire();
        if (b.conflits.length) dire('Des notes du même nom étaient différentes : les deux versions sont gardées.');
      }
      await lancerSynchro();
      const s = synchro.value;
      if (s.etat !== 'ok') throw new Error(s.message ?? 'Pas de connexion : réessaie une fois en ligne.');
      if (!windows) await pf.poserSecret('github', ''); // la connexion remplace la clé
      etape.value = 'depart';
      ouverts.value = null;
      aller('jour');
      dire(`Synchro activée : ${pluriel(notes.value.size, 'note')}, sur cet appareil et dans ton dépôt privé.`);
    } catch (e) {
      regler(avant);
      etape.value = 'depot';
      if (e instanceof ConnexionFinie) echouer(e);
      else direErreur(e);
    } finally {
      poserOccupe(false);
    }
  };
  const montreExemple = place === 'ici' && Boolean(exemple.value) && duModele.length > 0;
  const nomDossier = (d: string) => d.split(/[\\/]/).slice(-2).join('\\');
  return (
    <>
      <Etapes n={3} />
      <Tete titre="Tout est prêt">Compte GitHub : {o.compte}.</Tete>
      <div class="ui-card pile espace">
        {o.depots.length > 1 ? (
          <label class="ui-field"><span class="ui-label">Dépôt de tes notes</span><select class="ui-select" value={depot} onChange={(e) => poserDepot(e.currentTarget.value)}>{o.depots.map((d) => <option key={d.nom} value={d.nom}>{d.nom.split('/')[1]}{d.modifie && `, modifié ${leJour(jourLocal(new Date(d.modifie)))}`}</option>)}</select><span class="ui-field__description">Seuls les dépôts privés que Cortex peut ouvrir sont proposés.</span></label>
        ) : <div class="ligne"><div>Dépôt de tes notes<p class="att">{depot}{o.depots[0]!.modifie && `, modifié ${leJour(jourLocal(new Date(o.depots[0]!.modifie)))}`}</p></div></div>}
        {reliable && place !== 'deja' && (
          <fieldset class="choix"><legend>Tu as déjà {pluriel(miennes, 'note')} sur ce PC</legend>
            <Choix nom="place" oui={place === 'ici'} faire={() => poserPlace('ici')} titre="Les ajouter à ce dépôt">Le dossier {nomDossier(ouvert.value ?? '')} sera synchronisé. Deux notes du même nom seront gardées toutes les deux.</Choix>
            <Choix nom="place" oui={place === 'neuf'} faire={() => poserPlace('neuf')} titre="Les laisser de côté">Les notes du dépôt vont dans un autre dossier. Celui-ci ne change pas.</Choix></fieldset>
        )}
        {place === 'neuf' && <div class="ligne"><div>Dossier sur ce PC<p class="att chemin-l">{nomDossier(dossier)}, sera créé</p></div><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" onClick={() => void pf.depot!.choisirParent().then((d) => d && poserParent(d), direErreur)}>Changer</button></div>}
        {montreExemple && (
          <fieldset class="choix"><legend>Cet appareil contient déjà {duModele.length > 1 ? 'des notes' : 'une note'} d’exemple</legend>
            <Choix nom="exemple" oui={retirer} faire={() => poserRetirer(true)} titre="Les retirer">Elles vont dans la corbeille{modifiees().length ? ', sauf celles que tu as modifiées' : ''}. Tes vraies notes prennent leur place.</Choix>
            <Choix nom="exemple" oui={!retirer} faire={() => poserRetirer(false)} titre="Les garder">Elles seront ajoutées à ton dépôt.</Choix></fieldset>
        )}
        {!windows && miennes > 0 && reglages.value.depot !== depot && <p class="att">{miennes > 1 ? `Les ${miennes} notes de cet appareil seront ajoutées` : 'La note de cet appareil sera ajoutée'} à ce dépôt.</p>}
        {git ? <button type="button" class="ui-btn large" disabled={occupe || !place} onClick={() => void recevoir()}><Icone nom="cloud-check" />Récupérer mes notes</button> : (
          <div class="souci" role="alert"><Icone nom="info" /><div><strong>Il manque Git sur ce PC</strong><p>Cortex s’en sert pour synchroniser. Installe Git pour Windows, avec les choix proposés, puis reviens ici.</p><div class="rang"><button type="button" class="ui-btn" onClick={() => pf.ouvrirLien('https://git-scm.com/download/win')}><Icone nom="external-link" />Télécharger Git</button><button type="button" class="ui-btn ui-btn--outline" onClick={() => void pf.depot!.git().then((g) => (poserGit(g), !g && dire('Git n’est pas encore là. S’il vient d’être installé, redémarre Cortex.')))}>Vérifier</button></div></div></div>
        )}
      </div>
    </>
  );
}
function Arrivee() {
  const a = arrivee.value;
  return (
    <>
      <Tete titre="Tes notes arrivent">Garde Cortex ouvert jusqu’à la fin. {windows ? 'S’il se ferme, recommence : rien ne sera perdu.' : 'S’il se ferme, rouvre-le : la synchro reprend toute seule.'}</Tete>
      <div class="ui-card">{a && a.total > 0 ? <div class="avance"><progress max={a.total} value={a.fait} aria-label="Fichiers reçus" /><span>{a.fait} sur {a.total}</span></div> : <Attente>Lecture du dépôt…</Attente>}</div>
    </>
  );
}

/** `mode` : « source » demande d'abord où sont les notes, « code » reprend une connexion terminée, « reprendre » vient de l'accueil. */
export function Connexion({ mode, retour }: { mode?: string | undefined; retour: () => void }) {
  const e = etape.value;
  const [occupe, poserOccupe] = useState(false);
  const partir = () => (poserOccupe(true), void commencer().finally(() => poserOccupe(false)));
  // Reprise : code encore valable, ou accord donné sans dépôt choisi.
  useEffect(() => {
    if (etape.value !== 'depart') return;
    void (async () => {
      const d = await lireDemande(pf);
      if (d) {
        demande.value = d;
        etape.value = 'attente';
        return;
      }
      const c = await lireConnexion(pf);
      if (c && !c.finie && (!reglages.value.depot || mode === 'depot')) await chercherDepots();
    })().catch(echouer);
  }, []);
  // On interroge GitHub à la cadence qu'il demande, et au retour dans Cortex.
  useEffect(() => {
    if (e !== 'attente' && e !== 'acces' && e !== 'code') return;
    let fini = false;
    let minuteur: ReturnType<typeof setTimeout>;
    let dernier = performance.now();
    let pause = e === 'acces' ? 5000 : (demande.value?.pause ?? 5000);
    let enCours = false;
    const passer = async () => {
      if (fini || enCours) return;
      enCours = true;
      clearTimeout(minuteur);
      dernier = performance.now();
      try {
        if (e === 'acces') await chercherDepots();
        else {
          const r = await interroger(await envoiDe(pf), demande.value!);
          if (typeof r === 'string') {
            await garderDemande(pf, null);
            etape.value = r;
          } else if ('pause' in r) demande.value = { ...demande.value!, pause: (pause = r.pause) };
          else {
            const avant = await lireConnexion(pf);
            await garderConnexion(pf, { ...r, compte: avant?.compte ?? '', numero: avant?.numero ?? 0 });
            await garderDemande(pf, null);
            const o = await depotsOuverts(r.jeton, pf.fetch);
            await garderConnexion(pf, { ...r, compte: o.compte, numero: o.numero });
            ouverts.value = o;
            // Simple reconnexion : le dépôt est déjà réglé.
            if (reglages.value.depot && o.depots.some((x) => x.nom === reglages.value.depot) && (await pf.synchroReglee())) {
              etape.value = 'depart';
              void lancerSynchro();
              aller('reglages/notes');
              dire('Connexion rétablie.');
            } else etape.value = o.depots.length ? 'depot' : 'acces';
          }
        }
      } catch (x) {
        // Hors ligne un instant, ou relais muet : l'attente continue tant que le code est valable.
        if (!(x instanceof ConnexionMuette) && !(x instanceof TypeError)) echouer(x);
      }
      enCours = false;
      if (!fini) minuteur = setTimeout(() => void passer(), pause);
    };
    const revenu = () => document.visibilityState === 'visible' && performance.now() - dernier >= pause && void passer();
    minuteur = setTimeout(() => void passer(), pause);
    document.addEventListener('visibilitychange', revenu);
    return () => {
      fini = true;
      clearTimeout(minuteur);
      document.removeEventListener('visibilitychange', revenu);
    };
  }, [e]);
  const [source, poserSource] = useState(mode === 'source');
  const sortir = async () => {
    const milieu = e !== 'depart';
    await annuler();
    if (!milieu) retour();
  };
  return (
    <div class="scene"><section class="ecran etroit">
      {e !== 'arrivee' && <div><button type="button" class="ui-btn ui-btn--ghost ui-btn--sm retour" onClick={() => (e === 'depart' && !source && mode === 'source' ? poserSource(true) : void sortir().catch(direErreur))}><Icone nom="arrow-left" />{e === 'depart' ? 'Retour' : 'Annuler'}</button></div>}
      {e === 'depart' && source && (
        <>
          <Tete titre="Reprendre mes notes">Où sont-elles aujourd’hui ?</Tete>
          <div class="departs">
            <Depart icone="folder" teinte="cr" titre="Dans un dossier de ce PC" faire={() => void pf.choisirDossier?.().then(async (d) => { if (!d) return; ouvert.value = d; await relire(); void lancerSynchro(); aller('jour'); }).catch(direErreur)}>Obsidian compris. Rien n’est converti ni déplacé.</Depart>
            <Depart icone="cloud-check" teinte="projet" titre="Sur GitHub" faire={() => poserSource(false)}>Cortex les télécharge dans un dossier de ce PC, puis les garde à jour.</Depart>
          </div>
        </>
      )}
      {e === 'depart' && !source && (
        <>
          <Tete titre="Retrouve tes notes partout">Elles se rejoignent dans un dépôt GitHub privé : un dossier en ligne que toi seul peux voir.</Tete>
          <div class="ui-card pile espace">
            <ul class="sur">
              <li><Icone nom="key-round" /><span>Aucune clé à créer ni à copier.</span></li>
              <li><Icone nom="folder" /><span>Cortex ouvre seulement le dépôt que tu choisis.</span></li>
              <li><Icone nom="user" /><span>Ton mot de passe reste chez GitHub.</span></li>
            </ul>
            <div class="pile serree"><button type="button" class="ui-btn large" disabled={occupe} onClick={partir}><Icone nom="cloud-check" />{occupe ? 'Connexion…' : 'Se connecter avec GitHub'}</button><p class="att centre-t">Pas encore de compte ? Tu pourras le créer sur la même page, gratuitement.</p></div>
          </div>
          {!windows && <details><summary>Utiliser une clé d’accès à la place</summary><div class="pile"><p class="att">Pour te passer du relais de connexion de Cortex. Compte trois minutes par appareil, et une clé à refaire chaque année.</p><div><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" onClick={() => aller(mode === 'reprendre' ? 'synchro/cle-reprendre' : 'synchro/cle')}>Suivre le guide</button></div></div></details>}
        </>
      )}
      {(e === 'code' || e === 'attente') && demande.value && <Code />}
      {e === 'acces' && <Acces />}
      {e === 'depot' && ouverts.value && <Confirmer />}
      {e === 'arrivee' && <Arrivee />}
      {(e === 'perime' || e === 'refus') && (
        <>
          <Tete titre={e === 'refus' ? 'Tu as refusé l’accès' : 'Le code n’est plus valable'}>{e === 'refus' ? 'Rien n’a été modifié. Tu peux recommencer quand tu veux.' : 'Il dure quinze minutes. Demandes-en un autre : rien n’a été modifié.'}</Tete>
          <div><button type="button" class="ui-btn" disabled={occupe} onClick={partir}><Icone nom="refresh-cw" />Obtenir un nouveau code</button></div>
        </>
      )}
      {e === 'panne' && (
        <>
          <Tete titre="Connexion impossible pour le moment">{windows ? 'GitHub' : 'Le relais de connexion'} ne répond pas. Tes notes ne sont pas touchées.</Tete>
          <div class="rang"><button type="button" class="ui-btn" disabled={occupe} onClick={partir}><Icone nom="refresh-cw" />Réessayer</button>{!windows && <button type="button" class="ui-btn ui-btn--outline" onClick={() => ((etape.value = 'depart'), aller('synchro/cle'))}>Utiliser une clé d’accès</button>}</div>
        </>
      )}
    </section></div>
  );
}

/** Dans les réglages : compte relié, dépôt, et de quoi se reconnecter ou se déconnecter. */
export function CompteGitHub({ nom, finie, children }: { nom: string; finie: boolean; children?: ComponentChildren }) {
  const [demande_, poser] = useState(false);
  const s = synchro.value;
  const deconnecter = async () => {
    await garderConnexion(pf, null);
    regler({ depot: '' });
    synchro.value = { etat: 'non' };
    dire('Déconnecté de GitHub. Tes notes restent sur cet appareil.');
  };
  if (demande_)
    return (
      <div class="pile" role="group" aria-label="Se déconnecter de GitHub"><div><strong>Se déconnecter de GitHub ?</strong><p class="att">Tes notes restent sur cet appareil et dans ton dépôt. Elles ne se synchronisent plus d’ici.</p></div>
        <div class="rang"><button type="button" class="ui-btn" onClick={() => void deconnecter().catch(direErreur)}>Se déconnecter</button><button type="button" class="ui-btn ui-btn--outline" onClick={() => poser(false)}>Annuler</button></div></div>
    );
  if (finie || s.reconnecter)
    return (
      <>
        <div class="souci" role="alert"><Icone nom="cloud-alert" /><div><strong>GitHub demande de te reconnecter</strong><p>C’est normal après six mois sans ouvrir Cortex, ou si tu as retiré son accès. Rien n’est perdu : ce que tu as modifié ici partira dès la reconnexion.</p></div></div>
        <div class="rang"><button type="button" class="ui-btn" onClick={() => aller('synchro')}><Icone nom="cloud-check" />Se reconnecter</button><button type="button" class="ui-btn ui-btn--outline" onClick={() => poser(true)}>Se déconnecter</button></div>
      </>
    );
  return (
    <>
      <div class="compte"><span class="jeton" data-t="projet"><Icone nom="cloud-check" /></span><div><strong>{reglages.value.depot || nom}</strong><p class={s.etat === 'echec' ? 'retard' : 'att'} role="status">{children}</p></div>
        <button type="button" class="ui-btn ui-btn--outline ui-btn--sm" disabled={s.etat === 'cours'} onClick={() => void lancerSynchro()}>Synchroniser</button></div>
      <div class="rang">{connexionPossible.value && <button type="button" class="ui-btn ui-btn--outline ui-btn--sm" onClick={() => aller('synchro/depot')}>Changer de dépôt</button>}<button type="button" class="ui-btn ui-btn--outline ui-btn--sm" onClick={() => poser(true)}>Se déconnecter</button>{connexionPossible.value && <button type="button" class="ui-btn ui-btn--ghost ui-btn--sm" onClick={() => pf.ouvrirLien(pageAcces())}><Icone nom="external-link" />Gérer l’accès</button>}</div>
    </>
  );
}
