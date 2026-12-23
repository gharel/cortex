import { base64, versTexte } from './octets.ts';
import type { Depot } from './synchro.ts';
import type { Passe, Suite } from './versions.ts';

export class ErreurGitHub extends Error {
  readonly statut: number;
  constructor(statut: number, message: string) {
    super(message);
    this.statut = statut;
  }
}
const MESSAGES: Record<number, string> = {
  401: 'GitHub refuse la clé : elle est fausse ou expirée.',
  403: 'GitHub refuse l’accès : il faut le droit « Contents : Read and write » sur ce dépôt.',
  404: 'Dépôt ou branche introuvable avec cet accès.',
  409: 'Le dépôt est vide : ajoute-lui un premier fichier (README) sur GitHub.',
  429: 'GitHub limite les requêtes : nouvel essai plus tard.',
};

export interface DepotGitHub extends Depot {
  histoire(chemin: string, suite: Suite | null): Promise<{ passes: Passe[]; suite: Suite | null }>;
  lirePasse(commit: string, chemin: string): Promise<Uint8Array | null>;
}
const entetes = (jeton: string, accepte = 'application/vnd.github+json') => ({ Authorization: `Bearer ${jeton}`, Accept: accepte, 'X-GitHub-Api-Version': '2022-11-28' });
/** Dépôts privés que cette clé ouvre, du plus récent au plus ancien. */
export async function depotsPrives(jeton: string, f: typeof fetch = (...a) => fetch(...a)): Promise<string[]> {
  const r = await f('https://api.github.com/user/repos?per_page=100&sort=created', { cache: 'no-store', headers: entetes(jeton) });
  if (!r.ok) throw new ErreurGitHub(r.status, MESSAGES[r.status] ?? `GitHub répond ${r.status}.`);
  return ((await r.json()) as { full_name: string; private: boolean }[]).filter((x) => x.private).map((x) => x.full_name);
}
/** Compte et dépôts privés ouverts à Cortex par une connexion, le plus récemment modifié d'abord. */
export interface Ouverts {
  compte: string;
  numero: number;
  depots: { nom: string; modifie: string }[];
  /** Des dépôts publics sont ouverts : Cortex ne les propose pas, tout le monde lirait les notes. */
  publics: boolean;
}
export async function depotsOuverts(jeton: string, f: typeof fetch = (...a) => fetch(...a)): Promise<Ouverts> {
  const lire = async <T>(u: string): Promise<T> => {
    const r = await f(`https://api.github.com${u}`, { cache: 'no-store', headers: entetes(jeton) });
    if (!r.ok) throw new ErreurGitHub(r.status, MESSAGES[r.status] ?? `GitHub répond ${r.status}.`);
    return r.json() as Promise<T>;
  };
  type Lu = { full_name: string; private: boolean; pushed_at: string | null; permissions?: { push?: boolean } };
  const [moi, { installations }] = await Promise.all([lire<{ login: string; id: number }>('/user'), lire<{ installations: { id: number }[] }>('/user/installations?per_page=100')]);
  const tous = (await Promise.all(installations.map(async (i) => (await lire<{ repositories: Lu[] }>(`/user/installations/${i.id}/repositories?per_page=100`)).repositories))).flat().filter((x) => x.permissions?.push !== false);
  const depots = tous.filter((x) => x.private).map((x) => ({ nom: x.full_name, modifie: x.pushed_at ?? '' })).sort((a, b) => b.modifie.localeCompare(a.modifie));
  return { compte: moi.login, numero: moi.id, depots, publics: tous.length > depots.length };
}
/** Rend la branche à utiliser. Un dépôt tout juste créé est vide : il reçoit un premier fichier. */
export async function preparerDepot(nom: string, jeton: string, f: typeof fetch = (...a) => fetch(...a)): Promise<string> {
  const base = `https://api.github.com/repos/${nom}`;
  const lire = async (u: string) => {
    const r = await f(u, { cache: 'no-store', headers: entetes(jeton) });
    if (!r.ok) throw new ErreurGitHub(r.status, MESSAGES[r.status] ?? `GitHub répond ${r.status}.`);
    return r.json() as Promise<{ default_branch: string }>;
  };
  const branche = (await lire(base)).default_branch || 'main';
  try {
    await lire(`${base}/git/ref/heads/${branche.split('/').map(encodeURIComponent).join('/')}`);
  } catch (e) {
    if (!(e instanceof ErreurGitHub) || (e.statut !== 409 && e.statut !== 404)) throw e;
    const texte = '# Mes notes\n\nNotes synchronisées par Cortex.\n';
    const r = await f(`${base}/contents/README.md`, { method: 'PUT', body: JSON.stringify({ message: 'Premier fichier', content: base64(new TextEncoder().encode(texte)) }), headers: { ...entetes(jeton), 'Content-Type': 'application/json' } });
    if (!r.ok) throw new ErreurGitHub(r.status, r.status === 403 ? MESSAGES[403]! : MESSAGES[409]!);
  }
  return branche;
}
const PAGES = 3;
const PAR_PAGE = 100;

export function depotGitHub(nom: string, jeton: string, branche: string, f: typeof fetch = (...a) => fetch(...a)): DepotGitHub {
  if (!/^[\w.-]+\/[\w.-]+$/.test(nom)) throw new ErreurGitHub(0, 'Le dépôt s’écrit « compte/nom ».');
  const ref = branche.split('/').map(encodeURIComponent).join('/');
  async function appel(chemin: string, corps?: unknown, method = 'POST', accepte = 'application/vnd.github+json'): Promise<Response> {
    const r = await f(`https://api.github.com/repos/${nom}${chemin}`, {
      cache: 'no-store',
      ...(corps ? { method, body: JSON.stringify(corps) } : {}),
      headers: {
        ...entetes(jeton, accepte),
        ...(corps ? { 'Content-Type': 'application/json' } : {}),
      },
    });
    if (!r.ok) throw new ErreurGitHub(r.status, MESSAGES[r.status] ?? `GitHub répond ${r.status}.`);
    return r;
  }
  const json = async <T>(chemin: string, corps?: unknown, method?: string) => (await appel(chemin, corps, method)).json() as Promise<T>;

  return {
    async tete() {
      return (await json<{ object: { sha: string } }>(`/git/ref/heads/${ref}`)).object.sha;
    },
    async arbre(commit) {
      const a = await json<{ truncated: boolean; tree: { path: string; type: string; mode: string; sha: string }[] }>(`/git/trees/${commit}?recursive=1`);
      if (a.truncated) throw new ErreurGitHub(0, 'Dépôt trop grand pour être lu d’un coup par GitHub.');
      return new Map(a.tree.filter((x) => x.type === 'blob' && x.mode !== '120000').map((x) => [x.path, x.sha]));
    },
    async blob(sha) {
      return new Uint8Array(await (await appel(`/git/blobs/${sha}`, undefined, 'GET', 'application/vnd.github.raw+json')).arrayBuffer());
    },
    async pousser(parent, changements, message) {
      const tree: object[] = [];
      for (const [path, o] of changements) {
        const entree = { path, mode: '100644', type: 'blob' };
        const t = o && versTexte(o);
        if (!o) tree.push({ ...entree, sha: null });
        else if (typeof t === 'string') tree.push({ ...entree, content: t });
        else tree.push({ ...entree, sha: (await json<{ sha: string }>('/git/blobs', { content: base64(o), encoding: 'base64' })).sha });
      }
      const arbre = await json<{ sha: string }>('/git/trees', { base_tree: parent, tree });
      const commit = await json<{ sha: string }>('/git/commits', { message, tree: arbre.sha, parents: [parent] });
      try {
        await json(`/git/refs/heads/${ref}`, { sha: commit.sha, force: false }, 'PATCH');
      } catch (e) {
        if (e instanceof ErreurGitHub && (e.statut === 422 || e.statut === 409)) return null;
        throw e;
      }
      return commit.sha;
    },
    async histoire(chemin, suite) {
      const passes: Passe[] = [];
      let ici: Suite | null = suite ?? { chemin, depuis: branche, page: 1 };
      for (let i = 0; ici && i < PAGES; i++) {
        const s: Suite = ici;
        const l = await json<{ sha: string; commit: { message: string; committer: { date: string } } }[]>(
          `/commits?${new URLSearchParams({ sha: s.depuis, path: s.chemin, per_page: String(PAR_PAGE), page: String(s.page) })}`,
        );
        passes.push(...l.map((x) => ({ commit: x.sha, quand: Date.parse(x.commit.committer.date), message: x.commit.message, chemin: s.chemin })));
        ici = null;
        if (l.length === PAR_PAGE) ici = { ...s, page: s.page + 1 };
        else if (l.length) {
          // Le plus ancien commit a pu renommer le fichier : son histoire continue sous l'ancien nom.
          const { files = [] } = await json<{ files?: { filename: string; status: string; previous_filename?: string }[] }>(`/commits/${l.at(-1)!.sha}`);
          const avant = files.find((x) => x.filename === s.chemin && x.status === 'renamed')?.previous_filename;
          if (avant) ici = { chemin: avant, depuis: `${l.at(-1)!.sha}^`, page: 1 };
        }
      }
      return { passes, suite: ici };
    },
    async lirePasse(commit, chemin) {
      try {
        return new Uint8Array(await (await appel(`/contents/${chemin.split('/').map(encodeURIComponent).join('/')}?ref=${commit}`, undefined, 'GET', 'application/vnd.github.raw+json')).arrayBuffer());
      } catch (e) {
        if (e instanceof ErreurGitHub && e.statut === 404) return null;
        throw e;
      }
    },
  };
}
