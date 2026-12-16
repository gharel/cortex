import { base64, versTexte } from './octets.ts';
import type { Depot } from './synchro.ts';

export class ErreurGitHub extends Error {
  readonly statut: number;
  constructor(statut: number, message: string) {
    super(message);
    this.statut = statut;
  }
}
const MESSAGES: Record<number, string> = {
  401: 'GitHub refuse la clé : elle est fausse ou expirée.',
  403: 'GitHub refuse l’accès : la clé doit avoir le droit « Contents : Read and write ».',
  404: 'Dépôt ou branche introuvable avec cette clé.',
  409: 'Le dépôt est vide : ajoute-lui un premier fichier (README) sur GitHub.',
  429: 'GitHub limite les requêtes : nouvel essai plus tard.',
};

export function depotGitHub(nom: string, jeton: string, branche: string, f: typeof fetch = (...a) => fetch(...a)): Depot {
  if (!/^[\w.-]+\/[\w.-]+$/.test(nom)) throw new ErreurGitHub(0, 'Le dépôt s’écrit « compte/nom ».');
  const ref = branche.split('/').map(encodeURIComponent).join('/');
  async function appel(chemin: string, corps?: unknown, method = 'POST', accepte = 'application/vnd.github+json'): Promise<Response> {
    const r = await f(`https://api.github.com/repos/${nom}${chemin}`, {
      cache: 'no-store',
      ...(corps ? { method, body: JSON.stringify(corps) } : {}),
      headers: {
        Authorization: `Bearer ${jeton}`,
        Accept: accepte,
        'X-GitHub-Api-Version': '2022-11-28',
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
  };
}
