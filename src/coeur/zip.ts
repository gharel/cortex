// Archive ZIP sans compression : une copie des notes, lisible partout, sans bibliothèque.
import { versOctets } from './octets.ts';

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
const crc32 = (o: Uint8Array): number => {
  let c = ~0;
  for (const x of o) c = TABLE[(c ^ x) & 255]! ^ (c >>> 8);
  return ~c >>> 0;
};
/** Nombres écrits en petit-boutiste : [valeur, octets]. */
function champs(...l: [number, 2 | 4][]): Uint8Array {
  const v = new DataView(new ArrayBuffer(l.reduce((s, [, n]) => s + n, 0)));
  let i = 0;
  for (const [x, n] of l) {
    if (n === 2) v.setUint16(i, x, true);
    else v.setUint32(i, x, true);
    i += n;
  }
  return new Uint8Array(v.buffer);
}

export function zip(fichiers: [chemin: string, octets: Uint8Array][], quand = new Date()): Uint8Array<ArrayBuffer>[] {
  const heure = (quand.getHours() << 11) | (quand.getMinutes() << 5) | (quand.getSeconds() >> 1);
  const jour = ((quand.getFullYear() - 1980) << 9) | ((quand.getMonth() + 1) << 5) | quand.getDate();
  const corps: Uint8Array[] = [];
  const sommaire: Uint8Array[] = [];
  const taille = (l: Uint8Array[]) => l.reduce((s, x) => s + x.length, 0);
  let debut = 0;
  for (const [chemin, o] of fichiers) {
    const nom = versOctets(chemin);
    // 0x800 : les noms sont en UTF-8.
    const commun: [number, 2 | 4][] = [[20, 2], [0x800, 2], [0, 2], [heure, 2], [jour, 2], [crc32(o), 4], [o.length, 4], [o.length, 4], [nom.length, 2], [0, 2]];
    const tete = champs([0x04034b50, 4], ...commun);
    corps.push(tete, nom, o);
    sommaire.push(champs([0x02014b50, 4], [20, 2], ...commun, [0, 2], [0, 2], [0, 2], [0, 4], [debut, 4]), nom);
    debut += tete.length + nom.length + o.length;
  }
  const n = fichiers.length;
  return [...corps, ...sommaire, champs([0x06054b50, 4], [0, 2], [0, 2], [n, 2], [n, 2], [taille(sommaire), 4], [debut, 4], [0, 2])] as Uint8Array<ArrayBuffer>[];
}
