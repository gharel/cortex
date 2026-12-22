// Date, heure et répétition écrites en toutes lettres dans le titre d'une tâche : « Appeler Lumio demain à 9h ».
import { jourLocal, lireRegle, plusJours, suivante } from './taches.ts';

export interface Lecture {
  /** Le titre sans ce qui a été compris. */
  titre: string;
  echeance: string;
  heure: string;
  repeter: string;
}
const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const EN = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MOIS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
const NOMBRES = ['zero', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix'];
const J = JOURS.join('|');
const MOMENT = '(?: (matin|midi|apres-midi|soir))?';
const nombre = (t: string) => (/^\d+$/.test(t) ? Number(t) : t === 'une' ? 1 : NOMBRES.indexOf(t));
/** Même longueur que le texte : une position trouvée ici vaut dans l'original. */
const plat = (t: string) => t.replace(/[\u00c0-\u024f]/g, (c) => c.normalize('NFD')[0]!).replace(/[’ʼ]/g, "'").replace(/\u00a0|\u202f/g, ' ').toLowerCase();

const jourReel = (a: number, m: number, j: number): string | null => {
  const d = new Date(a, m, j, 12);
  return d.getMonth() === m && d.getDate() === j ? jourLocal(d) : null;
};
/** Sans année, le prochain jour qui porte cette date. */
const prochain = (m: number, j: number, annee: string | undefined, auj: string): string | null => {
  const a = annee ? Number(annee.length === 2 ? `20${annee}` : annee) : Number(auj.slice(0, 4));
  const r = jourReel(a, m, j);
  return !annee && r && r < auj ? jourReel(a + 1, m, j) : r;
};
type Trouve = { echeance: string; moment?: string | undefined };
const DATES: [string, (m: RegExpExecArray, auj: string) => Trouve | null][] = [
  [`(aujourd'hui|demain|apres[- ]demain)${MOMENT}`, (m, auj) => ({ echeance: plusJours(auj, m[1] === 'demain' ? 1 : m[1]!.startsWith('apres') ? 2 : 0), moment: m[2] })],
  ['ce (matin|midi|soir)', (m, auj) => ({ echeance: auj, moment: m[1] })],
  [`(?:ce |le )?(?:(?:${J}) )?(1er|\\d{1,2}) (${MOIS.join('|')})(?: (20\\d\\d))?`, (m, auj) => {
    const e = prochain(MOIS.indexOf(m[2]!), parseInt(m[1]!, 10), m[3], auj);
    return e ? { echeance: e } : null;
  }],
  ['(le )?(\\d{1,2})/(\\d{1,2})(?:/(20\\d\\d|\\d\\d))?', (m, auj) => {
    // « 3/4 » seul peut être une fraction ou un chapitre.
    const e = m[1] || m[4] ? prochain(Number(m[3]) - 1, Number(m[2]), m[4], auj) : null;
    return e ? { echeance: e } : null;
  }],
  [`(?:ce )?(${J})(?: prochain)?${MOMENT}`, (m, auj) => ({ echeance: suivante(lireRegle(`every ${EN[JOURS.indexOf(m[1]!)]}`)!, auj), moment: m[2] })],
  [`dans (\\d{1,3}|une|${NOMBRES.slice(1).join('|')}) (jours?|semaines?|mois)`, (m, auj) => {
    const n = nombre(m[1]!);
    if (n < 1) return null;
    return { echeance: m[2] === 'mois' ? suivante({ n, unite: 'month', depuisFait: false }, auj) : plusJours(auj, m[2]!.startsWith('s') ? 7 * n : n) };
  }],
];
const REPETITIONS: [string, (m: RegExpExecArray) => string][] = [
  ['(?:chaque|tous les) jours? ouvres?', () => 'every weekday'],
  ['(?:chaque jour|tous les jours)', () => 'every day'],
  [`(?:chaque|tous les) (${J})s?`, (m) => `every ${EN[JOURS.indexOf(m[1]!)]}`],
  ['(?:chaque semaine|toutes les semaines)', () => 'every week'],
  ['(?:chaque mois|tous les mois)', () => 'every month'],
  ['(?:chaque annee|tous les ans)', () => 'every year'],
  [`(?:tous|toutes) les (\\d{1,2}|${NOMBRES.slice(2).join('|')}) (jours|semaines|mois|ans)`, (m) => `every ${nombre(m[1]!)} ${{ jours: 'days', semaines: 'weeks', mois: 'months', ans: 'years' }[m[2]!]}`],
];
const HEURE = '(?:(a|vers|des) )?(?:(\\d{1,2}) ?h(?: ?(\\d\\d))?|(\\d{1,2}):(\\d\\d)|(midi))';
const fin = (r: string) => new RegExp(`(?:^|[\\s,;:(])(?:${r})[\\s.!)]*$`);
const COUPE = /[\s,;:(]+$/;
// « Préparer le cours de lundi » parle du cours, pas de l'échéance.
const ATTACHE = /(?:^|\s)(?:de|du|des|et|ou|entre|que|depuis|a|au|aux|la|les|un|une|hier|jusqu'a|jusqu'au)$|(?:^|[\s])(?:d|l)'$/;
const LIAISON = /(?:^|\s)(?:pour|avant|d'ici)(?: le)?$|\sle$/;

/** Ce que dit la fin du titre, ou son début pour « demain » et « lundi : ». null si rien n'est sûr. */
export function comprendre(texte: string, auj: string): Lecture | null {
  let reste = texte.normalize('NFC').trim();
  const r: Lecture = { titre: '', echeance: '', heure: '', repeter: '' };
  let moment: string | undefined;
  let nue = false; // heure sans « à » : une durée, sauf juste après une date
  const couper = (i: number) => {
    reste = reste.slice(0, i).replace(COUPE, '');
    const l = LIAISON.exec(plat(reste));
    if (l) reste = reste.slice(0, l.index).replace(COUPE, '');
  };
  for (let encore = true; encore; ) {
    encore = false;
    const t = plat(reste);
    const h = r.heure ? null : fin(HEURE).exec(t);
    if (h) {
      const [hh, mm] = h[6] ? [12, 0] : [Number(h[2] ?? h[4]), Number(h[3] ?? h[5] ?? 0)];
      if (hh < 24 && mm < 60 && !(h[6] && !h[1])) {
        r.heure = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
        nue = !h[1];
        if (nue && r.echeance) return null; // « Dormir 8h demain » : une durée
        couper(h.index);
        encore = true;
        continue;
      }
    }
    if (!r.repeter)
      for (const [motif, f] of REPETITIONS) {
        const m = fin(motif).exec(t);
        const regle = m && f(m);
        if (!m || !regle || !lireRegle(regle)) continue;
        r.repeter = regle;
        nue = false;
        couper(m.index);
        encore = true;
        break;
      }
    if (encore || r.echeance) continue;
    for (const [motif, f] of DATES) {
      const m = fin(motif).exec(t);
      const x = m && f(m, auj);
      if (!m || !x) continue;
      r.echeance = x.echeance;
      moment = x.moment;
      nue = false;
      couper(m.index);
      encore = true;
      break;
    }
  }
  if (nue) return null;
  if (!r.echeance) {
    // « Demain, appeler Lumio », « Lundi : relire ».
    const t = plat(reste);
    const m = new RegExp(`^(aujourd'hui|demain|apres[- ]demain)(?:[ ,:]+)(?=\\S)|^(${J}) ?[,:] ?(?=\\S)`).exec(t);
    if (m && !/^(?:de|du|des|et|ou)\s|^(?:matin|midi|soir|apres-midi)\b|^d'/.test(t.slice(m[0].length))) {
      r.echeance = m[2] ? suivante(lireRegle(`every ${EN[JOURS.indexOf(m[2])]}`)!, auj) : plusJours(auj, m[1] === 'demain' ? 1 : m[1]!.startsWith('apres') ? 2 : 0);
      reste = reste.slice(m[0].length);
      reste = reste.charAt(0).toUpperCase() + reste.slice(1);
    }
  }
  if (!(r.echeance || r.heure || r.repeter) || !reste || ATTACHE.test(plat(reste))) return null;
  const jour = /^every (\w+day)$/.exec(r.repeter)?.[1];
  // « Chaque lundi » commence au prochain lundi, aujourd'hui compris.
  if (jour && EN.includes(jour) && !r.echeance) r.echeance = suivante(lireRegle(r.repeter)!, plusJours(auj, -1));
  // « demain matin » ne donne pas d'heure : le mot reste lisible dans le titre.
  if (moment && !r.heure) reste += moment === 'apres-midi' ? ' (après-midi)' : ` (${moment})`;
  return { ...r, titre: reste };
}
