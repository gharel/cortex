// Transcription des notes vocales. Une note en attente porte « transcription: attente » : le premier appareil capable la traite.
import { signal } from '@preact/signals';
import { acces } from './assistant.ts';
import { transcrireOpenAI } from './coeur/ia.ts';
import { finDeLigne, poserPropriete } from './coeur/md.ts';
import { direErreur, ecrireNote, notes, supprimer, viserMedia } from './etat.ts';
import { pf } from './plateforme/index.ts';
import { reglages } from './reglages.ts';

export const progres = signal<string | null>(null);
let ouvrier: Worker | null = null;

async function surAppareil(o: Uint8Array<ArrayBuffer>): Promise<string> {
  // Whisper attend du son mono à 16 kHz.
  const ctx = new OfflineAudioContext(1, 1, 16000);
  const son = await ctx.decodeAudioData(o.buffer.slice(o.byteOffset, o.byteOffset + o.byteLength));
  const mono = son.getChannelData(0).slice();
  for (let c = 1; c < son.numberOfChannels; c++) son.getChannelData(c).forEach((v, i) => (mono[i] = mono[i]! + v));
  if (son.numberOfChannels > 1) mono.forEach((v, i) => (mono[i] = v / son.numberOfChannels));
  ouvrier ??= new Worker(new URL('./whisper.worker.ts', import.meta.url), { type: 'module' });
  const w = ouvrier;
  return new Promise((ok, ko) => {
    w.onmessage = (e: MessageEvent<{ texte?: string; erreur?: string; progres?: string }>) => {
      if (e.data.progres) progres.value = e.data.progres;
      else if (e.data.erreur) ko(new Error(`La transcription a échoué : ${e.data.erreur}`));
      else ok(e.data.texte ?? '');
    };
    w.onerror = (e) => {
      ouvrier = null;
      ko(new Error(`La transcription a échoué : ${e.message}`));
    };
    w.postMessage(mono, [mono.buffer]);
  });
}

/** Transcrit un son, sur l'appareil ou avec OpenAI selon le réglage. */
export async function transcrire(octets: Uint8Array<ArrayBuffer>, nom: string): Promise<string> {
  progres.value = 'Transcription en cours…';
  try {
    return await (reglages.value.transcription === 'openai' ? transcrireOpenAI(await acces('openai'), new Blob([octets]), nom) : surAppareil(octets));
  } finally {
    progres.value = null;
  }
}
let occupe = false;
const echecs = new Set<string>();
export async function transcrireEnAttente(): Promise<void> {
  const mode = reglages.value.transcription;
  if (occupe || mode === 'non') return;
  occupe = true;
  try {
    for (const n of [...notes.value.values()]) {
      if (echecs.has(n.chemin) || !n.proprietes.some(([k, v]) => k === 'transcription' && v === 'attente')) continue;
      const nom = n.texte.match(/!\[\[([^\]|]+\.(?:m4a|mp4|webm|ogg|mp3|wav))\]\]/i)?.[1];
      const media = nom && viserMedia(nom);
      const o = media ? await pf.lire(media) : null;
      if (!o || !media) continue; // le son n'est pas encore arrivé
      try {
        const texte = await transcrire(new Uint8Array(o), media.split('/').pop()!);
        const actuel = notes.value.get(n.chemin);
        if (!actuel) continue;
        const nl = finDeLigne(actuel.texte);
        let t = poserPropriete(actuel.texte, 'transcription', 'faite').trimEnd() + nl + nl + (texte || '(aucune parole reconnue)') + nl;
        if (!reglages.value.garderSon) t = t.replace(`![[${nom}]]${nl}`, '');
        await ecrireNote(n.chemin, t, actuel.texte);
        if (!reglages.value.garderSon) await supprimer(media);
      } catch (e) {
        echecs.add(n.chemin); // pas de nouvel essai en boucle avant le prochain lancement
        direErreur(e);
      }
    }
  } finally {
    occupe = false;
  }
}
