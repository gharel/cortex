import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { fusionner } from '../../src/coeur/fusion.ts';
import { empreinte, versOctets, versTexte } from '../../src/coeur/octets.ts';
import { synchroniser, type Depot, type Local } from '../../src/coeur/synchro.ts';

class FauxDepot implements Depot {
  commits = new Map<string, Map<string, Uint8Array>>([['c0', new Map()]]);
  blobs = new Map<string, Uint8Array>();
  courant = 'c0';
  n = 0;
  avantPousser: (() => Promise<void>) | undefined;
  async tete() {
    return this.courant;
  }
  async garder(o: Uint8Array) {
    const s = await empreinte(o);
    this.blobs.set(s, o);
    return s;
  }
  async arbre(c: string) {
    const r = new Map<string, string>();
    for (const [k, v] of this.commits.get(c)!) r.set(k, await this.garder(v));
    return r;
  }
  async blob(s: string) {
    const b = this.blobs.get(s);
    if (!b) throw new Error('blob inconnu');
    return b;
  }
  async pousser(parent: string, ch: Map<string, Uint8Array | null>) {
    const f = this.avantPousser;
    this.avantPousser = undefined;
    await f?.();
    if (parent !== this.courant) return null;
    const m = new Map(this.commits.get(parent)!);
    for (const [c, o] of ch)
      if (o) {
        m.set(c, o);
        await this.garder(o);
      } else m.delete(c);
    this.courant = `c${++this.n}`;
    this.commits.set(this.courant, m);
    return this.courant;
  }
  chemins = () => [...this.commits.get(this.courant)!.keys()].sort();
}
class FauxLocal implements Local {
  f = new Map<string, Uint8Array>();
  b = new Map<string, Uint8Array>();
  c = '';
  avantEcrire: (() => void) | undefined;
  async empreintes() {
    const r = new Map<string, string>();
    for (const [k, v] of this.f) r.set(k, await empreinte(v));
    return r;
  }
  async lire(c: string) {
    return this.f.get(c) ?? null;
  }
  async sha(c: string) {
    const o = this.f.get(c);
    return o ? empreinte(o) : '';
  }
  async ecrire(c: string, o: Uint8Array, a: string) {
    const g = this.avantEcrire;
    this.avantEcrire = undefined;
    g?.();
    if ((await this.sha(c)) !== a) return false;
    this.f.set(c, o);
    return true;
  }
  async supprimer(c: string, a: string) {
    if ((await this.sha(c)) !== a) return false;
    this.f.delete(c);
    return true;
  }
  async base() {
    return { commit: this.c, fichiers: new Map(this.b) };
  }
  async poserBase(c: string, o: Uint8Array | null) {
    if (o) this.b.set(c, o);
    else this.b.delete(c);
  }
  async poserCommit(c: string) {
    this.c = c;
  }
  mettre(c: string, t: string) {
    this.f.set(c, versOctets(t));
  }
  texte(c: string) {
    const o = this.f.get(c);
    return o && versTexte(o);
  }
}
const D = new Date(2026, 11, 16, 9); // heure de l'appareil
async function deux() {
  const d = new FauxDepot();
  const a = new FauxLocal();
  const b = new FauxLocal();
  a.mettre('n.md', 'un\ndeux\ntrois\nquatre\ncinq');
  await synchroniser(a, d, 'PC', D);
  await synchroniser(b, d, 'iPhone', D);
  return { d, a, b };
}

describe('synchro', () => {
  it('fusionne deux passages différents', async () => {
    const { d, a, b } = await deux();
    a.mettre('n.md', 'UN\ndeux\ntrois\nquatre\ncinq');
    b.mettre('n.md', 'un\ndeux\ntrois\nquatre\nCINQ');
    await synchroniser(a, d, 'PC', D);
    const r = await synchroniser(b, d, 'iPhone', D);
    await synchroniser(a, d, 'PC', D);
    expect(r.conflits).toEqual([]);
    expect(a.texte('n.md')).toBe('UN\ndeux\ntrois\nquatre\nCINQ');
    expect(b.texte('n.md')).toBe(a.texte('n.md'));
  });
  it('garde les deux versions du même passage', async () => {
    const { d, a, b } = await deux();
    a.mettre('n.md', 'A');
    b.mettre('n.md', 'B');
    await synchroniser(a, d, 'PC', D);
    const r = await synchroniser(b, d, 'iPhone', D);
    await synchroniser(a, d, 'PC', D);
    expect(r.conflits).toEqual(['n (conflit, iPhone, 2026-12-16 0900).md']);
    for (const x of [a, b]) {
      expect(x.texte('n.md')).toBe('A');
      expect(x.texte(r.conflits[0]!)).toBe('B');
    }
  });
  it('préfère la modification à la suppression, dans les deux sens', async () => {
    const { d, a, b } = await deux();
    a.f.delete('n.md');
    b.mettre('n.md', 'B');
    await synchroniser(a, d, 'PC', D);
    await synchroniser(b, d, 'iPhone', D);
    await synchroniser(a, d, 'PC', D);
    expect(a.texte('n.md')).toBe('B');
    b.f.delete('n.md');
    a.mettre('n.md', 'A');
    await synchroniser(a, d, 'PC', D);
    await synchroniser(b, d, 'iPhone', D);
    expect(b.texte('n.md')).toBe('A');
  });
  it('transmet une suppression', async () => {
    const { d, a, b } = await deux();
    a.f.delete('n.md');
    await synchroniser(a, d, 'PC', D);
    await synchroniser(b, d, 'iPhone', D);
    expect(b.f.size).toBe(0);
  });
  it('recommence si le dépôt avance pendant l’envoi', async () => {
    const { d, a, b } = await deux();
    a.mettre('a.md', 'A');
    b.mettre('b.md', 'B');
    d.avantPousser = async () => {
      await synchroniser(b, d, 'iPhone', D);
    };
    await synchroniser(a, d, 'PC', D);
    expect(d.chemins()).toEqual(['a.md', 'b.md', 'n.md']);
  });
  it('ne perd pas une frappe faite pendant la réception', async () => {
    const { d, a, b } = await deux();
    a.mettre('n.md', 'UN\ndeux\ntrois\nquatre\ncinq');
    await synchroniser(a, d, 'PC', D);
    b.avantEcrire = () => b.mettre('n.md', 'un\ndeux\ntrois\nquatre\nfrappe');
    await synchroniser(b, d, 'iPhone', D);
    expect(b.texte('n.md')).toContain('frappe');
    await synchroniser(b, d, 'iPhone', D);
    expect(b.texte('n.md')).toBe('UN\ndeux\ntrois\nquatre\nfrappe');
  });
  it('ignore .obsidian et .trash', async () => {
    const { d, a } = await deux();
    a.mettre('.trash/x.md', 'x');
    a.mettre('.obsidian/app.json', '{}');
    await synchroniser(a, d, 'PC', D);
    expect(d.chemins()).toEqual(['n.md']);
  });
  it('refuse de fusionner un vrai conflit', () => {
    expect(fusionner('a', 'b', 'c')).toBeNull();
    expect(fusionner('b', 'b', 'c')).toBe('c');
  });
  it('converge sans perdre une seule ligne écrite (tirages au hasard)', async () => {
    const op = fc.record({
      qui: fc.constantFrom(0 as const, 1 as const),
      quoi: fc.constantFrom('fin', 'debut', 'synchro', 'synchro'),
      f: fc.constantFrom('x.md', 'y.md', 'z.md'),
    });
    await fc.assert(
      fc.asyncProperty(fc.array(op, { minLength: 4, maxLength: 30 }), async (ops) => {
        const d = new FauxDepot();
        const l = [new FauxLocal(), new FauxLocal()] as const;
        const ecrites: string[] = [];
        for (const o of ops) {
          const x = l[o.qui];
          if (o.quoi === 'synchro') await synchroniser(x, d, `A${o.qui}`, D);
          else {
            const m = `<${ecrites.length}>`;
            ecrites.push(m);
            const t = x.texte(o.f) ?? 'l1\nl2\nl3';
            x.mettre(o.f, o.quoi === 'fin' ? `${t}\n${m}` : `${m}\n${t}`);
          }
        }
        for (let i = 0; i < 3; i++) for (const k of [0, 1] as const) await synchroniser(l[k], d, `A${k}`, D);
        const etat = (x: FauxLocal) => JSON.stringify([...x.f].map(([k, v]) => [k, versTexte(v)]).sort());
        expect(etat(l[0])).toBe(etat(l[1]));
        for (const m of ecrites) expect(etat(l[0])).toContain(m);
      }),
      { numRuns: 300 },
    );
  }, 120_000); // 300 tirages : très lents sur un poste chargé
});
