import { cheminConflit, ignore } from './chemins.ts';
import { fusionner } from './fusion.ts';
import { empreinte, versOctets, versTexte } from './octets.ts';

/** Copie locale. `attendu` : empreinte vue avant d'écrire ('' = fichier absent) ; false si le fichier a changé entre-temps. */
export interface Local {
  empreintes(): Promise<Map<string, string>>;
  lire(chemin: string): Promise<Uint8Array | null>;
  ecrire(chemin: string, octets: Uint8Array, attendu: string): Promise<boolean>;
  supprimer(chemin: string, attendu: string): Promise<boolean>;
  /** Dernier état commun avec le dépôt : contenu des textes, simple empreinte pour les médias. */
  base(): Promise<{ commit: string; fichiers: Map<string, Uint8Array | string> }>;
  poserBase(chemin: string, octets: Uint8Array | null): Promise<void>;
  poserCommit(commit: string): Promise<void>;
}
export interface Depot {
  tete(): Promise<string>;
  arbre(commit: string): Promise<Map<string, string>>;
  blob(sha: string): Promise<Uint8Array>;
  /** null si le dépôt a avancé entre-temps : tout est alors à refaire. */
  pousser(parent: string, changements: Map<string, Uint8Array | null>, message: string): Promise<string | null>;
}
export interface Bilan {
  recus: number;
  envoyes: number;
  conflits: string[];
}

export async function synchroniser(local: Local, depot: Depot, appareil: string, maintenant = new Date()): Promise<Bilan> {
  for (let essai = 0; essai < 5; essai++) {
    const commit = await depot.tete();
    const base = await local.base();
    const shaBase = new Map<string, string>();
    for (const [c, o] of base.fichiers) shaBase.set(c, typeof o === 'string' ? o : await empreinte(o));
    const locaux = new Map([...(await local.empreintes())].filter(([c]) => !ignore(c)));
    const distants = commit === base.commit ? shaBase : new Map([...(await depot.arbre(commit))].filter(([c]) => !ignore(c)));
    const envoi = new Map<string, Uint8Array | null>();
    const ecritures: { chemin: string; octets: Uint8Array | null; attendu: string }[] = [];
    const acquis = new Map<string, Uint8Array | null>();
    const bilan: Bilan = { recus: 0, envoyes: 0, conflits: [] };
    const pris = (c: string) => locaux.has(c) || distants.has(c) || envoi.has(c);
    let bouge = false;

    for (const c of new Set([...shaBase.keys(), ...locaux.keys(), ...distants.keys()])) {
      const b = shaBase.get(c);
      const l = locaux.get(c);
      const d = distants.get(c);
      if (l === d) {
        if (b !== l) acquis.set(c, l ? await local.lire(c) : null);
        continue;
      }
      if (l === undefined && d === b) {
        envoi.set(c, null);
        continue;
      }
      if (l === b || l === undefined) {
        // Rien n'a changé ici, ou supprimé ici et modifié là-bas : la version du dépôt s'applique.
        ecritures.push({ chemin: c, octets: d ? await depot.blob(d) : null, attendu: l ?? '' });
        continue;
      }
      const ici = await local.lire(c);
      if (!ici || (await empreinte(ici)) !== l) {
        bouge = true;
        break;
      }
      if (d === b || d === undefined) {
        envoi.set(c, ici);
        continue;
      }
      const la = await depot.blob(d);
      const brut = base.fichiers.get(c);
      const origine = typeof brut === 'string' ? null : brut && versTexte(brut);
      const [ti, tl] = [versTexte(ici), versTexte(la)];
      const fusion = ti !== null && tl !== null && typeof origine === 'string' ? fusionner(ti, origine, tl) : null;
      if (fusion !== null) {
        const o = versOctets(fusion);
        if ((await empreinte(o)) !== d) envoi.set(c, o);
        ecritures.push({ chemin: c, octets: o, attendu: l });
      } else {
        const copie = cheminConflit(c, appareil, maintenant, pris);
        envoi.set(copie, ici);
        ecritures.push({ chemin: copie, octets: ici, attendu: '' }, { chemin: c, octets: la, attendu: l });
        bilan.conflits.push(copie);
      }
    }
    if (bouge) continue;

    let arrivee = commit;
    if (envoi.size) {
      const n = await depot.pousser(commit, envoi, `Cortex : ${envoi.size} fichier${envoi.size > 1 ? 's' : ''} depuis ${appareil}`);
      if (!n) continue;
      arrivee = n;
      bilan.envoyes = envoi.size;
    }
    // L'écriture locale vient après l'envoi. Un fichier modifié pendant le réseau est laissé tel quel :
    // sa base reste l'ancienne, et le tour suivant le fusionnera.
    for (const [c, o] of acquis) await local.poserBase(c, o);
    const aEcrire = new Set(ecritures.map((e) => e.chemin));
    for (const [c, o] of envoi) if (!aEcrire.has(c)) await local.poserBase(c, o);
    for (const e of ecritures) {
      const ok = e.octets ? await local.ecrire(e.chemin, e.octets, e.attendu) : await local.supprimer(e.chemin, e.attendu);
      if (ok) {
        await local.poserBase(e.chemin, e.octets);
        bilan.recus++;
      } else arrivee = ''; // relire l'arbre complet au prochain tour
    }
    await local.poserCommit(arrivee);
    return bilan;
  }
  throw new Error('Trop de modifications en même temps : nouvel essai au prochain passage.');
}
