// Faux GitHub et fausses IA, en mémoire : l'application exécute son vrai code de synchro et d'appel.
import { createHash } from 'node:crypto';
import { expect, type BrowserContext, type Page, type Route } from '@playwright/test';

const sha = (b: Buffer) => createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex');

export class FauxGitHub {
  blobs = new Map<string, Buffer>();
  arbres = new Map<string, Map<string, string>>();
  commits = new Map<string, string>();
  tete = 'c0';
  n = 0;
  jetons: string[] = [];
  /** Dépôts que la clé ouvre. */
  depots = [{ full_name: 'moi/notes', private: true }];
  /** Un dépôt tout juste créé n'a aucune branche. */
  vide = false;
  /** Autres dépôts du compte, par nom. */
  autres = new Map<string, FauxGitHub>();
  /** Connexion par code : jetons valables, dépôts ouverts à Cortex, réponses du relais. */
  valides = new Set(['bon-jeton']);
  ouverts: { full_name: string; private: boolean }[] = [];
  relais: { method: string; chemin: string; corps: Record<string, string> }[] = [];
  /** Réponses successives à « /jeton » ; la dernière sert ensuite toujours. */
  reponses: Record<string, unknown>[] = [{ error: 'authorization_pending' }];
  recits = new Map<string, { message: string; date: string }>([['c0', { message: 'départ', date: '2026-12-01T00:00:00Z' }]]);
  constructor(fichiers: Record<string, string>) {
    const a = new Map(Object.entries(fichiers).map(([c, t]) => [c, this.blob(Buffer.from(t))]));
    this.arbres.set('a0', a);
    this.commits.set('c0', 'a0');
  }
  blob(b: Buffer): string {
    const s = sha(b);
    this.blobs.set(s, b);
    return s;
  }
  fichiers = () => Object.fromEntries([...this.arbres.get(this.commits.get(this.tete)!)!].map(([c, s]) => [c, this.blobs.get(s)!.toString()]));
  async brancher(ctx: BrowserContext): Promise<void> {
    await ctx.route('https://api.github.com/**', (r) => this.repondre(r));
  }
  async repondre(r: Route, racine: FauxGitHub = this): Promise<void> {
    {
      const q = r.request();
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
      if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
      const json = (v: unknown, status = 200) => r.fulfill({ status, headers: cors, json: v });
      this.jetons.push(q.headers()['authorization'] ?? '');
      if (!racine.valides.has((q.headers()['authorization'] ?? '').replace('Bearer ', ''))) return json({}, 401);
      const u = new URL(q.url());
      const nom = /^\/repos\/([^/]+\/[^/]+)/.exec(u.pathname)?.[1] ?? '';
      if (this.autres.has(nom)) return this.autres.get(nom)!.repondre(r, racine);
      if (racine !== this) u.pathname = u.pathname.replace(nom, 'moi/notes');
      if (u.pathname === '/user') return json({ login: 'moi', id: 42 });
      if (u.pathname === '/user/installations') return json({ installations: this.ouverts.length ? [{ id: 7 }] : [] });
      if (u.pathname === '/user/installations/7/repositories') return json({ repositories: this.ouverts.map((x) => ({ ...x, pushed_at: '2026-12-15T00:00:00Z', permissions: { push: true } })) });
      const p = u.pathname.replace('/repos/moi/notes/git', '');
      const corps = q.postData() ? JSON.parse(q.postData()!) : {};
      if (p === '/user/repos') return json(this.depots);
      if (p === '/repos/moi/notes') return json({ default_branch: 'main' });
      if (p === '/repos/moi/notes/contents/README.md' && q.method() === 'PUT') {
        this.vide = false;
        this.arbres.get('a0')!.set('README.md', this.blob(Buffer.from(corps.content, 'base64')));
        return json({}, 201);
      }
      if (p === '/repos/moi/notes/commits') {
        const [chemin, page, taille] = [u.searchParams.get('path')!, Number(u.searchParams.get('page') ?? 1), Number(u.searchParams.get('per_page') ?? 30)];
        const l: string[] = [];
        for (let c: string | undefined = u.searchParams.get('sha')?.startsWith('c') ? u.searchParams.get('sha')! : this.tete; c; c = this.parents.get(c)) {
          const [ici, avant] = [this.arbres.get(this.commits.get(c)!)!.get(chemin), this.parents.has(c) ? this.arbres.get(this.commits.get(this.parents.get(c)!)!)!.get(chemin) : undefined];
          if (ici !== avant) l.push(c);
        }
        return json(l.slice((page - 1) * taille, page * taille).map((s) => ({ sha: s, commit: { message: this.recits.get(s)!.message, committer: { date: this.recits.get(s)!.date }, author: { date: this.recits.get(s)!.date } } })));
      }
      if (p.startsWith('/repos/moi/notes/commits/')) return json({ files: [] });
      if (p.startsWith('/repos/moi/notes/contents/')) {
        const s = this.arbres.get(this.commits.get(u.searchParams.get('ref') ?? this.tete)!)!.get(decodeURIComponent(p.slice(26)));
        return s ? r.fulfill({ headers: cors, body: this.blobs.get(s)! }) : json({}, 404);
      }
      if (this.vide) return json({ message: 'Git Repository is empty.' }, 409);
      if (p === '/ref/heads/main') return json({ object: { sha: this.tete } });
      if (q.method() === 'GET' && p.startsWith('/trees/')) return json({ truncated: false, tree: [...this.arbres.get(this.commits.get(p.slice(7))!)!].map(([path, s]) => ({ path, type: 'blob', mode: '100644', sha: s })) });
      if (q.method() === 'GET') return r.fulfill({ headers: cors, body: this.blobs.get(p.slice(7))! });
      if (p === '/blobs') return json({ sha: this.blob(Buffer.from(corps.content, 'base64')) });
      if (p === '/trees') {
        const a = new Map(this.arbres.get(this.commits.get(corps.base_tree)!)!);
        for (const e of corps.tree) if (e.sha === null) a.delete(e.path); else a.set(e.path, e.sha ?? this.blob(Buffer.from(e.content)));
        this.arbres.set(`a${++this.n}`, a);
        return json({ sha: `a${this.n}` });
      }
      if (p === '/commits') {
        this.commits.set(`c${++this.n}`, corps.tree);
        this.parents.set(`c${this.n}`, corps.parents[0]);
        this.recits.set(`c${this.n}`, { message: corps.message, date: this.date });
        return json({ sha: `c${this.n}` });
      }
      if (q.method() === 'PATCH') {
        if (this.parents.get(corps.sha) !== this.tete) return json({}, 422);
        this.tete = corps.sha;
        return json({});
      }
      return json({}, 404);
    }
  }
  parents = new Map<string, string>();
  date = '2026-12-16T00:00:00Z';
}

/** Déclare l'application et branche un faux relais, qui répond comme GitHub. `pause` en secondes. */
export async function brancherConnexion(ctx: BrowserContext, g: FauxGitHub, pause = 0.2): Promise<void> {
  await ctx.route('**/connexion.json', (r) => r.fulfill({ json: { application: 'cortex-essai', client: 'Iv23essai', relais: 'https://essai.workers.dev' } }));
  await ctx.route('https://github.com/**', (r) => r.fulfill({ contentType: 'text/html', body: '<title>GitHub</title>' }));
  await ctx.route('https://essai.workers.dev/**', (r) => {
    const q = r.request();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const chemin = new URL(q.url()).pathname;
    g.relais.push({ method: q.method(), chemin, corps: JSON.parse(q.postData() || '{}') });
    if (chemin === '/code') return r.fulfill({ headers: cors, json: { device_code: 'appareil-1234567890', user_code: 'WDJB-MJHT', expires_in: 900, interval: pause } });
    return r.fulfill({ headers: cors, json: g.reponses.length > 1 ? g.reponses.shift() : g.reponses[0] });
  });
}
export const jetonNeuf = (g: FauxGitHub, jeton: string, duree = 28_800) => (g.valides.add(jeton), { access_token: jeton, expires_in: duree, refresh_token: `suite-${jeton}`, refresh_token_expires_in: 15_897_600, token_type: 'bearer' });

export const COFFRE = {
  'AGENTS.md': '# Règles\n\nRéponses courtes.\n',
  '10 INBOX/Idée banc.md': '---\ntype: note\n---\n# Idée banc\n\nUn banc le long de la rambarde.\n',
  '20 RESOURCES/Bois.md': '# Bois\n\n- **Kwila** : résiste aux termites\n\nVoir [[Huiler]] et [[Absente]].\n\n<script>window.pirate=1</script>\n\n![x](https://exemple.invalid/a.png)\n',
  '20 RESOURCES/Huiler.md': '# Huiler\n\nUne fois par an.\n',
  '30 PROJECTS/Terrasse.md': '---\ntype: projet\nclient: "[[Bois]]"\n---\n# Terrasse\r\n\n## Tâches\n\n- [ ] Commander les lames [due:: 2026-12-18]\n- [ ] Arroser [due:: 2026-12-16] [repeat:: every 2 days]\n- [x] Choisir\n\nLe bois : [[Bois|choisi ici]]. #maison\n'.replace('\r', ''),
  '.obsidian/app.json': '{}',
};

/** Le même coffre, avec fiches, modèles et notes liées, pour les vues et la navigation. */
export const COFFRE_BASE = {
  ...COFFRE,
  '00 SYSTEM/Templates/Projet.md': '---\ntype: projet\nstatut_projet: backlog\nclient:\necheance:\nlivrables: []\ncreated:\nupdated:\n---\n# {{title}}\n\n## Objectif\n\n## Tâches\n\n- [ ] \n',
  '00 SYSTEM/Templates/Client.md': '---\ntype: client\nstatut_client: prospect\nprochaine_action:\n---\n# {{title}}\n\n## Contacts\n',
  '00 SYSTEM/Templates/Daily.md': '---\ntype: journal\nperiode: daily\ncreated: {{date}}\n---\n# {{title}}\n\n## Échéances\n\n## Notes\n',
  '30 PROJECTS/Atelier photo.md': '---\ntype: projet\nstatut_projet: todo\nclient: "[[Agence Lumio]]"\necheance: 2026-12-28\nlivrables: [Support, Quiz]\nupdated: 2026-12-01\n---\n# Atelier photo\n\n## Objectif\n\nApprendre le détourage avec [[Huiler]].\n\n## Matériel\n\n| Outil | Nombre |\n| --- | --- |\n| Appareil | 4 |\n\nFin du texte.\n',
  '30 PROJECTS/Site vitrine.md': '---\ntype: projet\nstatut_projet: in-progress\nclient: "[[Reseau Oriel]]"\necheance: 2027-01-11\n---\n# Site vitrine\n\nRefaire la page d’accueil.\n',
  '50 CLIENTS/Agence Lumio/Agence Lumio.md': '---\ntype: client\nstatut_client: client\nprochaine_action: 2026-12-20\n---\n# Agence Lumio\n',
  '50 CLIENTS/Reseau Oriel/Reseau Oriel.md': '---\ntype: client\nstatut_client: prospect\n---\n# Reseau Oriel\n',
  '80 ARCHIVES/Vieux.md': '# Vieux\n',
  '90 JOURNAL/91 Daily/2026-12-15.md': '---\ntype: journal\n---\n# 2026-12-15\n',
};

export async function ouvrir(page: Page, hash = '', reglages: object = {}, connexion = false): Promise<void> {
  // Sans réglage contraire, l'application GitHub n'est pas déclarée : seule la clé d'accès est proposée.
  if (!connexion) await page.context().route('**/connexion.json', (r) => r.fulfill({ json: { application: '', client: '', relais: '' } }));
  await page.clock.setFixedTime(new Date('2026-12-16T09:12:00+11:00'));
  await page.addInitScript((r) => {
    if (!localStorage.getItem('cortex:reglages')) localStorage.setItem('cortex:reglages', JSON.stringify(r));
    if (globalThis.speechSynthesis) speechSynthesis.speak = () => {};
    HTMLMediaElement.prototype.play = async () => {};
  }, reglages);
  await page.goto(`./${hash}`);
  await expect(page.locator('h1, h2').filter({ visible: true }).first()).toBeVisible();
}
/** Relie l'appareil au faux dépôt par les réglages, comme un utilisateur. */
export async function relier(page: Page, appareil: string): Promise<void> {
  await ouvrir(page, '#reglages/notes');
  await page.getByLabel('Nom de cet appareil').fill(appareil);
  await page.getByText('J’ai déjà un dépôt et une clé').click();
  await page.getByLabel('Dépôt GitHub privé').fill('https://github.com/moi/notes');
  await page.getByLabel('Clé d’accès GitHub').fill('bon-jeton');
  await page.getByLabel('Clé d’accès GitHub').press('Enter');
  await expect(page.getByText(/Synchronisé à/).filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 });
}
export async function synchroniser(page: Page): Promise<void> {
  const avant = page.url();
  await page.evaluate(() => (location.hash = 'reglages/notes'));
  await Promise.all([page.waitForResponse(/\/git\/ref\/heads/), page.getByRole('button', { name: 'Synchroniser', exact: true }).click()]);
  await expect(page.getByRole('button', { name: 'Synchroniser', exact: true })).toBeEnabled();
  await page.evaluate((h) => (location.hash = h), new URL(avant).hash);
}
