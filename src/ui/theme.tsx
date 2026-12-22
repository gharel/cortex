// Thème : système, clair, sombre (clé commune aux outils de gharel.github.io).
import { signal } from '@preact/signals';
import { Icone, type NomIcone } from './commun.tsx';

type Theme = 'light' | 'dark' | undefined;
const theme = signal<Theme>(document.documentElement.dataset['theme'] as Theme);
const THEMES: Theme[] = [undefined, 'light', 'dark'];
export function changerTheme(): void {
  const t = THEMES[(THEMES.indexOf(theme.value) + 1) % 3];
  theme.value = t;
  if (t) document.documentElement.dataset['theme'] = t;
  else delete document.documentElement.dataset['theme'];
  try {
    if (t) localStorage.setItem('skazy-outils:theme', t);
    else localStorage.removeItem('skazy-outils:theme');
  } catch {
    // Le choix dure le temps de la session.
  }
}
const nommer = (): [string, NomIcone] => (theme.value === 'light' ? ['clair', 'sun'] : theme.value === 'dark' ? ['sombre', 'moon'] : ['celui du système', 'contrast']);
export function BoutonTheme({ ligne }: { ligne?: boolean }) {
  const [nom, icone] = nommer();
  if (ligne) return <button type="button" class="el" onClick={changerTheme}><Icone nom={icone} /><span>Thème</span><span class="att">{nom}</span></button>;
  return <button type="button" class="ui-btn ui-btn--ghost ui-btn--icon" onClick={changerTheme} aria-label={`Thème : ${nom}. Changer de thème`} title={`Thème : ${nom}`}><Icone nom={icone} /></button>;
}
