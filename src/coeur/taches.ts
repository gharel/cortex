import { finDeLigne, type Tache } from './md.ts';

const JOURS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const JOURS_FR = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
export const jourLocal = (d = new Date()): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const utc = (j: string) => new Date(`${j}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
export const plusJours = (j: string, n: number): string => iso(new Date(utc(j).getTime() + n * 864e5));

interface Regle {
  n: number;
  unite: 'day' | 'week' | 'month' | 'year' | 'weekday' | 'jour';
  jour?: number;
  depuisFait: boolean;
}
/** Règles anglaises du plugin Tasks d'Obsidian. null : règle inconnue, jamais devinée. */
export function lireRegle(r: string): Regle | null {
  const m = r
    .trim()
    .toLowerCase()
    .match(/^every (?:(\d{1,3}) )?(days?|weeks?|months?|years?|weekday|sunday|monday|tuesday|wednesday|thursday|friday|saturday)( when done)?$/);
  if (!m) return null;
  const n = Number(m[1] ?? 1);
  const depuisFait = Boolean(m[3]);
  const jour = JOURS.indexOf(m[2]!);
  if (!n || (m[1] && (jour >= 0 || m[2] === 'weekday'))) return null;
  if (jour >= 0) return { n: 1, unite: 'jour', jour, depuisFait };
  return { n, unite: m[2]!.replace(/s$/, '') as Regle['unite'], depuisFait };
}

/** Prochaine échéance strictement après `depuis` ; le 31 devient le dernier jour des mois courts. */
export function suivante(regle: Regle, depuis: string): string {
  const d = utc(depuis);
  const js = d.getUTCDay();
  if (regle.unite === 'day') return plusJours(depuis, regle.n);
  if (regle.unite === 'week') return plusJours(depuis, 7 * regle.n);
  if (regle.unite === 'jour') return plusJours(depuis, ((regle.jour! - js + 6) % 7) + 1);
  if (regle.unite === 'weekday') return plusJours(depuis, js === 5 ? 3 : js === 6 ? 2 : 1);
  const mois = d.getUTCMonth() + (regle.unite === 'month' ? regle.n : 12 * regle.n);
  const dernier = new Date(Date.UTC(d.getUTCFullYear(), mois + 1, 0)).getUTCDate();
  return iso(new Date(Date.UTC(d.getUTCFullYear(), mois, Math.min(d.getUTCDate(), dernier))));
}

export function texteRegle(r: string): string {
  const g = lireRegle(r);
  if (!g) return r;
  const u = {
    day: ['tous les jours', 'tous', 'jours'],
    week: ['chaque semaine', 'toutes', 'semaines'],
    month: ['chaque mois', 'tous', 'mois'],
    year: ['chaque année', 'tous', 'ans'],
  } as const;
  let t: string;
  if (g.unite === 'jour') t = `chaque ${JOURS_FR[g.jour!]}`;
  else if (g.unite === 'weekday') t = 'chaque jour ouvré';
  else t = g.n === 1 ? u[g.unite][0] : `${u[g.unite][1]} les ${g.n} ${u[g.unite][2]}`;
  return g.depuisFait ? `${t}, une fois faite` : t;
}

function poser(l: string, n: string, v: string): string {
  if (l.includes(`[${n}::`)) return l.replace(new RegExp(`\\[${n}:: *[^\\]]*\\]`), `[${n}:: ${v}]`);
  if (n === 'due' && /📅\s*\d{4}-\d\d-\d\d/u.test(l)) return l.replace(/(📅\s*)\d{4}-\d\d-\d\d/u, `$1${v}`);
  return `${l} [${n}:: ${v}]`;
}
const sansFin = (l: string) => l.replace(/ ?\[completion::[^\]]*\]/, '');

export class TacheChangee extends Error {
  constructor() {
    super('Cette tâche a changé entre-temps : ouvre la note pour la cocher.');
  }
}

/** Coche ou décoche. Une tâche récurrente cochée laisse au-dessus d'elle sa prochaine occurrence, comme le plugin Tasks. */
export function cocher(texte: string, t: Tache, faite: boolean, aujourdhui: string): string {
  const nl = finDeLigne(texte);
  const l = texte.split(nl);
  // La ligne a pu bouger depuis l'affichage : on la retrouve par son texte exact, jamais par sa seule position.
  let i = l[t.ligne] === t.brut ? t.ligne : -1;
  if (i < 0) {
    const memes = l.flatMap((x, k) => (x === t.brut ? [k] : []));
    if (memes.length !== 1) throw new TacheChangee();
    i = memes[0]!;
  }
  const brut = l[i]!;
  if (!faite) {
    l[i] = sansFin(brut.replace(/\[[xX]\]/, '[ ]'));
    return l.join(nl);
  }
  const cochee = poser(brut.replace(/\[ \]/, '[x]'), 'completion', aujourdhui);
  const regle = t.repeter ? lireRegle(t.repeter) : null;
  if (!regle) {
    l[i] = cochee;
    return l.join(nl);
  }
  const ancre = t.echeance ?? t.rappel?.slice(0, 10) ?? aujourdhui;
  let prochaine = suivante(regle, regle.depuisFait ? aujourdhui : ancre);
  while (prochaine < aujourdhui) prochaine = suivante(regle, prochaine);
  let neuve = sansFin(brut);
  if (t.echeance || !t.rappel) neuve = poser(neuve, 'due', prochaine);
  if (t.rappel) {
    const ecart = (utc(prochaine).getTime() - utc(ancre).getTime()) / 864e5;
    neuve = poser(neuve, 'rappel', plusJours(t.rappel.slice(0, 10), ecart) + t.rappel.slice(10));
  }
  l.splice(i, 1, neuve, cochee);
  return l.join(nl);
}

export function ecrireTache(t: { titre: string; echeance?: string; heure?: string; repeter?: string }): string {
  let l = `- [ ] ${t.titre.replace(/\s+/g, ' ').trim()}`;
  if (t.echeance) l += ` [due:: ${t.echeance}]`;
  if (t.echeance && t.heure) l += ` [rappel:: ${t.echeance}T${t.heure}]`;
  if (t.repeter) l += ` [repeat:: ${t.repeter}]`;
  return l;
}

export interface Rappel {
  cle: string;
  quand: number;
  titre: string;
  chemin: string;
}
/** Rappels à venir, ou dus depuis moins de `retard` ms. Sans heure précise, une échéance rappelle à `heure`. */
export function rappels(notes: Iterable<{ chemin: string; taches: Tache[] }>, heure: string, maintenant = Date.now(), retard = 864e5): Rappel[] {
  const r: Rappel[] = [];
  for (const n of notes)
    for (const t of n.taches) {
      const q = t.rappel ?? (t.echeance && `${t.echeance}T${heure}`);
      if (t.faite || !q) continue;
      const quand = new Date(`${q}:00`).getTime();
      if (quand > maintenant - retard) r.push({ cle: `${n.chemin}|${t.titre}|${q}`, quand, titre: t.titre, chemin: n.chemin });
    }
  return r.sort((a, b) => a.quand - b.quand);
}
