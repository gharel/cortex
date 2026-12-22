// Affichage d'une note. Le HTML écrit dans une note n'est jamais interprété, et aucune image distante n'est chargée.
import MarkdownIt from 'markdown-it';
import { render } from 'preact';
import { useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import { nomDe } from '../coeur/chemins.ts';
import { enTete, type Tache } from '../coeur/md.ts';
import { texteRegle } from '../coeur/taches.ts';
import { chemins, fichiers, viser, viserMedia } from '../etat.ts';
import { pf } from '../plateforme/index.ts';
import { dateLisible, Media, ouvrirNote } from './commun.tsx';

const md = new MarkdownIt({ html: false, linkify: true });
const e = md.utils.escapeHtml;

md.inline.ruler.before('link', 'wikilien', (s, muet) => {
  const m = /^(!?)\[\[([^\]|#\n]+)(#[^\]|\n]*)?(?:\|([^\]\n]*))?\]\]/.exec(s.src.slice(s.pos));
  if (!m) return false;
  if (!muet) {
    const t = s.push('wikilien', '', 0);
    t.meta = { media: Boolean(m[1]), cible: m[2]!.trim(), nom: m[4] || m[2]!.trim() };
  }
  s.pos += m[0].length;
  return true;
});
md.renderer.rules['wikilien'] = (l, i) => {
  const { media, cible, nom } = l[i]!.meta as { media: boolean; cible: string; nom: string };
  const c = viser(cible);
  if (media && !c) {
    const f = viserMedia(cible);
    return f ? `<span data-media="${e(f)}"></span>` : `<span class="att">Fichier absent : ${e(cible)}</span>`;
  }
  return `<button type="button" class="lien${c ? '' : ' absent'}" data-note="${e(c ?? '')}" data-cible="${e(cible)}">${e(nom)}</button>`;
};
md.inline.ruler.before('link', 'champ', (s, muet) => {
  const m = /^\[(due|rappel|repeat|completion):: *([^\]\n]+?) *\]/.exec(s.src.slice(s.pos));
  if (!m) return false;
  if (!muet) s.push('champ', '', 0).meta = { nom: m[1], valeur: m[2] };
  s.pos += m[0].length;
  return true;
});
md.renderer.rules['champ'] = (l, i) => {
  const { nom, valeur } = l[i]!.meta as { nom: string; valeur: string };
  const j = /^\d{4}-\d\d-\d\d/.test(valeur) ? dateLisible(valeur.slice(0, 10)) : valeur;
  const t = nom === 'repeat' ? texteRegle(valeur) : nom === 'rappel' ? `rappel ${j}, ${valeur.slice(11).replace(':', ' h ')}` : nom === 'completion' ? `faite ${j}` : j;
  return `<span class="ui-badge ui-badge--${nom === 'due' ? 'secondary' : 'outline'}">${e(t)}</span>`;
};
md.renderer.rules['image'] = (l, i) => {
  const t = l[i]!;
  const src = String(t.attrGet('src') ?? '');
  let cible = src;
  try {
    cible = decodeURIComponent(src);
  } catch {
    // Adresse gardée telle quelle.
  }
  const f = /^[a-z]+:/i.test(src) ? undefined : viserMedia(cible.replace(/^\.?\//, ''));
  return f ? `<span data-media="${e(f)}"></span>` : `<a href="${e(src)}" rel="noopener noreferrer">${e(t.content || 'Image distante')}</a>`;
};
md.renderer.rules['table_open'] = () => '<div class="tableau"><table>';
md.renderer.rules['table_close'] = () => '</table></div>';
// Cases à cocher, reliées à leur ligne dans le fichier. Titres décalés d'un niveau sous celui de l'écran.
md.core.ruler.push('cortex', (s) => {
  s.tokens.forEach((t, i) => {
    if (t.type === 'heading_open' || t.type === 'heading_close') {
      const n = Number(t.tag[1]);
      if (n === 1 && t.type === 'heading_open') t.attrJoin('class', 'titre');
      t.tag = `h${Math.min(6, n + 1)}`;
    }
    const li = s.tokens[i - 2];
    const m = t.type === 'inline' && li?.type === 'list_item_open' && /^\[([ xX])\] /.exec(t.content);
    if (!m || !li?.map) return;
    li.attrJoin('class', 'tache');
    const premier = t.children?.[0];
    if (premier) premier.content = premier.content.slice(4);
    const avant = new s.Token('html_inline', '', 0);
    const ligne = li.map[0] + ((s.env as { debut?: number }).debut ?? 0);
    const fait = m[1] !== ' ';
    avant.content = `<input type="checkbox" data-ligne="${ligne}" id="t${ligne}"${fait ? ' checked' : ''}><span${fait ? ' class="fait"' : ''}><label for="t${ligne}">`;
    const apres = new s.Token('html_inline', '', 0);
    apres.content = '</label></span>';
    t.children = [avant, ...(t.children ?? []), apres];
  });
});

export function Rendu({ texte, taches, cocher, creer, decalage = 0 }: { texte: string; /** Écart des numéros de ligne, quand plusieurs morceaux d'une note sont à l'écran. */ decalage?: number; taches?: Tache[]; cocher?: (t: Tache, faite: boolean) => void; creer?: (nom: string) => void }) {
  const r = useRef<HTMLDivElement>(null);
  // Les liens dépendent aussi des notes et des fichiers présents.
  const html = useMemo(() => {
    const { debut } = enTete(texte);
    return md.render(texte.replace(/^﻿/, '').split(/\r?\n/).slice(debut).map((l) => l.replace(/^(\s*>\s*)\[!\w+\][+-]?\s*/, '$1')).join('\n'), { debut: debut + decalage });
  }, [texte, decalage, chemins.value, fichiers.value]);
  useLayoutEffect(() => {
    const zone = r.current!;
    zone.innerHTML = html;
    const medias = [...zone.querySelectorAll<HTMLElement>('[data-media]')];
    medias.forEach((x) => render(<Media chemin={x.dataset['media']!} />, x));
    if (!cocher) zone.querySelectorAll<HTMLInputElement>('[data-ligne]').forEach((x) => (x.disabled = true));
    return () => medias.forEach((x) => render(null, x));
  }, [html]);
  return (
    <div
      class="rendu"
      ref={r}
      onChange={(ev) => {
        const c = ev.target as HTMLInputElement;
        const t = taches?.find((x) => x.ligne === Number(c.dataset['ligne']));
        if (t) cocher?.(t, c.checked);
      }}
      onClick={(ev) => {
        const b = (ev.target as HTMLElement).closest<HTMLElement>('[data-cible], a');
        if (!b) return;
        ev.preventDefault();
        if (b instanceof HTMLAnchorElement) {
          if (/^(https?|mailto):/i.test(b.href) && b.getAttribute('href')?.match(/^(https?|mailto):/i)) pf.ouvrirLien(b.href);
        } else if (b.dataset['note']) ouvrirNote(b.dataset['note']);
        else creer?.(nomDe(b.dataset['cible']!));
      }}
    />
  );
}
