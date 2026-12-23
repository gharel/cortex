import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Teinte } from '../coeur/teintes.ts';
import { valeur } from '../coeur/vues.ts';
import { nomDeChemin } from '../coffre.ts';
import { chemins, estModele, liens, notes } from '../etat.ts';
import { Icone, ouvrirNote, petit, suivre } from './commun.tsx';

interface Point {
  x: number;
  y: number;
}
/** Placement par forces. Les grands graphes ne comparent que les points voisins, rangés dans une grille. */
function placer(n: number, aretes: [number, number][], l: number, h: number): Point[] {
  const grand = n > 300;
  const g = grand ? Math.sqrt(n / 60) : 1;
  const [L, H] = [l * g, h * g];
  const p = Array.from({ length: n }, (_, i) => {
    const r = Math.sqrt((i + 1) / n) * Math.min(L, H) * 0.45;
    return { x: L / 2 + Math.cos(i * 2.4) * r, y: H / 2 + Math.sin(i * 2.4) * r };
  });
  const ecarter = (a: Point, b: Point) => {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    const f = 180 / (dx * dx + dy * dy + 1);
    a.x += dx * f;
    a.y += dy * f;
    b.x -= dx * f;
    b.y -= dy * f;
  };
  const passes = grand ? Math.max(40, Math.round(90_000 / n)) : 400;
  const PAS = 90;
  for (let k = 0; k < passes; k++) {
    if (!grand) for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) ecarter(p[i]!, p[j]!);
    else {
      const cases = new Map<number, number[]>();
      const de = (x: number, y: number) => Math.floor(x / PAS) * 100_003 + Math.floor(y / PAS);
      p.forEach((q, i) => {
        const c = de(q.x, q.y);
        if (cases.has(c)) cases.get(c)!.push(i);
        else cases.set(c, [i]);
      });
      p.forEach((q, i) => {
        const c = de(q.x, q.y);
        for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) for (const j of cases.get(c + dx * 100_003 + dy) ?? []) if (j > i) ecarter(q, p[j]!);
      });
    }
    for (const [i, j] of aretes) {
      const [a, b] = [p[i]!, p[j]!];
      const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const f = ((d - 110) / d) * 0.04;
      const [dx, dy] = [(b.x - a.x) * f, (b.y - a.y) * f];
      a.x += dx;
      a.y += dy;
      b.x -= dx;
      b.y -= dy;
    }
    for (const q of p) {
      q.x += (L / 2 - q.x) * 0.006;
      q.y += (H / 2 - q.y) * 0.006;
    }
  }
  return p;
}

// ---------- Formes ----------
type TypeG = Exclude<Teinte, 'fini'>;
const TYPES: [TypeG, string][] = [['projet', 'Projets'], ['client', 'Clients'], ['cr', 'Comptes rendus'], ['ressource', 'Ressources'], ['autre', 'Autres']];
const typeDe = (c: string): TypeG => {
  const n = notes.value.get(c);
  const t = n && valeur(n, 'type');
  return TYPES.some(([x]) => x === t) ? (t as TypeG) : 'autre';
};
/** Une forme et une couleur par type de note : la forme suffit à les distinguer. `u` : unités du dessin par pixel d'écran. */
function Forme({ type, x, y, r, u = 1 }: { type: TypeG; x: number; y: number; r: number; u?: number }) {
  const s = { 'stroke-width': 2 * u, 'data-t': type };
  if (type === 'projet') return <rect class="point" x={x - r * 0.9} y={y - r * 0.9} width={r * 1.8} height={r * 1.8} rx={r * 0.25} {...s} />;
  if (type === 'client') return <path class="point" d={`M${x} ${y - r * 1.3}L${x + r * 1.3} ${y}L${x} ${y + r * 1.3}L${x - r * 1.3} ${y}Z`} {...s} />;
  if (type === 'cr') return <path class="point" d={`M${x} ${y - r * 1.2}L${x + r * 1.2} ${y + r}H${x - r * 1.2}Z`} {...s} />;
  return <circle class={`point${type === 'ressource' ? ' creux' : ''}`} cx={x} cy={y} r={type === 'ressource' ? r * 0.9 : r} {...s} />;
}
/** Nom sur deux lignes au plus, coupé entre deux mots quand c'est possible. */
export function deuxLignes(t: string, max: number): string[] {
  if (t.length <= max) return [t];
  const k = t.lastIndexOf(' ', max);
  const a = t.slice(0, k > max / 3 ? k : max);
  const b = t.slice(a.length).trim();
  return [a, b.length > max ? `${b.slice(0, max - 1).trimEnd()}…` : b];
}

const LARGE = 248;
const HAUT = 200;
/** Liens directs d'une note, en étoile autour d'elle. */
export function Autour({ chemin }: { chemin: string }) {
  const l = [...new Set(liens.value.flatMap(([a, b]) => (a === chemin ? [b] : b === chemin ? [a] : [])))];
  if (!l.length) return <p class="att">Aucun lien pour l’instant. Tape [[ dans le texte pour en créer un.</p>;
  const vus = l.slice(0, 8);
  const court = (c: string, m = 16) => { const n = nomDeChemin(c); return n.length > m ? `${n.slice(0, m - 1).trimEnd()}…` : n; };
  const place = (i: number): Point => ({ x: LARGE / 2 + Math.cos((i * 2 * Math.PI) / vus.length - 1.2) * LARGE * 0.32, y: HAUT / 2 - 8 + Math.sin((i * 2 * Math.PI) / vus.length - 1.2) * HAUT * 0.36 });
  return (
    <>
      <svg class="graphe" viewBox={`0 0 ${LARGE} ${HAUT}`} role="group" aria-label="Liens de cette note">
        {vus.map((c, i) => <line key={c} x1={LARGE / 2} y1={HAUT / 2 - 8} x2={place(i).x} y2={place(i).y} />)}
        <Forme type={typeDe(chemin)} x={LARGE / 2} y={HAUT / 2 - 8} r={9} />
        {vus.map((c, i) => (
          <g key={c} tabIndex={0} role="link" aria-label={nomDeChemin(c)} data-lien={c} onClick={(e) => suivre(e, c)} onKeyDown={(e) => void (e.key === 'Enter' && ouvrirNote(c))}>
            <circle class="zone" cx={place(i).x} cy={place(i).y} r="20" />
            <Forme type={typeDe(c)} x={place(i).x} y={place(i).y} r={6} />
            <text aria-hidden="true" x={Math.min(LARGE - 56, Math.max(56, place(i).x))} y={place(i).y + (place(i).y < HAUT / 2 - 12 ? -11 : 19)}>{court(c)}</text>
          </g>
        ))}
      </svg>
      {l.length > vus.length && <button type="button" class="lien att" onClick={() => void (location.hash = `graphe/${encodeURIComponent(chemin)}`)}>{`Voir les ${l.length} liens dans le graphe`}</button>}
    </>
  );
}

const LOT = 300;
/** Largeur de la colonne « Agrandir, Réduire, Tout voir ». */
const BOUTONS = 64;
export function Graphe({ choisie: foyer }: { choisie: string | undefined }) {
  const [isolees, poserIsolees] = useState(false);
  const [masques, poserMasques] = useState<ReadonlySet<TypeG>>(new Set());
  const [dossier, poserDossier] = useState('');
  const etroit = petit.value;
  const viser = (c: string | null) => void (location.hash = c ? `graphe/${encodeURIComponent(c)}` : 'graphe');
  const voisines = new Set(foyer ? [foyer, ...liens.value.flatMap(([a, b]) => (a === foyer ? [b] : b === foyer ? [a] : []))] : []);
  const loin = (c: string) => Boolean(foyer) && !voisines.has(c);
  const g = useMemo(() => {
    const montree = (c: string) => !masques.has(typeDe(c)) && (!dossier || c.startsWith(`${dossier}/`));
    const toutes = [...new Map(liens.value.map(([a, b]) => [a < b ? `${a}|${b}` : `${b}|${a}`, [a, b] as const])).values()];
    const reliees = new Set(toutes.flat());
    const uniques = toutes.filter(([a, b]) => montree(a) && montree(b));
    const degre = new Map<string, number>();
    uniques.flat().forEach((c) => degre.set(c, (degre.get(c) ?? 0) + 1));
    // Les plus reliées d'abord : ce sont elles qu'un grand graphe montre en premier.
    const candidates = chemins.value.filter((c) => !estModele(c) && (isolees || reliees.has(c)));
    const noms = candidates.filter(montree);
    if (noms.length > LOT) noms.sort((a, b) => (degre.get(b) ?? 0) - (degre.get(a) ?? 0));
    const types = TYPES.filter(([t]) => candidates.some((c) => typeDe(c) === t));
    const dossiers = [...new Set(candidates.map((c) => c.split('/').slice(0, -1)[0] ?? ''))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }));
    const rang = new Map(noms.map((c, i) => [c, i]));
    const aretes = uniques.map(([a, b]) => [rang.get(a)!, rang.get(b)!] as [number, number]);
    const p = placer(noms.length, aretes, etroit ? 400 : 900, 560);
    const xs = p.map((q) => q.x);
    const ys = p.map((q) => q.y);
    const bords = (v: number[], milieu: number) => (v.length ? [Math.min(...v), Math.max(...v)] : [milieu, milieu]) as [number, number];
    const [[gauche, droite], [haut, bas]] = [bords(xs, 400), bords(ys, 280)];
    const [x, y] = [gauche - 90, haut - 70];
    return { noms, types, dossiers, aretes, p, degre, type: noms.map(typeDe), vue: { x, y, l: droite + 90 - x, h: bas + 80 - y } };
  }, [liens.value, chemins.value, isolees, etroit, masques, dossier]);
  // Un grand graphe se dessine en plusieurs images : l'écran répond tout de suite.
  const [dessines, poserDessines] = useState(LOT);
  useLayoutEffect(() => poserDessines(LOT), [g]);
  useEffect(() => {
    if (dessines >= g.noms.length) return;
    const r = requestAnimationFrame(() => poserDessines(dessines + LOT));
    return () => cancelAnimationFrame(r);
  }, [dessines, g]);
  const [choisie, poserVue] = useState<typeof g.vue | null>(null);
  const [cadre, poserCadre] = useState({ l: etroit ? 343 : 1000, h: 480 });
  /** Toutes les notes, sans rien sous la colonne des boutons, à droite. */
  const depart = useMemo(() => {
    const libre = Math.max(120, cadre.l - BOUTONS);
    const u = Math.max(g.vue.l / libre, g.vue.h / cadre.h);
    return { x: g.vue.x - (libre * u - g.vue.l) / 2, y: g.vue.y - (cadre.h * u - g.vue.h) / 2, l: cadre.l * u, h: cadre.h * u };
  }, [g, cadre]);
  const v = choisie ?? depart;
  const svg = useRef<SVGSVGElement>(null);
  const doigts = useRef(new Map<number, Point>());
  const glisse = useRef(false);

  const zoomer = (f: number, cx = 0.5, cy = 0.5) => {
    const l = Math.min(depart.l * 2, Math.max(120, v.l * f));
    const r = l / v.l;
    poserVue({ x: v.x + v.l * cx * (1 - r), y: v.y + v.h * cy * (1 - r), l, h: v.h * r });
  };
  const bouger = (e: PointerEvent) => {
    const avant = doigts.current.get(e.pointerId);
    if (!avant || !svg.current) return;
    const b = svg.current.getBoundingClientRect();
    const u = Math.max(v.l / b.width, v.h / b.height);
    const autres = [...doigts.current].filter(([id]) => id !== e.pointerId).map(([, p]) => p);
    const ici = { x: e.clientX, y: e.clientY };
    if (Math.hypot(ici.x - avant.x, ici.y - avant.y) < (glisse.current ? 0 : 4)) return;
    if (!glisse.current) svg.current.setPointerCapture(e.pointerId);
    glisse.current = true;
    doigts.current.set(e.pointerId, ici);
    const fixe = autres[0];
    if (fixe) {
      const r = Math.hypot(avant.x - fixe.x, avant.y - fixe.y) / (Math.hypot(ici.x - fixe.x, ici.y - fixe.y) || 1);
      zoomer(r, (fixe.x - b.left) / b.width, (fixe.y - b.top) / b.height);
    } else poserVue({ ...v, x: v.x - (ici.x - avant.x) * u, y: v.y - (ici.y - avant.y) * u });
  };
  const lacher = (e: PointerEvent) => {
    doigts.current.delete(e.pointerId);
    if (!doigts.current.size) setTimeout(() => (glisse.current = false));
  };
  useLayoutEffect(() => {
    const s = svg.current;
    if (!s) return;
    const o = new ResizeObserver(() => poserCadre({ l: s.clientWidth || 1, h: s.clientHeight || 1 }));
    o.observe(s);
    return () => o.disconnect();
  }, [g.noms.length > 0]);
  // Distance au point le plus proche : la zone à toucher ne déborde pas sur sa voisine.
  const ecarts = useMemo(() => g.p.map((a, i) => Math.sqrt(g.p.reduce((m, b, k) => (k === i ? m : Math.min(m, (a.x - b.x) ** 2 + (a.y - b.y) ** 2)), Infinity))), [g]);
  // Points et noms gardent la même taille à l'écran, quel que soit le zoom. Les notes les plus reliées sont nommées
  // d'abord ; un nom qui couvrirait un autre nom ou un point attend qu'on agrandisse, sauf pour les six principales.
  const u = Math.max(v.l / cadre.l, v.h / cadre.h);
  const rayon = (c: string) => (4 + Math.min(8, 1.3 * (g.degre.get(c) ?? 0))) * u * Math.min(1, Math.max(0.45, Math.sqrt(300 / (g.noms.length || 1))));
  const lignes = (c: string) => deuxLignes(nomDeChemin(c), etroit ? 15 : 22);
  const nommees = useMemo(() => {
    const pris: [number, number, number, number][] = [];
    /** Place du nom : dessous, ou dessus quand la place est prise ; jamais hors du cadre de départ. */
    const r = new Map<string, [number, number]>();
    const points = g.noms.map((c, i) => ({ i, x: g.p[i]!.x, y: g.p[i]!.y, r: rayon(c) }));
    const poids = (c: string) => (c === foyer ? 1e6 : (g.degre.get(c) ?? 0));
    const l = g.noms.map((_, k) => k).filter((i) => !foyer || voisines.has(g.noms[i]!)).sort((a, b) => poids(g.noms[b]!) - poids(g.noms[a]!));
    for (const i of l.slice(0, 600)) {
      const c = g.noms[i]!;
      const t = lignes(c);
      const demi = ((Math.max(...t.map((x) => x.length)) * 7.4 + 8) * u) / 2;
      const x = Math.max(g.vue.x + demi, Math.min(g.vue.x + g.vue.l - demi, g.p[i]!.x));
      const haut = (4 + 15 * t.length) * u;
      for (const y of [g.p[i]!.y + rayon(c), g.p[i]!.y - rayon(c) - haut - 3 * u]) {
        const b: [number, number, number, number] = [x - demi, y, x + demi, y + haut];
        if (b[1] < g.vue.y || b[3] > g.vue.y + g.vue.h) continue;
        if (pris.some((q) => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1])) continue;
        if (r.size >= (etroit ? 1 : 6) && !foyer && points.some((q) => q.i !== i && q.x + q.r > b[0] && q.x - q.r < b[2] && q.y + q.r > b[1] && q.y - q.r < b[3])) continue;
        pris.push(b);
        r.set(c, [x, y + 14 * u]);
        break;
      }
    }
    return r;
  }, [g, u, foyer]);
  const basculer = (t: TypeG) => {
    const m = new Set(masques);
    if (!m.delete(t)) m.add(t);
    poserMasques(m);
    poserVue(null);
  };
  return (
    <div class="scene"><section class="ecran large">
      <div class="rang entre"><h1>Graphe</h1>{foyer && g.noms.includes(foyer) ? (
        <div class="rang"><strong>{nomDeChemin(foyer)}</strong><button type="button" class="ui-btn ui-btn--secondary ui-btn--sm" onClick={() => ouvrirNote(foyer)}><Icone nom="external-link" />Ouvrir la note</button><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" onClick={() => viser(null)}>Voir tous les liens</button></div>
      ) : <p class="att">Choisis une note pour voir ses liens.</p>}</div>
      <div class="rang entre">
        <div class="rang legende-g" role="group" aria-label="Types affichés">{g.types.map(([t, nom]) => <button type="button" class="puce" data-t={t} key={t} aria-pressed={!masques.has(t)} onClick={() => basculer(t)}><svg class="forme" viewBox="0 0 16 16" aria-hidden="true"><Forme type={t} x={8} y={8} r={5} /></svg>{nom}</button>)}</div>
        <div class="rang"><label class="coche"><input type="checkbox" checked={isolees} onChange={(e) => (poserIsolees(e.currentTarget.checked), poserVue(null))} />Notes sans lien</label>
          {g.dossiers.length > 1 && <select class="ui-select au-contenu" aria-label="Filtrer par dossier" value={dossier} onChange={(e) => (poserDossier(e.currentTarget.value), poserVue(null))}><option value="">Dossier</option>{g.dossiers.map((d) => <option key={d} value={d}>{d}</option>)}</select>}</div>
      </div>
      {g.noms.length ? (
        <div class="cadre-graphe">
          <svg id="graphe" ref={svg} role="group" aria-label="Liens entre les notes" viewBox={`${v.x} ${v.y} ${v.l} ${v.h}`}
            onPointerDown={(e) => void doigts.current.set(e.pointerId, { x: e.clientX, y: e.clientY })} onPointerMove={bouger} onPointerUp={lacher} onPointerCancel={lacher} onPointerLeave={lacher}
            onWheel={(e) => {
              if (!e.ctrlKey && !e.metaKey) return; // la molette seule fait défiler la page
              e.preventDefault();
              const b = e.currentTarget.getBoundingClientRect();
              zoomer(e.deltaY > 0 ? 1.15 : 0.87, (e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height);
            }}>
            {[true, false].map((proche) => <path key={String(proche)} class={`lien-g${foyer && !proche ? ' loin' : ''}`} stroke-width={1.2 * u} d={g.aretes.filter(([a, b]) => proche === Boolean(foyer && (g.noms[a] === foyer || g.noms[b] === foyer))).map(([a, b]) => `M${g.p[a]!.x.toFixed(1)} ${g.p[a]!.y.toFixed(1)}L${g.p[b]!.x.toFixed(1)} ${g.p[b]!.y.toFixed(1)}`).join('')} />)}
            {g.noms.slice(0, dessines).map((c, i) => {
              const r = rayon(c);
              // Premier appui : ses liens ressortent. Second : la note s'ouvre.
              const ouvrir = () => (c === foyer ? ouvrirNote(c) : viser(c));
              const nom = nomDeChemin(c);
              return (
                <g key={c} class={loin(c) ? 'loin' : ''} tabIndex={0} role="button" aria-pressed={c === foyer} aria-label={nom} onClick={() => !glisse.current && ouvrir()} onKeyDown={(e) => void (e.key === 'Enter' && ouvrir())}>
                  <title>{nom}</title>
                  <circle class="zone" cx={g.p[i]!.x} cy={g.p[i]!.y} r={Math.max(r, Math.min(16 * u, ecarts[i]! / 2))} />
                  <Forme type={g.type[i]!} x={g.p[i]!.x} y={g.p[i]!.y} r={r} u={u} />
                </g>
              );
            })}
            {g.noms.map((c) => nommees.has(c) && <text key={c} aria-hidden="true" y={nommees.get(c)![1]} font-size={13 * u} stroke-width={4 * u}>{lignes(c).map((t, k) => <tspan key={k} x={nommees.get(c)![0]} dy={k ? 15 * u : 0}>{t}</tspan>)}</text>)}
          </svg>
          <div class="zoom">
            <button type="button" class="ui-btn ui-btn--outline ui-btn--icon" aria-label="Agrandir" onClick={() => zoomer(0.7)}><Icone nom="plus" /></button>
            <button type="button" class="ui-btn ui-btn--outline ui-btn--icon" aria-label="Réduire" onClick={() => zoomer(1.4)}><Icone nom="minus" /></button>
            <button type="button" class="ui-btn ui-btn--outline ui-btn--icon" aria-label="Tout voir" onClick={() => poserVue(null)}><Icone nom="maximize" /></button>
          </div>
        </div>
      ) : masques.size || dossier ? <div class="vide rang entre"><span>Aucune note avec ces filtres.</span><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" onClick={() => (poserMasques(new Set()), poserDossier(''))}>Tout afficher</button></div> : <p class="att">Aucun lien entre tes notes. Dans une note, tape [[ puis le nom d’une autre pour les relier.</p>}
    </section></div>
  );
}
