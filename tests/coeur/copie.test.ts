import { crc32 } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { versOctets, versTexte } from '../../src/coeur/octets.ts';
import { zip } from '../../src/coeur/zip.ts';
import { NOTES } from '../../src/notes-version.ts';
import { version } from '../../package.json';

describe('copie des notes', () => {
  it('met chaque fichier dans une archive lisible, noms accentués compris', async () => {
    const l: [string, Uint8Array][] = [['À trier/Idée.md', versOctets('# Idée\r\n')], ['vide.md', new Uint8Array()], ['.cortex/a.png', Uint8Array.from({ length: 700 }, (_, i) => i & 255)]];
    const o = new Uint8Array(await new Blob(zip(l, new Date(2026, 11, 24, 9, 30, 8))).arrayBuffer());
    const v = new DataView(o.buffer);
    const fin = o.length - 22;
    expect(v.getUint32(fin, true)).toBe(0x06054b50);
    expect(v.getUint16(fin + 10, true)).toBe(3);
    let p = v.getUint32(fin + 16, true);
    expect(p + v.getUint32(fin + 12, true)).toBe(fin);
    for (const [nom, contenu] of l) {
      expect(v.getUint32(p, true)).toBe(0x02014b50);
      expect(v.getUint16(p + 8, true)).toBe(0x800);
      expect(v.getUint32(p + 16, true)).toBe(crc32(contenu));
      const n = v.getUint16(p + 28, true);
      expect(versTexte(o.slice(p + 46, p + 46 + n))).toBe(nom);
      const d = v.getUint32(p + 42, true);
      expect(v.getUint32(d, true)).toBe(0x04034b50);
      expect(v.getUint32(d + 14, true)).toBe(crc32(contenu));
      const debut = d + 30 + v.getUint16(d + 26, true);
      expect(o.slice(debut, debut + v.getUint32(d + 18, true))).toEqual(contenu);
      p += 46 + n;
    }
  });
});
describe('notes de version', () => {
  it('commencent par la version publiée', () => {
    expect(NOTES[0]!.version).toBe(version);
    expect(NOTES.length).toBeLessThanOrEqual(10);
    for (const n of NOTES) expect(n.points.length).toBeLessThanOrEqual(8);
  });
});
