// Capture : une note Markdown dans la boîte de réception, et son fichier (son, dessin, photo) juste à côté.
import { signal } from '@preact/signals';
import { fichierDe, joindre, nomFichier } from './coeur/chemins.ts';
import { finDeLigne, poserPropriete } from './coeur/md.ts';
import { versOctets } from './coeur/octets.ts';
import { jourLocal } from './coeur/taches.ts';
import { boite, creerNote, direErreur, ecrireMedia, ecrireNote, notes, supprimer } from './etat.ts';
import { pf } from './plateforme/index.ts';
import { reglages } from './reglages.ts';

export const horodate = (d = new Date()) => `${jourLocal(d)} ${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
const tete = (plus = '') => `---\ncreated: ${jourLocal()}\n${plus}---\n`;

export function garderTexte(t: string): Promise<string> {
  const [premiere = '', ...reste] = t.trim().split('\n');
  const titre = premiere.replace(/^#+\s*/, '').trim();
  const court = titre.length <= 80;
  const nom = nomFichier(court ? titre : titre.slice(0, 60)) || `Note ${horodate()}`;
  // Une première ligne longue est un paragraphe, pas un titre : elle reste entière dans la note.
  return creerNote(boite.value, nom, `${tete()}# ${court ? titre : nom}\n\n${(court ? reste.join('\n') : t).trim()}\n`);
}
async function garderMedia(genre: string, octets: Uint8Array, ext: string, plus = '', texte = '', titre = ''): Promise<string> {
  const nom = `${genre} ${horodate()}`;
  // Le fichier d'abord : une note sans son fichier serait trompeuse, l'inverse se rattrape.
  const media = fichierDe(await ecrireMedia(boite.value, `${nom}.${ext}`, octets));
  const garde = genre !== 'Note vocale' || !texte || reglages.value.garderSon;
  const c = await creerNote(boite.value, nomFichier(titre) || nom, `${tete(plus)}# ${titre || nom}\n\n${garde ? `![[${media}]]\n` : ''}${texte ? `${garde ? '\n' : ''}${texte}\n` : ''}`);
  if (!garde) await supprimer(joindre(boite.value, media));
  return c;
}

// ---------- Voix ----------
export interface Voix {
  etat: 'repos' | 'cours' | 'prete';
  debut: number;
  duree: number;
  niveau: number;
  son?: Blob;
}
const REPOS: Voix = { etat: 'repos', debut: 0, duree: 0, niveau: 0 };
/** Vit hors de l'écran : changer d'écran pendant une dictée ne la coupe pas. */
export const voix = signal<Voix>(REPOS);
let arret: (() => void) | null = null;

export async function enregistrer(): Promise<void> {
  if (arret) return arret();
  let flux: MediaStream;
  try {
    flux = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    throw new Error('Le micro est refusé ou absent : autorise-le dans les réglages du navigateur ou du système.');
  }
  const type = ['audio/mp4', 'audio/webm;codecs=opus'].find((t) => MediaRecorder.isTypeSupported(t));
  const m = new MediaRecorder(flux, { ...(type && { mimeType: type }), audioBitsPerSecond: 48_000 });
  const morceaux: Blob[] = [];
  let ctx: AudioContext | undefined;
  let mesure = () => 0;
  if (!navigator.webdriver) {
    ctx = new AudioContext();
    const a = ctx.createAnalyser();
    ctx.createMediaStreamSource(flux).connect(a);
    const t = new Uint8Array(a.fftSize);
    mesure = () => {
      a.getByteTimeDomainData(t);
      return Math.min(1, Math.max(...t.map((v) => Math.abs(v - 128))) / 80);
    };
  }
  const debut = Date.now();
  voix.value = { etat: 'cours', debut, duree: 0, niveau: 0 };
  const tic = setInterval(() => (voix.value = { ...voix.value, duree: Date.now() - debut, niveau: mesure() }), 100);
  m.ondataavailable = (e) => void (e.data.size && morceaux.push(e.data));
  const finir = () => {
    arret = null;
    clearInterval(tic);
    flux.getTracks().forEach((t) => t.stop());
    void ctx?.close();
    const son = new Blob(morceaux, { type: m.mimeType });
    voix.value = son.size ? { etat: 'prete', debut, duree: Date.now() - debut, niveau: 0, son } : REPOS;
  };
  m.onstop = finir;
  m.onerror = finir;
  m.start(1000);
  arret = () => m.stop();
}
export const oublierVoix = (): void => void (voix.value = REPOS);
/** Garde le son ; avec `texte`, la dictée est déjà transcrite. */
export async function garderVoix(texte = '', titre = ''): Promise<string> {
  const { son } = voix.value;
  if (!son) throw new Error('Rien n’est enregistré.');
  const ext = /mp4|aac/.test(son.type) ? 'm4a' : /ogg/.test(son.type) ? 'ogg' : 'webm';
  const octets = new Uint8Array(await son.arrayBuffer());
  const c = await garderMedia('Note vocale', octets, ext, `transcription: ${texte ? 'faite' : 'attente'}\n`, texte, titre);
  oublierVoix();
  return c;
}

// ---------- Dessin ----------
export type Trait = [number, number][];
export const chemin = (t: Trait): string => (t.length === 1 ? `M${t[0]}h.1` : `M${t.map((p) => p.join(' ')).join('L')}`);
export function garderDessin(traits: Trait[], l: number, h: number): Promise<string> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${l} ${h}" width="${l}" height="${h}"><rect width="100%" height="100%" fill="#fff"/><g fill="none" stroke="#171717" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${traits.map((t) => `<path d="${chemin(t)}"/>`).join('')}</g></svg>\n`;
  return garderMedia('Dessin', versOctets(svg), 'svg');
}

// ---------- Photo ----------
/** Image prête à ranger dans le coffre : réduite à 2 000 pixels. Une capture d'écran (PNG) reste nette. */
export async function reduireImage(f: Blob): Promise<{ octets: Uint8Array; ext: 'jpg' | 'png' }> {
  // Réduite et réencodée : moins lourde à synchroniser, et sans la position GPS de la prise de vue.
  const image = await createImageBitmap(f).catch(() => {
    throw new Error('Cette image n’est pas lisible par le navigateur.');
  });
  const e = Math.min(1, 2000 / Math.max(image.width, image.height));
  const c = document.createElement('canvas');
  c.width = Math.round(image.width * e);
  c.height = Math.round(image.height * e);
  const x = c.getContext('2d')!;
  x.fillStyle = '#fff';
  x.fillRect(0, 0, c.width, c.height);
  x.drawImage(image, 0, 0, c.width, c.height);
  image.close();
  const en = (type: string) => new Promise<Blob | null>((ok) => c.toBlob(ok, type, 0.85));
  const png = f.type === 'image/png' ? await en('image/png') : null;
  const net = png && png.size < 1_500_000 ? png : null;
  const b = net ?? (await en('image/jpeg'));
  if (!b) throw new Error('L’image n’a pas pu être enregistrée.');
  return { octets: new Uint8Array(await b.arrayBuffer()), ext: net ? 'png' : 'jpg' };
}
export async function garderPhoto(f: Blob, texte: string): Promise<string> {
  const { octets, ext } = await reduireImage(f);
  return garderMedia('Photo', octets, ext, '', texte.trim());
}
/** Range des images à côté d'une note. Rend le nom de chaque fichier. */
export async function garderImages(dossier: string, l: Blob[]): Promise<string[]> {
  const r: string[] = [];
  for (const f of l) {
    const { octets, ext } = await reduireImage(f);
    r.push(fichierDe(await ecrireMedia(dossier, `Image ${horodate()}.${ext}`, octets)));
  }
  return r;
}

// ---------- Lien ----------
export function adresse(t: string): string | null {
  try {
    const u = new URL(t.trim());
    return /^https?:$/.test(u.protocol) ? u.href : null;
  } catch {
    return null;
  }
}
/** Le navigateur n'a pas le droit de lire une autre page : le titre est ajouté ensuite par le PC. */
export function garderLien(url: string, titre: string, texte: string): Promise<string> {
  const u = new URL(url);
  const nom = nomFichier(titre) || nomFichier(u.hostname.replace(/^www\./, '')) || 'Lien';
  return creerNote(boite.value, nom, `${tete(titre ? '' : 'page: attente\n')}# ${titre || nom}\n\n<${url}>\n${texte.trim() ? `\n${texte.trim()}\n` : ''}`);
}
let occupe = false;
const vus = new Set<string>();
export async function completerLiens(): Promise<void> {
  if (pf.genre !== 'windows' || occupe) return;
  occupe = true;
  try {
    for (const n of [...notes.value.values()]) {
      if (vus.has(n.chemin) || !n.proprietes.some(([k, v]) => k === 'page' && v === 'attente')) continue;
      vus.add(n.chemin);
      const url = adresse(n.texte.match(/<(https?:\/\/[^>\s]+)>/)?.[1] ?? '');
      if (!url) continue;
      try {
        const r = await pf.fetch(url, { signal: AbortSignal.timeout(15_000) });
        if (!r.ok || !r.headers.get('content-type')?.includes('html')) continue;
        const doc = new DOMParser().parseFromString((await r.text()).slice(0, 2_000_000), 'text/html');
        const lu = (s: string) => doc.querySelector(s)?.getAttribute('content')?.replace(/\s+/g, ' ').trim();
        const titre = (lu('meta[property="og:title"]') || doc.title).replace(/\s+/g, ' ').trim().slice(0, 200);
        const resume = lu('meta[property="og:description"]') || lu('meta[name="description"]');
        const actuel = notes.value.get(n.chemin);
        if (!titre || !actuel) continue;
        const nl = finDeLigne(actuel.texte);
        let t = poserPropriete(actuel.texte, 'page', null).replace(/^# .*$/m, () => `# ${titre}`);
        if (resume) t = `${t.trimEnd()}${nl}${nl}> ${resume.slice(0, 500)}${nl}`;
        await ecrireNote(n.chemin, t, actuel.texte);
      } catch {
        // Page injoignable : nouvel essai au prochain lancement.
      }
    }
  } catch (e) {
    direErreur(e);
  } finally {
    occupe = false;
  }
}
