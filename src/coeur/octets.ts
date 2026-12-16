// Octets, texte et empreintes : une note n'est réécrite que si son texte change, fins de ligne comprises.
const dec = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
export type Octets = Uint8Array<ArrayBuffer>;
export const versOctets = (t: string): Octets => new TextEncoder().encode(t) as Octets;

/** Texte exact du fichier, ou null s'il n'est pas en UTF-8 (il est alors traité comme un média). */
export function versTexte(o: Uint8Array): string | null {
  try {
    return dec.decode(o);
  } catch {
    return null;
  }
}

/** Empreinte git d'un fichier (« blob »), identique à celle de GitHub. */
export async function empreinte(o: Uint8Array): Promise<string> {
  const tete = versOctets(`blob ${o.length}\0`);
  const tout = new Uint8Array(tete.length + o.length);
  tout.set(tete);
  tout.set(o, tete.length);
  const h = await crypto.subtle.digest('SHA-1', tout);
  return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export function base64(o: Uint8Array): string {
  let s = '';
  for (let i = 0; i < o.length; i += 0x8000) s += String.fromCharCode(...o.subarray(i, i + 0x8000));
  return btoa(s);
}
export const deBase64 = (s: string): Octets => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
