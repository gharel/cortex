// Synchro guidée (web) : un dépôt privé, une clé, et Cortex retrouve le reste.
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { depotsPrives, preparerDepot } from '../coeur/github.ts';
import { garderConnexion } from '../connexion.ts';
import { compteNotes, dire, lancerSynchro, notes, synchro } from '../etat.ts';
import { pf } from '../plateforme/index.ts';
import { regler, reglages } from '../reglages.ts';
import { aller, Icone } from './commun.tsx';

const NOM = 'mes-notes';
const ETAPE = 'cortex:synchro-etape';
export const pageDepot = () => `https://github.com/new?${new URLSearchParams({ name: NOM, description: 'Mes notes, synchronisées par Cortex', visibility: 'private' })}`;
const pageCle = () => `https://github.com/settings/personal-access-tokens/new?${new URLSearchParams({ name: `Cortex sur ${reglages.value.appareil}`.slice(0, 40), description: 'Synchro des notes', expires_in: '365', contents: 'write' })}`;

export function ActiverSynchro({ reprise }: { reprise: boolean }) {
  // GitHub s'ouvre à côté : au retour, même rechargée, la page reprend où elle en était.
  const [etape, poserEtape] = useState(() => Math.max(reprise ? 2 : 1, Number(localStorage.getItem(ETAPE)) || 1));
  const [cle, poserCle] = useState('');
  const [depots, poserDepots] = useState<string[]>([]);
  const [depot, poserDepot] = useState('');
  const [etat, poserEtat] = useState<{ t: string; erreur?: boolean } | null>(null);
  const occupe = Boolean(etat && !etat.erreur);
  const passerA = (n: number) => (localStorage.setItem(ETAPE, String(n)), poserEtape(n), poserEtat(null));
  const verifier = async () => {
    const jeton = cle.trim();
    if (!jeton) return poserEtat({ t: 'Colle la clé copiée sur GitHub.', erreur: true });
    const avant = { depot: reglages.value.depot, branche: reglages.value.branche };
    const cleAvant = await pf.secret('github');
    poserEtat({ t: 'Vérification de la clé…' });
    try {
      let nom = depot;
      if (!nom) {
        const l = await depotsPrives(jeton);
        if (!l.length) throw new Error('Cette clé n’ouvre aucun dépôt privé. Refais-la en choisissant « Only select repositories », puis ton dépôt.');
        if (l.length > 1) {
          poserDepots(l);
          poserDepot(l.find((x) => x.endsWith(`/${NOM}`)) ?? l[0]!);
          return poserEtat({ t: 'Cette clé ouvre plusieurs dépôts : choisis celui de tes notes.', erreur: true });
        }
        nom = l[0]!;
      }
      const branche = await preparerDepot(nom, jeton);
      await garderConnexion(pf, null); // la clé remplace la connexion
      await pf.poserSecret('github', jeton);
      regler({ depot: nom, branche });
      poserEtat({ t: 'Première synchro…' });
      await lancerSynchro();
      const s = synchro.value;
      if (s.etat !== 'ok') {
        // Une clé qui ne peut pas écrire laisserait la synchro en échec : rien n'est gardé.
        await pf.poserSecret('github', cleAvant);
        regler(avant);
        void lancerSynchro();
        throw new Error(s.message ?? 'Pas de connexion : réessaie une fois en ligne.');
      }
      localStorage.removeItem(ETAPE);
      aller('jour');
      dire(notes.value.size > 1 ? `Synchro activée : ${compteNotes()}, sur cet appareil et dans ton dépôt privé.` : 'Synchro activée.');
    } catch (e) {
      poserEtat({ t: e instanceof TypeError ? 'Pas de réponse de GitHub : vérifie ta connexion.' : e instanceof Error ? e.message : String(e), erreur: true });
    }
  };
  const Etape = ({ n, titre, children }: { n: number; titre: string; children: ComponentChildren }) => (
    <li class={`ui-card${n === etape ? ' ici' : ''}`} {...(n === etape && { 'aria-current': 'step' as const })}>
      <div class="rang"><span class={`rond${n < etape ? ' ok' : ''}`}>{n < etape ? <Icone nom="check" /> : n}</span><h2>{titre}</h2>{n < etape && <button type="button" class="ui-btn ui-btn--ghost ui-btn--sm" onClick={() => passerA(n)}>Revoir</button>}</div>
      {n === etape && children}
    </li>
  );
  const boutons = (page: string, n: number) => <div class="rang"><button type="button" class="ui-btn" onClick={() => pf.ouvrirLien(page)}><Icone nom="external-link" />Ouvrir GitHub</button><button type="button" class="ui-btn ui-btn--outline" onClick={() => passerA(n)}>C’est fait</button></div>;
  return (
    <div class="scene"><section class="ecran etroit">
      <div><button type="button" class="ui-btn ui-btn--ghost ui-btn--sm retour" onClick={() => aller(reprise ? 'jour' : 'reglages/notes')}><Icone nom="arrow-left" />{reprise ? 'Retour' : 'Réglages'}</button></div>
      <div><h1>{reprise ? 'Reprendre mes notes' : 'Activer la synchro'}</h1><p class="att">{reprise ? 'Il suffit d’une clé qui ouvre ton dépôt GitHub. Tes notes arrivent ensuite sur cet appareil.' : 'Trois étapes, environ trois minutes. Tes notes se retrouvent ensuite sur tous tes appareils, avec toutes leurs versions.'}</p></div>
      <ol class="guide">
        {Etape({ n: 1, titre: reprise ? 'Ton dépôt existe déjà' : 'Crée un dépôt privé', children: <><p>C’est un dossier en ligne que toi seul peux voir. Il faut un compte GitHub, gratuit. La page s’ouvre déjà remplie : descends et touche « Create repository ».</p>{boutons(pageDepot(), 2)}</> })}
        {Etape({ n: 2, titre: 'Crée une clé d’accès', children: <><p>Elle ouvre ce dépôt, et rien d’autre. Le nom et le droit d’écriture sont déjà remplis. Il te reste à :</p><ol class="numeros"><li>choisir « Only select repositories », puis ton dépôt ;</li><li>toucher « Generate token » et copier la clé.</li></ol>{boutons(pageCle(), 3)}</> })}
        {Etape({ n: 3, titre: 'Colle la clé', children: (
          <form class="pile espace" onSubmit={(e) => (e.preventDefault(), void (!occupe && verifier()))}>
            <label class="ui-field"><span class="ui-label">Clé d’accès GitHub</span><input class="ui-input" type="password" autocomplete="off" placeholder="github_pat_…" value={cle} onInput={(e) => (poserCle(e.currentTarget.value), poserDepots([]), poserDepot(''))} /></label>
            {depots.length > 1 && <label class="ui-field"><span class="ui-label">Dépôt de tes notes</span><select class="ui-select" value={depot} onChange={(e) => poserDepot(e.currentTarget.value)}>{depots.map((d) => <option key={d} value={d}>{d}</option>)}</select></label>}
            <p class={etat?.erreur ? 'retard' : 'att'} role={etat?.erreur ? 'alert' : 'status'}>{etat?.t ?? 'Cortex retrouve le dépôt et vérifie la clé. Elle reste sur cet appareil.'}</p>
            <div><button class="ui-btn" disabled={occupe}>Vérifier et synchroniser</button></div>
          </form>
        ) })}
      </ol>
    </section></div>
  );
}
