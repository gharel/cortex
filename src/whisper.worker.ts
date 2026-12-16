// Whisper dans un fil à part. Le modèle vient de Hugging Face à la première transcription, puis reste en cache.
// Sur le processeur : essayé sur une carte graphique intégrée, le grand modèle était plus lent et pouvait planter.
import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import mjs from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url';

env.allowLocalModels = false;
env.backends.onnx.wasm!.wasmPaths = { wasm: new URL(wasm, location.origin).href, mjs: new URL(mjs, location.origin).href };

let moteur: Promise<AutomaticSpeechRecognitionPipeline> | null = null;
const charger = () =>
  pipeline('automatic-speech-recognition', 'onnx-community/whisper-small', {
    device: 'wasm',
    dtype: 'q8',
    progress_callback: (p: { status: string; progress?: number; file?: string }) => {
      if (p.status === 'progress' && p.file?.includes('onnx')) postMessage({ progres: `Téléchargement du modèle : ${Math.round(p.progress ?? 0)} %` });
    },
  }) as Promise<AutomaticSpeechRecognitionPipeline>;

onmessage = async (e: MessageEvent<Float32Array>) => {
  try {
    const m = await (moteur ??= charger());
    postMessage({ progres: 'Transcription en cours…' });
    const r = await m(e.data, { language: 'french', task: 'transcribe', chunk_length_s: 30, stride_length_s: 5 });
    postMessage({ texte: (Array.isArray(r) ? r.map((x) => x.text).join(' ') : r.text).trim() });
  } catch (x) {
    moteur = null;
    postMessage({ erreur: x instanceof Error ? x.message : String(x) });
  }
};
