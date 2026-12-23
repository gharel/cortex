import { jourLocal } from './taches.ts';

export const dossierDe = (c: string): string => c.slice(0, Math.max(0, c.lastIndexOf('/')));
export const fichierDe = (c: string): string => c.slice(c.lastIndexOf('/') + 1);
export const nomDe = (c: string): string => fichierDe(c).replace(/\.md$/i, '');
export const estNote = (c: string): boolean => /\.md$/i.test(c) && !c.split('/').some((p) => p.startsWith('.'));
export const joindre = (d: string, f: string): string => (d ? `${d}/${f}` : f);

/** Ce que Cortex ne lit, n'écrit et ne synchronise jamais. `.cortex` (demandes, propositions) est le seul dossier caché suivi. */
export function ignore(c: string): boolean {
  const p = c.split('/');
  return p.some((x) => ['.git', 'node_modules', '.DS_Store', 'Thumbs.db'].includes(x)) || (p[0]!.startsWith('.') && p[0] !== '.cortex');
}

/** Chemin relatif, sans remontée, sans dossier caché ni caractère interdit par Windows. */
export function cheminSur(c: string): boolean {
  return (
    c.length > 0 &&
    c.length < 240 &&
    !/[\\:*?"<>|\u0000-\u001f]/.test(c) &&
    c.split('/').every((p) => p !== '' && !p.startsWith('.') && !/[. ]$/.test(p) && !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p))
  );
}

/** Nom de fichier tiré d'un titre : sans accent, pour rester identique sur tous les systèmes. */
export function nomFichier(titre: string): string {
  const n = titre
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/œ/g, 'oe')
    .replace(/’/g, "'")
    .replace(/[\\/:*?"<>|#^[\]\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .slice(0, 80)
    .replace(/[. ]+$/, '');
  return n && cheminSur(n) ? n : '';
}

export function cheminLibre(voulu: string, pris: (c: string) => boolean): string {
  if (!pris(voulu)) return voulu;
  const p = voulu.lastIndexOf('.');
  const [a, b] = p > voulu.lastIndexOf('/') ? [voulu.slice(0, p), voulu.slice(p)] : [voulu, ''];
  for (let i = 2; ; i++) if (!pris(`${a} ${i}${b}`)) return `${a} ${i}${b}`;
}

/** « 2026-12-16 0900 », à l'heure de l'appareil, pour un nom de fichier. */
export const momentFichier = (d = new Date()): string => `${jourLocal(d)} ${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;

export function cheminConflit(c: string, appareil: string, quand: Date, pris: (c: string) => boolean): string {
  const p = c.lastIndexOf('.') > c.lastIndexOf('/') ? c.lastIndexOf('.') : c.length;
  return cheminLibre(`${c.slice(0, p)} (conflit, ${nomFichier(appareil) || 'appareil'}, ${momentFichier(quand)})${c.slice(p)}`, pris);
}
