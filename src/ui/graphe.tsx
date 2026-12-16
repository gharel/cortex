import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { nomDe } from '../coeur/chemins.ts';
import { chemins, liens } from '../etat.ts';
import { Icone, ouvrirNote } from './commun.tsx';

interface Point {
  x: number;
  y: number;
}
/** Placement par forces. Le nombre de passes baisse avec la taille, pour rester sous une seconde. */
function placer(n: number, aretes: [number, number][], l: number, h: number): Point[] {
  const p = Array.from({ length: n }, (_, i) => {
    const r = Math.sqrt((i + 1) / n) * Math.min(l, h) * 0.45;
    return { x: l / 2 + Math.cos(i * 2.4) * r, y: h / 2 + Math.sin(i * 2.4) * r };
  });
  const passes = Math.max(15, Math.min(400, Math.round(4e7 / (n * n + 1))));
  for (let k = 0; k < passes; k++) {
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const [a, b] = [p[i]!, p[j]!];
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const f = 180 / (dx * dx + dy * dy + 1);
        a.x += dx * f;
        a.y += dy * f;
        b.x -= dx * f;
        b.y -= dy * f;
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
      q.x += (l / 2 - q.x) * 0.006;
      q.y += (h / 2 - q.y) * 0.006;
    }
  }
  return p;
}

export function Graphe() {
  const [isolees, poserIsolees] = useState(false);
  const etroit = innerWidth < 900;
  const g = useMemo(() => {
    const uniques = [...new Map(liens.value.map(([a, b]) => [[a, b].sort().join('|'), [a, b] as const])).values()];
    const degre = new Map<string, number>();
    uniques.flat().forEach((c) => degre.set(c, (degre.get(c) ?? 0) + 1));
    const noms = chemins.value.filter((c) => isolees || degre.has(c));
    const rang = new Map(noms.map((c, i) => [c, i]));
    const aretes = uniques.map(([a, b]) => [rang.get(a)!, rang.get(b)!] as [number, number]);
    const p = placer(noms.length, aretes, etroit ? 400 : 900, 560);
    const xs = p.map((q) => q.x);
    const ys = p.map((q) => q.y);
    const [x, y] = [Math.min(...xs, 400) - 90, Math.min(...ys, 280) - 40];
    return { noms, aretes, p, degre, vue: { x, y, l: Math.max(...xs, 0) + 90 - x, h: Math.max(...ys, 0) + 70 - y } };
  }, [liens.value, chemins.value, isolees, etroit]);
  const [choisie, poserVue] = useState<typeof g.vue | null>(null);
  const v = choisie ?? g.vue;
  const svg = useRef<SVGSVGElement>(null);
  const doigts = useRef(new Map<number, Point>());
  const glisse = useRef(false);

  const zoomer = (f: number, cx = 0.5, cy = 0.5) => {
    const l = Math.min(g.vue.l * 2, Math.max(120, v.l * f));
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
  const [cadre, poserCadre] = useState({ l: etroit ? 343 : 1000, h: 480 });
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
  const rayon = (c: string) => (4 + Math.min(8, 1.3 * (g.degre.get(c) ?? 0))) * u;
  const court = (c: string) => { const n = nomDe(c); return n.length > 26 ? `${n.slice(0, 25)}…` : n; };
  const nommees = useMemo(() => {
    const pris: [number, number, number, number][] = [];
    const r = new Set<string>();
    const points = g.noms.map((c, i) => ({ i, x: g.p[i]!.x, y: g.p[i]!.y, r: rayon(c) }));
    for (const i of g.noms.map((_, k) => k).sort((a, b) => (g.degre.get(g.noms[b]!) ?? 0) - (g.degre.get(g.noms[a]!) ?? 0))) {
      const c = g.noms[i]!;
      const l = (court(c).length * 7.2 + 8) * u / 2;
      const [x, y] = [g.p[i]!.x, g.p[i]!.y + rayon(c)];
      const b: [number, number, number, number] = [x - l, y, x + l, y + 19 * u];
      if (pris.some((q) => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1])) continue;
      if (r.size >= 6 && points.some((q) => q.i !== i && q.x + q.r > b[0] && q.x - q.r < b[2] && q.y + q.r > b[1] && q.y - q.r < b[3])) continue;
      pris.push(b);
      r.add(c);
    }
    return r;
  }, [g, u]);
  return (
    <section class="ecran">
      <div class="rang entre"><h1>Graphe</h1><label class="rang serre att"><input type="checkbox" checked={isolees} onChange={(e) => (poserIsolees(e.currentTarget.checked), poserVue(null))} />Notes sans lien</label></div>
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
            {g.aretes.map(([a, b], i) => <line key={i} x1={g.p[a]!.x} y1={g.p[a]!.y} x2={g.p[b]!.x} y2={g.p[b]!.y} stroke-width={1.2 * u} />)}
            {g.noms.map((c, i) => {
              const r = rayon(c);
              const ouvrir = () => !glisse.current && ouvrirNote(c);
              const nom = nomDe(c);
              return (
                <g key={c} tabIndex={0} role="link" aria-label={nom} onClick={ouvrir} onKeyDown={(e) => void (e.key === 'Enter' && ouvrirNote(c))}>
                  <title>{nom}</title>
                  <circle class="zone" cx={g.p[i]!.x} cy={g.p[i]!.y} r={Math.max(r, Math.min(16 * u, ecarts[i]! / 2))} />
                  <circle class="point" cx={g.p[i]!.x} cy={g.p[i]!.y} r={r} stroke-width={2 * u} />
                </g>
              );
            })}
            {g.noms.map((c, i) => nommees.has(c) && <text key={c} aria-hidden="true" x={g.p[i]!.x} y={g.p[i]!.y + rayon(c) + 14 * u} font-size={13 * u} stroke-width={4 * u}>{court(c)}</text>)}
          </svg>
          <div class="zoom">
            <button type="button" class="ui-btn ui-btn--outline ui-btn--icon" aria-label="Agrandir" onClick={() => zoomer(0.7)}><Icone nom="plus" /></button>
            <button type="button" class="ui-btn ui-btn--outline ui-btn--icon" aria-label="Réduire" onClick={() => zoomer(1.4)}><Icone nom="minus" /></button>
            <button type="button" class="ui-btn ui-btn--outline ui-btn--icon" aria-label="Tout voir" onClick={() => poserVue(null)}><Icone nom="maximize" /></button>
          </div>
        </div>
      ) : <p class="att">Aucun lien entre tes notes. Dans une note, appuie sur Modifier puis sur le bouton Lien pour en citer une autre.</p>}
    </section>
  );
}
