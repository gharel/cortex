import { useEffect, useState } from 'preact/hooks';
import { acces, moteurDe } from '../assistant.ts';
import { listerModeles, MOTEURS, type IdMoteur, type Moteur } from '../coeur/ia.ts';
import { estNote } from '../coeur/chemins.ts';
import { boite, dire, direErreur, dossiers, DOSSIERS_NEUFS, fichiers, lancerSynchro, notes, ouvert, relire, synchro } from '../etat.ts';
import { abonnerMaj, appliquerMaj, etatMaj, majOccupee, rechercherMaj, TEXTES_MAJ } from '../maj.ts';
import { pf } from '../plateforme/index.ts';
import { relier } from '../rappels.ts';
import { regler, reglages, type Reglages as TReglages } from '../reglages.ts';
import { heureLisible } from './commun.tsx';

/** Champ secret : la valeur enregistrée n'est jamais réaffichée. */
function Secret({ nom, titre, aide, change }: { nom: string; titre: string; aide?: string; change?: () => void }) {
  const [v, poser] = useState('');
  const [present, poserPresent] = useState(false);
  useEffect(() => void pf.secret(nom).then((s) => poserPresent(Boolean(s))), [nom]);
  const garder = (x: string) => void pf.poserSecret(nom, x.trim()).then(() => {
    poser('');
    poserPresent(Boolean(x.trim()));
    dire(x.trim() ? 'Enregistré.' : 'Effacé.');
    change?.();
  }, direErreur);
  return (
    <form class="ui-field" onSubmit={(e) => (e.preventDefault(), v.trim() && garder(v))}>
      <label class="ui-label" for={`s-${nom}`}>{titre}</label>
      <div class="rang serre"><input class="ui-input" id={`s-${nom}`} type="password" autocomplete="off" placeholder={present ? 'Enregistré' : ''} value={v} onInput={(e) => poser(e.currentTarget.value)} />
        {present && !v ? <button type="button" class="ui-btn ui-btn--outline" onClick={() => garder('')}>Effacer</button> : <button class="ui-btn" disabled={!v.trim()}>Enregistrer</button>}</div>
      {aide && <p class="ui-field__description">{aide}</p>}
    </form>
  );
}

function UnMoteur({ m }: { m: Moteur }) {
  const r = reglages.value.moteurs[m.id];
  const v = moteurDe(m.id);
  const [modeles, poserModeles] = useState<string[]>([]);
  const [etat, poserEtat] = useState<{ ok: boolean; t: string } | null>(null);
  const poser = (x: { url?: string; modele?: string }) => regler({ moteurs: { ...reglages.value.moteurs, [m.id]: { ...r, ...x } } });
  const tester = async () => {
    poserEtat({ ok: true, t: 'Connexion…' });
    try {
      const l = await listerModeles(await acces(m.id));
      poserModeles(l);
      if (!v.modele && l.length === 1) poser({ modele: l[0]! });
      poserEtat({ ok: true, t: l.length ? `Connecté : ${l.length} modèle${l.length > 1 ? 's' : ''} disponible${l.length > 1 ? 's' : ''}.` : 'Connecté, mais aucun modèle n’est chargé.' });
    } catch (e) {
      poserEtat({ ok: false, t: e instanceof Error ? e.message : String(e) });
    }
  };
  return (
    <details class="moteur">
      <summary>{m.nom}<span class="att"> {v.modele || 'aucun modèle choisi'}</span></summary>
      <div class="pile espace">
        {m.local && pf.genre === 'web' && <p class="att">Ce serveur tourne sur ton PC. Depuis un autre appareil, les demandes passent par l’application Windows.</p>}
        {m.local && <label class="ui-field"><span class="ui-label">Adresse</span><input class="ui-input" type="url" value={v.url} onChange={(e) => poser({ url: e.currentTarget.value.trim() })} /></label>}
        <Secret nom={m.id} titre={m.local ? 'Clé (si le serveur en demande une)' : 'Clé d’accès'} {...(!m.local && { aide: pf.genre === 'web' ? 'Chiffrée sur cet appareil, envoyée seulement à ce service. Utilise une clé avec un plafond de dépense.' : 'Gardée dans le coffre de Windows, envoyée seulement à ce service.' })} />
        <label class="ui-field"><span class="ui-label">Modèle</span><input class="ui-input" list={`l-${m.id}`} value={v.modele} placeholder="Teste la connexion pour voir la liste" onChange={(e) => poser({ modele: e.currentTarget.value.trim() })} /><datalist id={`l-${m.id}`}>{modeles.map((x) => <option key={x} value={x} />)}</datalist></label>
        <div class="rang"><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" onClick={() => void tester()}>Tester la connexion</button>{etat && <span role="status" class={etat.ok ? 'att' : 'retard'}>{etat.t}</span>}</div>
      </div>
    </details>
  );
}

function MiseAJour() {
  const [etat, poser] = useState(etatMaj);
  useEffect(() => abonnerMaj(() => poser(etatMaj())), []);
  return <div class="rang"><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" aria-disabled={majOccupee(etat)} onClick={() => void (etat === 'prete' ? appliquerMaj() : rechercherMaj())}>{etat === 'prete' ? 'Mettre à jour' : 'Rechercher une mise à jour'}</button><span class="att" role="status">{TEXTES_MAJ[etat]}</span></div>;
}

function Coffre() {
  const r = reglages.value;
  const s = synchro.value;
  const etat = s.etat === 'ok' ? `Synchronisé à ${heureLisible(s.quand!)}.` : s.etat === 'echec' ? s.message : s.etat === 'cours' ? 'Synchronisation…' : s.etat === 'hors-ligne' ? 'Hors ligne.' : '';
  const medias = [...fichiers.value.keys()].filter((c) => !estNote(c) && !c.startsWith('.')).length;
  return (
    <div class="ui-card"><h2>Coffre</h2>
      {pf.genre === 'windows' ? (
        <>
          <div class="ligne"><div>Dossier sur ce PC<p class="att">{ouvert.value}</p></div><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" onClick={() => void pf.choisirDossier?.().then(async (d) => { if (d) { ouvert.value = d; await relire(); void lancerSynchro(); } }).catch(direErreur)}>Changer</button></div>
          <p class="att">{s.etat === 'non' ? 'Pour synchroniser, ce dossier doit être un dépôt git relié à un dépôt GitHub privé. Cortex utilise alors l’accès git déjà réglé sur ce PC.' : etat}</p>
        </>
      ) : (
        <>
          <p class="att">{notes.value.size} notes et {medias} fichiers joints sur cet appareil, lisibles hors ligne.</p>
          <label class="ui-field"><span class="ui-label">Dépôt GitHub privé</span><input class="ui-input" placeholder="compte/depot" autocapitalize="none" autocorrect="off" spellcheck={false} value={r.depot} onChange={(e) => regler({ depot: e.currentTarget.value.trim().replace(/^https:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, '') })} /></label>
          <label class="ui-field"><span class="ui-label">Branche</span><input class="ui-input" autocapitalize="none" spellcheck={false} value={r.branche} onChange={(e) => regler({ branche: e.currentTarget.value.trim() || 'main' })} /></label>
          <Secret nom="github" titre="Jeton GitHub" aide="Jeton « fine-grained » limité à ce seul dépôt, avec le droit Contents : Read and write." change={() => void lancerSynchro()} />
          <p><button type="button" class="lien" onClick={() => pf.ouvrirLien('https://github.com/settings/personal-access-tokens/new')}>Créer un jeton sur GitHub</button></p>
          {etat && <p class={s.etat === 'echec' ? 'retard' : 'att'} role="status">{etat}</p>}
        </>
      )}
      {s.etat !== 'non' && <div><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" disabled={s.etat === 'cours'} onClick={() => void lancerSynchro()}>Synchroniser</button></div>}
      <label class="ui-field"><span class="ui-label">Boîte de réception</span><select class="ui-select" value={r.boite} onChange={(e) => regler({ boite: e.currentTarget.value })}><option value="">Automatique ({r.boite ? 'dossier « Inbox »' : boite.value})</option>{(dossiers.value.length ? dossiers.value : DOSSIERS_NEUFS).map((d) => <option key={d}>{d}</option>)}</select></label>
      <label class="ui-field"><span class="ui-label">Nom de cet appareil</span><input class="ui-input" value={r.appareil} onChange={(e) => regler({ appareil: e.currentTarget.value.trim() || 'Appareil' })} /></label>
    </div>
  );
}

function Rappels() {
  const r = reglages.value;
  const activer = async (oui: boolean) => {
    if (oui && !(await pf.permissionNotifier())) {
      regler({ rappels: false });
      throw new Error('Les notifications sont refusées : autorise-les dans les réglages du système. Sur iPhone, ajoute d’abord Cortex à l’écran d’accueil.');
    }
    regler({ rappels: oui });
  };
  return (
    <div class="ui-card"><h2>Rappels</h2>
      <div class="ligne"><div><label for="r-actifs">Notifications sur cet appareil</label><p class="att">{pf.genre === 'windows' ? 'Tant que Cortex tourne, fenêtre fermée comprise.' : 'Cortex ouvert. Application fermée, il faut un relais.'}</p></div><input class="ui-switch" id="r-actifs" type="checkbox" role="switch" checked={r.rappels} onChange={(e) => void activer(e.currentTarget.checked).catch(direErreur)} /></div>
      <label class="ui-field"><span class="ui-label">Heure des échéances sans heure</span><input class="ui-input" type="time" value={r.heureRappel} onChange={(e) => e.currentTarget.value && regler({ heureRappel: e.currentTarget.value })} /></label>
      <details><summary>{pf.genre === 'web' ? 'Être prévenu application fermée' : 'Prévenir aussi le téléphone'}</summary>
          <div class="pile espace">
            <p class="att">Un petit relais gratuit sur ton compte Cloudflare réveille le téléphone à l’heure dite. Il ne reçoit que des heures, jamais le texte des tâches.</p>
            <label class="ui-field"><span class="ui-label">Adresse du relais</span><input class="ui-input" type="url" placeholder="https://" value={r.relais} onChange={(e) => regler({ relais: e.currentTarget.value.trim() })} /></label>
            <Secret nom="relais" titre="Mot de passe du relais" />
            <div class="rang"><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" disabled={!r.relais} onClick={() => void (pf.genre === 'web' ? activer(true) : Promise.resolve()).then(relier).then(() => dire('Cet appareil est relié au relais.'), direErreur)}>Relier cet appareil</button><button type="button" class="lien" onClick={() => pf.ouvrirLien('https://github.com/gharel/cortex/blob/main/docs/RELAIS.md')}>Installer le relais</button></div>
          </div>
      </details>
    </div>
  );
}

export function Reglages() {
  const r = reglages.value;
  return (
    <section class="ecran etroit">
      <h1>Réglages</h1>
      <Coffre />
      <div class="ui-card"><h2>Moteurs d’IA</h2><p class="att">Seules les notes utiles à ta demande sont envoyées au moteur choisi.</p>{MOTEURS.map((m) => <UnMoteur key={m.id} m={m} />)}</div>
      <div class="ui-card"><h2>Transcription</h2>
        <label class="ui-field"><span class="ui-label">Transcrire les notes vocales</span><select class="ui-select" value={r.transcription} onChange={(e) => regler({ transcription: e.currentTarget.value as TReglages['transcription'] })}><option value="non">Pas sur cet appareil</option><option value="appareil">Sur cet appareil, avec Whisper</option><option value="openai">Avec OpenAI</option></select>
          <span class="ui-field__description">{r.transcription === 'appareil' ? 'Le modèle est téléchargé une fois, au premier usage. Le son ne quitte pas l’appareil. À réserver au PC : c’est lourd pour un téléphone.' : r.transcription === 'openai' ? 'Le son est envoyé à OpenAI avec la clé enregistrée plus haut.' : 'Un autre appareil où elle est activée s’en charge.'}</span></label>
        <div class="ligne"><div><label for="r-son">Garder le son après transcription</label></div><input class="ui-switch" id="r-son" type="checkbox" role="switch" checked={r.garderSon} onChange={(e) => regler({ garderSon: e.currentTarget.checked })} /></div>
      </div>
      <Rappels />
      <div class="ui-card"><h2>Version</h2><p class="att">Cortex {__VERSION__}</p>{pf.genre === 'web' ? <MiseAJour /> : <p><button type="button" class="lien" onClick={() => pf.ouvrirLien('https://github.com/gharel/cortex/releases')}>Voir les versions</button></p>}</div>
    </section>
  );
}
export type { IdMoteur };
