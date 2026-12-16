import { useMemo, useRef, useState } from 'preact/hooks';
import { nomDe } from '../coeur/chemins.ts';
import { chemins, liens } from '../etat.ts';
import { ouvrirNote } from './commun.tsx';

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
  // Au-delà de quarante notes, seules les plus reliées portent leur nom tant qu'on n'a pas zoomé.
  const seuil = g.noms.length <= 40 || v.l < g.vue.l / 2 ? 0 : [...g.degre.values()].sort((a, b) => b - a)[25] ?? 0;
  return (
    <section class="ecran">
      <div class="rang entre"><h1>Graphe</h1><label class="rang serre att"><input type="checkbox" checked={isolees} onChange={(e) => (poserIsolees(e.currentTarget.checked), poserVue(null))} />Notes sans lien</label></div>
      {g.noms.length ? (
        <>
          <svg id="graphe" ref={svg} role="group" aria-label="Liens entre les notes" viewBox={`${v.x} ${v.y} ${v.l} ${v.h}`}
            onPointerDown={(e) => void doigts.current.set(e.pointerId, { x: e.clientX, y: e.clientY })} onPointerMove={bouger} onPointerUp={lacher} onPointerCancel={lacher} onPointerLeave={lacher}
            onWheel={(e) => {
              if (!e.ctrlKey && !e.metaKey) return; // la molette seule fait défiler la page
              e.preventDefault();
              const b = e.currentTarget.getBoundingClientRect();
              zoomer(e.deltaY > 0 ? 1.15 : 0.87, (e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height);
            }}>
            {g.aretes.map(([a, b], i) => <line key={i} x1={g.p[a]!.x} y1={g.p[a]!.y} x2={g.p[b]!.x} y2={g.p[b]!.y} />)}
            {g.noms.map((c, i) => {
              const d = g.degre.get(c) ?? 0;
              const r = 7 + Math.min(14, 2 * d);
              const ouvrir = () => !glisse.current && ouvrirNote(c);
              const nom = nomDe(c);
              return (
                <g key={c} tabIndex={0} role="link" aria-label={nom} onClick={ouvrir} onKeyDown={(e) => void (e.key === 'Enter' && ouvrirNote(c))}>
                  <circle cx={g.p[i]!.x} cy={g.p[i]!.y} r={r} />
                  {d >= seuil && <text x={g.p[i]!.x} y={g.p[i]!.y + r + 18}>{nom.length > 28 ? `${nom.slice(0, 27)}…` : nom}</text>}
                </g>
              );
            })}
          </svg>
          <div class="rang"><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" onClick={() => zoomer(0.75)}>Agrandir</button><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" onClick={() => zoomer(1.33)}>Réduire</button><button type="button" class="ui-btn ui-btn--outline ui-btn--sm" onClick={() => poserVue(null)}>Tout voir</button></div>
        </>
      ) : <p class="att">Aucun lien entre les notes. Écris [[Nom d’une note]] dans une autre pour les relier.</p>}
    </section>
  );
}
