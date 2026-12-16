import { isTauri } from '@tauri-apps/api/core';
import type { Plateforme } from './types.ts';
import { web } from './web.ts';
import { windows } from './windows.ts';

// Les deux sont importées d'emblée : elles pèsent peu, et rien n'attend au chargement.
export const pf: Plateforme = isTauri() ? windows : web;
