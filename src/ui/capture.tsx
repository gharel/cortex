import { signal } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import { adresse, chemin, enregistrer, garderDessin, garderLien, garderPhoto, garderTexte, garderVoix, oublierVoix, voix, type Trait } from '../capture.ts';
import { dire, direErreur } from '../etat.ts';
import { aller, Icone, ouvrirNote, route, type NomIcone } from './commun.tsx';

const MODES: [string, string, NomIcone][] = [['texte', 'Texte', 'type'], ['voix', 'Voix', 'mic'], ['dessin', 'Dessin', 'pencil'], ['photo', 'Photo', 'image'], ['lien', 'Lien', 'link']];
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

const duree = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
function Voix() {
  const v = voix.value;
  const [niveaux, poser] = useState<number[]>(Array(40).fill(0));
  const [url, poserUrl] = useState('');
  useEffect(() => void (v.etat === 'cours' && poser((l) => [...l.slice(1), v.niveau])), [v.duree]);
  useEffect(() => {
    if (!v.son) return poserUrl('');
    const u = URL.createObjectURL(v.son);
    poserUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [v.son]);
  return (
    <div class="ui-card">
      {url ? <audio controls src={url} aria-label="Écouter la dictée" style="width:100%" /> : <div class="onde" aria-hidden="true">{niveaux.map((n, i) => <i key={i} style={{ height: `${12 + n * 88}%` }} />)}</div>}
      <div class="rang entre">
        <strong class="chiffres">{duree(v.duree)}</strong>
        {v.etat === 'prete' ? <button type="button" class="ui-btn ui-btn--outline" onClick={oublierVoix}>Effacer et recommencer</button>
          : <button type="button" class="ui-btn ui-btn--outline" onClick={() => void enregistrer().catch(direErreur)}><Icone nom={v.etat === 'cours' ? 'square' : 'mic'} />{v.etat === 'cours' ? 'Arrêter' : 'Enregistrer'}</button>}
      </div>
      <p class="att">Le son est gardé avec la note. Le texte s’ajoute ensuite, si la transcription est activée sur l’un de tes appareils.</p>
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
      <div class="rang"><button type="button" class="ui-btn ui-btn--ghost ui-btn--sm" disabled={!traits.value.length} onClick={() => (traits.value = traits.value.slice(0, -1))}>Annuler le trait</button><button type="button" class="ui-btn ui-btn--ghost ui-btn--sm" disabled={!traits.value.length} onClick={() => (traits.value = [])}>Tout effacer</button></div>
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
      <label class="depot">{url ? <img src={url} alt="Photo choisie" /> : <Icone nom="image" />}<span>Prendre ou choisir une photo</span><input type="file" accept="image/*" onChange={(e) => (photo.value = e.currentTarget.files?.[0] ?? null)} /></label>
      <label class="ui-field"><span class="ui-label">Légende</span><input class="ui-input" value={legende.value} onInput={(e) => (legende.value = e.currentTarget.value)} /></label>
    </div>
  );
}

function Lien() {
  const v = lien.value;
  return (
    <div class="pile espace">
      <label class="ui-field"><span class="ui-label">Adresse de la page</span><input class="ui-input" type="url" placeholder="https://" value={v.url} onInput={(e) => (lien.value = { ...v, url: e.currentTarget.value })} /></label>
      <label class="ui-field"><span class="ui-label">Titre</span><input class="ui-input" value={v.titre} onInput={(e) => (lien.value = { ...v, titre: e.currentTarget.value })} /><span class="ui-field__description">Laissé vide, il est complété par l’application Windows.</span></label>
      <label class="ui-field"><span class="ui-label">Pourquoi la garder</span><textarea class="ui-textarea" rows={3} value={v.texte} onInput={(e) => (lien.value = { ...v, texte: e.currentTarget.value })} /></label>
    </div>
  );
}

export function Capture() {
  const mode = MODES.find(([m]) => m === route.value.mode)?.[0] ?? 'texte';
  const zone = useRef<HTMLElement>(null);
  useEffect(() => zone.current?.querySelector<HTMLElement>('.ui-textarea, input[type=url]')?.focus({ preventScroll: true }), [mode]);
  const [occupe, poserOccupe] = useState(false);
  const vide = { texte: !texte.value.trim(), voix: voix.value.etat !== 'prete', dessin: !traits.value.length, photo: !photo.value, lien: !lien.value.url.trim() }[mode];
  async function garder() {
    poserOccupe(true);
    try {
      let c: string;
      if (mode === 'texte') {
        c = await garderTexte(texte.value);
        poserTexte('');
      } else if (mode === 'voix') c = await garderVoix();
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
      dire('Note enregistrée dans « À trier ».', { action: { nom: 'Ouvrir', faire: () => ouvrirNote(c) } });
    } catch (e) {
      direErreur(e);
    } finally {
      poserOccupe(false);
    }
  }
  return (
    <section class="ecran capture" ref={zone}>
      <h1>Capturer</h1>
      <div class="ui-tabs ui-tabs--block" id="capture-onglets" role="group" aria-label="Type de capture">
        {MODES.map(([m, t, i]) => <button type="button" key={m} class="ui-tabs__trigger" aria-pressed={m === mode} onClick={() => aller(`capture/${m}`)}><Icone nom={i} />{t}</button>)}
      </div>
      {mode === 'texte' && <textarea class="ui-textarea" rows={9} aria-label="Texte de la note" placeholder="La première ligne devient le titre" value={texte.value} onInput={(e) => poserTexte(e.currentTarget.value)} onKeyDown={(e) => void ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !vide && garder())} />}
      {mode === 'voix' && <Voix />}
      {mode === 'dessin' && <Dessin />}
      {mode === 'photo' && <Photo />}
      {mode === 'lien' && <Lien />}
      <div class="rang entre"><span class="att">Ira dans « À trier »</span><button type="button" class="ui-btn" disabled={vide || occupe} onClick={() => void garder()}>Enregistrer la note</button></div>
    </section>
  );
}
