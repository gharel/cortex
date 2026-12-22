import { signal } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import { adresse, chemin, enregistrer, garderDessin, garderLien, garderPhoto, garderTexte, garderVoix, oublierVoix, voix, type Trait } from '../capture.ts';
import { aiderSurPlace, iaPrete } from '../assistant.ts';
import { nomDe } from '../coeur/chemins.ts';
import { boite, dire, direErreur } from '../etat.ts';
import { reglages } from '../reglages.ts';
import { progres, transcrire } from '../transcription.ts';
import { aller, Icone, ouvrirNote, route, type NomIcone } from './commun.tsx';
import { Rendu } from './rendu.tsx';
import { AjouterTache } from './tache.tsx';

const MODES: [string, string, NomIcone][] = [['texte', 'Texte', 'type'], ['tache', 'Tâche', 'list-todo'], ['voix', 'Voix', 'mic'], ['dessin', 'Dessin', 'pencil'], ['photo', 'Photo', 'image'], ['lien', 'Lien', 'link']];
const CLE = 'cortex:brouillon';
const lireBrouillon = () => {
  try {
    return localStorage.getItem(CLE) ?? '';
  } catch {
    return '';
  }
};
// Saisie gardée d'un écran à l'autre, et au rechargement pour le texte.
const texte = signal(lireBrouillon());
const traits = signal<Trait[]>([]);
const photo = signal<File | null>(null);
const legende = signal('');
const lien = signal({ url: '', titre: '', texte: '' });
/** Ce qu'un redémarrage perdrait ; le texte, lui, est gardé. */
export const captureEnCours = (): boolean => voix.value.etat !== 'repos' || traits.value.length > 0 || Boolean(photo.value || lien.value.url);
const poserTexte = (t: string) => {
  texte.value = t;
  try {
    localStorage.setItem(CLE, t);
  } catch {
    // Le brouillon dure le temps de la session.
  }
};

// Partage reçu d'une autre application : ?titre=…&texte=…&lien=…
const recu = new URLSearchParams(location.search);
if (recu.has('lien') || recu.has('texte')) {
  const t = recu.get('texte') ?? '';
  const url = adresse(recu.get('lien') ?? '') ?? adresse(t.match(/https?:\/\/\S+/)?.[0] ?? '');
  if (url) lien.value = { url, titre: recu.get('titre') ?? '', texte: t.replace(/https?:\/\/\S+/, '').trim() };
  else poserTexte([recu.get('titre'), t].filter(Boolean).join('\n'));
  history.replaceState(null, '', `${location.pathname}#capture/${url ? 'lien' : 'texte'}`);
  dispatchEvent(new HashChangeEvent('hashchange'));
}

// ---------- Dictée transcrite sur place ----------
interface Dictee {
  etat: 'attente' | 'cours' | 'fini';
  texte: string;
  titre: string;
  propre: string;
  pret: boolean;
  attend: boolean;
  erreur: string;
}
const AUCUNE: Dictee = { etat: 'attente', texte: '', titre: '', propre: '', pret: false, attend: false, erreur: '' };
const dictee = signal<Dictee>(AUCUNE);
const ici = () => reglages.value.transcription !== 'non';
async function ecrireDictee(): Promise<void> {
  const { son } = voix.value;
  if (!son || dictee.value.etat === 'cours') return;
  dictee.value = { ...AUCUNE, etat: 'cours' };
  const poser = (d: Partial<Dictee>) => void (voix.value.son === son && (dictee.value = { ...AUCUNE, ...d }));
  try {
    poser({ etat: 'fini', texte: (await transcrire(new Uint8Array(await son.arrayBuffer()), `dictee.${/mp4|aac/.test(son.type) ? 'm4a' : 'webm'}`)).trim() });
  } catch (e) {
    poser({ erreur: e instanceof Error ? e.message : String(e) });
  }
}
async function nettoyer(): Promise<void> {
  if (!iaPrete()) return;
  const { son } = voix.value;
  const poser = (d: Partial<Dictee>) => void (voix.value.son === son && (dictee.value = { ...dictee.value, ...d }));
  poser({ attend: true });
  try {
    poser({ propre: await aiderSurPlace('propre', dictee.value.texte, '', (propre) => poser({ propre }), new AbortController().signal), pret: true });
  } catch (e) {
    poser({ propre: '' });
    direErreur(e);
  } finally {
    poser({ attend: false });
  }
}

const duree = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
function Voix() {
  const v = voix.value;
  const [niveaux, poser] = useState<number[]>(Array(40).fill(0));
  const [url, poserUrl] = useState('');
  useEffect(() => void (v.etat === 'cours' && poser((l) => [...l.slice(1), v.niveau])), [v.duree]);
  useEffect(() => void (v.etat === 'prete' && ici() && dictee.value.etat === 'attente' && !dictee.value.erreur && ecrireDictee()), [v.etat]);
  useEffect(() => {
    if (!v.son) return poserUrl('');
    const u = URL.createObjectURL(v.son);
    poserUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [v.son]);
  if (v.etat !== 'prete')
    return (
      <div class="ui-card dictee">
        <div class="onde" aria-hidden="true">{niveaux.map((n, i) => <i key={i} style={{ height: `${12 + n * 88}%` }} />)}</div>
        <button type="button" class="ui-btn ui-btn--lg" onClick={() => void enregistrer().catch(direErreur)}><Icone nom={v.etat === 'cours' ? 'square' : 'mic'} />{v.etat === 'cours' ? 'Arrêter' : 'Dicter'}</button>
        {v.etat === 'cours' ? <strong class="chiffres">{duree(v.duree)}</strong> : <p class="att">{ici() ? 'Le son est gardé avec la note, et son texte s’écrit dès que tu arrêtes.' : 'Le son est gardé avec la note. Son texte s’ajoute ensuite, si la transcription est activée sur l’un de tes appareils.'}</p>}
      </div>
    );
  const d = dictee.value;
  const effacer = () => {
    const [avant, texteAvant] = [voix.value, dictee.value];
    oublierVoix();
    dictee.value = AUCUNE;
    dire('Dictée effacée.', { action: { nom: 'Annuler', faire: () => ((voix.value = avant), void (dictee.value = texteAvant)) } });
  };
  return (
    <div class="ui-card">
      <div class="rang entre"><h2>Dictée de {duree(v.duree)}</h2><button type="button" class="ui-btn ui-btn--outline" onClick={effacer}><Icone nom="trash-2" />Effacer</button></div>
      {url && <audio controls src={url} aria-label="Écouter la dictée" />}
      {d.etat === 'cours' ? <p class="att" role="status">{progres.value ?? 'Transcription en cours…'}</p> : d.etat === 'fini' ? (
        <>
          <label class="ui-field"><span class="ui-label">Titre</span><input class="ui-input" value={d.titre} placeholder="Facultatif" onInput={(e) => (dictee.value = { ...d, titre: e.currentTarget.value })} /></label>
          <label class="ui-field"><span class="ui-label">Texte</span><textarea class="ui-textarea" rows={6} value={d.texte} onInput={(e) => (dictee.value = { ...d, texte: e.currentTarget.value })} /></label>
          {d.propre ? (
            <div class="prop-ia" role="group" aria-label="Mise au propre proposée">
              <p class="att">Mis au propre, proposé par l’assistant</p><Rendu texte={d.propre} />
              {d.pret && <div class="rang"><button type="button" class="ui-btn ui-btn--secondary ui-btn--sm" onClick={() => (dictee.value = { ...d, texte: d.propre, propre: '', pret: false })}><Icone nom="check" />Accepter</button><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" onClick={() => (dictee.value = { ...d, propre: '', pret: false })}>Refuser</button></div>}
            </div>
          ) : <div><button type="button" class="ui-btn ui-btn--outline" disabled={!d.texte.trim() || d.attend} onClick={() => void nettoyer()}><Icone nom="wand-sparkles" />{d.attend ? 'Mise au propre…' : 'Mettre au propre'}</button></div>}
        </>
      ) : ici() ? <div class="rang">{d.erreur && <p class="retard">{d.erreur}</p>}<button type="button" class="ui-btn ui-btn--outline" onClick={() => void ecrireDictee()}>Transcrire</button></div>
        : <p class="att">Le texte s’ajoutera à la note si la transcription est activée sur l’un de tes appareils.</p>}
    </div>
  );
}

const L = 1000;
const H = 620;
function Dessin() {
  const r = useRef<SVGSVGElement>(null);
  const actif = useRef<number | null>(null);
  const point = (e: PointerEvent): [number, number] => {
    const b = r.current!.getBoundingClientRect();
    return [Math.round(((e.clientX - b.left) / b.width) * L), Math.round(((e.clientY - b.top) / b.height) * H)];
  };
  const finir = (e: PointerEvent) => void (actif.current === e.pointerId && (actif.current = null));
  return (
    <div class="pile">
      <svg ref={r} id="toile" viewBox={`0 0 ${L} ${H}`} role="img" aria-label="Zone de dessin"
        onPointerDown={(e) => {
          if (actif.current !== null) return;
          actif.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
          traits.value = [...traits.value, [point(e)]];
        }}
        onPointerMove={(e) => {
          if (actif.current !== e.pointerId) return;
          const l = traits.value;
          traits.value = [...l.slice(0, -1), [...l.at(-1)!, ...(e.getCoalescedEvents?.() ?? [e]).map(point)]];
        }}
        onPointerUp={finir} onPointerCancel={finir}>
        <g fill="none" stroke="#171717" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">{traits.value.map((t, i) => <path key={i} d={chemin(t)} />)}</g>
      </svg>
      <div class="rang"><button type="button" class="ui-btn ui-btn--ghost ui-btn--sm" disabled={!traits.value.length} onClick={() => (traits.value = traits.value.slice(0, -1))}><Icone nom="undo-2" />Annuler le trait</button><button type="button" class="ui-btn ui-btn--ghost ui-btn--sm" disabled={!traits.value.length} onClick={() => { const l = traits.value; traits.value = []; dire('Dessin effacé.', { action: { nom: 'Annuler', faire: () => void (traits.value = l) } }); }}><Icone nom="trash-2" />Tout effacer</button></div>
    </div>
  );
}

function Photo() {
  const [url, poser] = useState('');
  useEffect(() => {
    if (!photo.value) return poser('');
    const u = URL.createObjectURL(photo.value);
    poser(u);
    return () => URL.revokeObjectURL(u);
  }, [photo.value]);
  return (
    <div class="pile">
      <label class="depot">{url ? <img src={url} alt="Photo choisie" /> : <Icone nom="image" />}<span>{url ? 'Changer de photo' : 'Prendre ou choisir une photo'}</span><input type="file" accept="image/*" onChange={(e) => (photo.value = e.currentTarget.files?.[0] ?? null)} /></label>
      <label class="ui-field"><span class="ui-label">Légende</span><input class="ui-input" value={legende.value} onInput={(e) => (legende.value = e.currentTarget.value)} /></label>
    </div>
  );
}

function Lien() {
  const v = lien.value;
  return (
    <div class="pile espace">
      <label class="ui-field"><span class="ui-label">Adresse de la page</span><input class="ui-input" type="url" placeholder="https://" value={v.url} onInput={(e) => (lien.value = { ...v, url: e.currentTarget.value })} /></label>
      <label class="ui-field"><span class="ui-label">Titre</span><input class="ui-input" value={v.titre} onInput={(e) => (lien.value = { ...v, titre: e.currentTarget.value })} /><span class="ui-field__description">Facultatif : l’application Windows reprendra celui de la page.</span></label>
      <label class="ui-field"><span class="ui-label">Pourquoi la garder</span><textarea class="ui-textarea" rows={3} value={v.texte} onInput={(e) => (lien.value = { ...v, texte: e.currentTarget.value })} /></label>
    </div>
  );
}

export function Capture() {
  const mode = MODES.find(([m]) => m === route.value.mode)?.[0] ?? 'texte';
  const zone = useRef<HTMLElement>(null);
  useEffect(() => zone.current?.querySelector<HTMLElement>('.ui-textarea, input[type=url], .saisie > .ui-input')?.focus({ preventScroll: true }), [mode]);
  const [occupe, poserOccupe] = useState(false);
  const vide = { texte: !texte.value.trim(), voix: voix.value.etat !== 'prete' || dictee.value.etat === 'cours' || dictee.value.attend, dessin: !traits.value.length, photo: !photo.value, lien: !lien.value.url.trim(), tache: true }[mode];
  async function garder() {
    poserOccupe(true);
    try {
      let c: string;
      if (mode === 'texte') {
        c = await garderTexte(texte.value);
        poserTexte('');
      } else if (mode === 'voix') {
        c = await garderVoix(dictee.value.texte.trim(), dictee.value.titre.trim());
        dictee.value = AUCUNE;
      }
      else if (mode === 'dessin') {
        c = await garderDessin(traits.value, L, H);
        traits.value = [];
      } else if (mode === 'photo') {
        c = await garderPhoto(photo.value!, legende.value);
        photo.value = null;
        legende.value = '';
      } else {
        const url = adresse(lien.value.url);
        if (!url) throw new Error('L’adresse doit commencer par http:// ou https://.');
        c = await garderLien(url, lien.value.titre.trim(), lien.value.texte);
        lien.value = { url: '', titre: '', texte: '' };
      }
      dire(`Enregistrée dans « ${nomDe(boite.value)} ».`, { action: { nom: 'Ouvrir', faire: () => ouvrirNote(c) } });
    } catch (e) {
      direErreur(e);
    } finally {
      poserOccupe(false);
    }
  }
  return (
    <div class="scene"><section class="ecran etroit capture" ref={zone}>
      <h1>Capturer</h1>
      <div class="ui-tabs ui-tabs--block" id="capture-onglets" role="group" aria-label="Type de capture">
        {MODES.map(([m, t, i]) => <button type="button" key={m} class="ui-tabs__trigger" aria-pressed={m === mode} onClick={() => aller(`capture/${m}`)}><Icone nom={i} />{t}</button>)}
      </div>
      {mode === 'texte' && <textarea class="ui-textarea" rows={9} aria-label="Texte de la note" placeholder="La première ligne devient le titre" value={texte.value} onInput={(e) => poserTexte(e.currentTarget.value)} onKeyDown={(e) => void ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !vide && garder())} />}
      {mode === 'tache' && <div class="pile"><AjouterTache ouvert /><p class="att">Écris la date dans la phrase, elle est comprise : « Relire le devis vendredi à 9 h », « Arroser chaque lundi ».</p></div>}
      {mode === 'voix' && <Voix />}
      {mode === 'dessin' && <Dessin />}
      {mode === 'photo' && <Photo />}
      {mode === 'lien' && <Lien />}
      {mode !== 'tache' && <div class="rang entre"><span class="att">Dans le dossier « {nomDe(boite.value)} »</span><button type="button" class="ui-btn" disabled={vide || occupe} onClick={() => void garder()}>Enregistrer la note</button></div>}
    </section></div>
  );
}
