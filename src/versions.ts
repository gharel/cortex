// Versions des notes : celles du dépôt, celles gardées sur cet appareil, et les versions nommées du coffre.
import { effect } from '@preact/signals';
import { Dexie, type Table } from 'dexie';
import { nomDe } from './coeur/chemins.ts';
import { finDeLigne, titrer } from './coeur/md.ts';
import { empreinte, versOctets, versTexte } from './coeur/octets.ts';
import { assembler, grouper, JOURS_GARDES, memePeriode, type Locale, type Nommee, type Passe, type Suite, type Version } from './coeur/versions.ts';
import { dater, memeNom, nomEcrit } from './coffre.ts';
import { direErreur, ecrireJson, ecrireNote, fichiers, lireJson, notes, ouvert, supprimer, surDeplacement, surEcriture, synchro } from './etat.ts';
import { pf } from './plateforme/index.ts';
import { reglages } from './reglages.ts';

const DOSSIER = '.cortex/versions';
class Base extends Dexie {
  locales!: Table<Locale, number, Omit<Locale, 'id'>>;
  /** Textes lus dans le dépôt : une version passée ne change jamais. */
  lus!: Table<{ cle: string; texte: string; quand: number }, string>;
  constructor() {
    super('cortex-versions');
    this.version(1).stores({ locales: '++id, [coffre+chemin], quand', lus: 'cle, quand' });
  }
}
const bd = new Base();
const coffre = () => ouvert.value ?? '';
const sha = (t: string) => empreinte(versOctets(t));

// ---------- Versions de cet appareil ----------
let file: Promise<unknown> = Promise.resolve();
const enFile = <T>(f: () => Promise<T>): Promise<T> => {
  const p = file.catch(() => {}).then(f);
  file = p;
  return p;
};
const derniere = async (chemin: string) => (await bd.locales.where('[coffre+chemin]').equals([coffre(), chemin]).sortBy('quand')).at(-1);
/** Garde l'état écrit. Une période d'écriture ne fait qu'une version, que chaque enregistrement met à jour. */
const noter = (chemin: string, avant: string | null, apres: string) =>
  enFile(async () => {
    const quand = Date.now();
    const commun = { coffre: coffre(), chemin, origine: chemin, debut: quand, quand, appareil: reglages.value.appareil, scellee: false };
    let d = await derniere(chemin);
    if (avant !== null) {
      const s = await sha(avant);
      // Écrite avant les versions, ou par un autre outil : cet état serait perdu.
      if (d?.sha !== s) {
        await bd.locales.add({ ...commun, debut: quand - 1, quand: quand - 1, sha: s, texte: avant, appareil: '', scellee: true });
        d = undefined;
      }
    }
    const v = { sha: await sha(apres), texte: apres, quand };
    if (d && !d.scellee && memePeriode(d.debut, d.quand, quand)) await bd.locales.update(d.id, v);
    else await bd.locales.add({ ...commun, ...v });
  });
// Un stockage plein ou bloqué n'empêche pas d'écrire la note.
surEcriture.add((chemin, avant, apres) => void noter(chemin, avant, apres).catch(() => {}));

/** Garde l'état actuel tel quel, avant une restauration ou un changement de l'assistant. */
export const prendre = (chemin: string): Promise<void> =>
  enFile(async () => {
    const n = notes.value.get(chemin);
    if (!n) return;
    const d = await derniere(chemin);
    const quand = Date.now();
    if (d?.sha === n.sha) await bd.locales.update(d.id, { scellee: true });
    else await bd.locales.add({ coffre: coffre(), chemin, origine: chemin, debut: quand, quand, appareil: reglages.value.appareil, sha: n.sha, texte: n.texte, scellee: true });
  }).catch(() => {});

surDeplacement.add((de, vers) => {
  if (!vers) return;
  void enFile(() => bd.locales.where('[coffre+chemin]').equals([coffre(), de]).modify({ chemin: vers })).catch(() => {});
  void (async () => {
    for (const n of await nommees()) if (n.chemin === de) await ecrireJson(`${DOSSIER}/${n.id}.json`, { ...n, chemin: vers });
  })().catch(direErreur);
});
void (async () => {
  const limite = Date.now() - JOURS_GARDES * 864e5;
  await bd.locales.where('quand').below(limite).delete();
  await bd.lus.where('quand').below(limite).delete();
})().catch(() => {});

// ---------- Versions nommées ----------
const enMemoire = new Map<string, { marque: string; n: Nommee | null }>();
async function nommees(): Promise<Nommee[]> {
  const r: Nommee[] = [];
  for (const [c, marque] of fichiers.value) {
    if (!c.startsWith(`${DOSSIER}/`)) continue;
    let x = enMemoire.get(c);
    if (x?.marque !== marque) {
      const n = await lireJson<Nommee>(c);
      const bon = n && typeof n.nom === 'string' && typeof n.chemin === 'string' && typeof n.texte === 'string' && typeof n.quand === 'number';
      enMemoire.set(c, (x = { marque, n: bon ? { ...n, id: c.slice(DOSSIER.length + 1, -5), de: String(n.de ?? ''), sha: String(n.sha ?? ''), appareil: String(n.appareil ?? ''), origine: String(n.origine ?? n.chemin) } : null }));
    }
    if (x.n) r.push(x.n);
  }
  return r;
}
/** Marque des versions nommées : change quand l'une d'elles change. */
export const marqueNommees = (): string => [...fichiers.value].filter(([c]) => c.startsWith(`${DOSSIER}/`)).join();

/** Donne un nom à une version, ou à l'état actuel de la note. Un nom vide retire celui qu'elle a. */
export async function nommer(chemin: string, v: Version | null, nom: string): Promise<void> {
  const f = v?.fichier;
  if (!nom) return void (f && (await supprimer(`${DOSSIER}/${f}.json`)));
  const texte = v ? await texteDe(v) : notes.value.get(chemin)?.texte;
  if (texte === undefined || texte === null) throw new Error('Cette version n’est plus lisible.');
  const id = f ?? `${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}-${crypto.randomUUID().slice(0, 8)}`;
  const n: Omit<Nommee, 'id'> = { de: v?.id ?? '', chemin, origine: v?.chemin ?? chemin, nom, quand: v?.quand ?? Date.now(), sha: await sha(texte), appareil: v ? v.appareil : reglages.value.appareil, texte };
  await ecrireJson(`${DOSSIER}/${id}.json`, n);
}

// ---------- Liste ----------
export interface Liste {
  versions: Version[];
  /** Suite de l'historique du dépôt, s'il y en a une. */
  suite: Suite | null;
  /** Le dépôt n'a pas répondu : seules les versions de cet appareil sont là. */
  coupe: boolean;
}
const passees = new Map<string, { passes: Passe[]; suite: Suite | null }>();
// Une synchro finie a pu ajouter des commits.
effect(() => void (synchro.value.quand && passees.clear()));
export async function lister(chemin: string, plus = false): Promise<Liste> {
  const cle = `${coffre()}|${chemin}`;
  let depot = passees.get(cle);
  let coupe = false;
  try {
    if (!depot || (plus && depot.suite)) {
      const h = await pf.histoire(chemin, depot?.suite ?? null);
      if (h) {
        const deja = new Set(depot?.passes.map((p) => p.commit));
        passees.set(cle, (depot = { passes: [...(depot?.passes ?? []), ...h.passes.filter((p) => !deja.has(p.commit))], suite: h.suite }));
      }
    }
  } catch {
    coupe = true;
  }
  await enFile(async () => {});
  const locales = await bd.locales.where('[coffre+chemin]').equals([coffre(), chemin]).toArray().catch(() => [] as Locale[]);
  const chemins = new Set([chemin, ...(depot?.passes.map((p) => p.chemin) ?? [])]);
  const vides = !depot?.passes.length;
  return { versions: assembler(vides ? null : grouper(depot!.passes), locales, (await nommees()).filter((n) => chemins.has(n.chemin))), suite: depot?.suite ?? null, coupe };
}
/** Texte d'une version ; null si la note n'existait pas à ce moment-là. */
export async function texteDe(v: Version): Promise<string | null> {
  if (v.texte !== undefined) return v.texte;
  const p = v.passe!;
  const cle = `${p.commit}:${p.chemin}`;
  const deja = await bd.lus.get(cle).catch(() => undefined);
  if (deja) return deja.texte;
  const o = await pf.lirePasse(p.commit, p.chemin);
  const texte = o && versTexte(o);
  if (typeof texte === 'string') await bd.lus.put({ cle, texte, quand: Date.now() }).catch(() => {});
  return texte;
}
/** Remet la note comme elle était. L'état d'avant reste dans les versions. Rend de quoi revenir. */
export async function restaurerVersion(chemin: string, texte: string): Promise<() => Promise<void>> {
  const n = notes.value.get(chemin);
  if (!n) throw new Error('Cette note n’existe plus.');
  await prendre(chemin);
  const ecrit = await ecrireNote(chemin, texte, n.texte);
  return async () => void (await ecrireNote(chemin, n.texte, ecrit));
}
/** Texte d'une version, prêt à redevenir celui de la note : titre et fins de ligne d'aujourd'hui. */
export function remettre(v: Version, texte: string, chemin: string): string {
  const ici = notes.value.get(chemin)?.texte ?? '';
  const t = memeNom(chemin)(nomDe(v.chemin)) ? texte : titrer(texte, memeNom(v.chemin), nomEcrit(notes.value.get(chemin)!), false);
  const unix = t.replace(/\r\n/g, '\n');
  return dater(!/\n/.test(ici) ? t : finDeLigne(ici) === '\r\n' ? unix.replace(/\n/g, '\r\n') : unix);
}
