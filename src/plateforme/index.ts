import { isTauri } from '@tauri-apps/api/core';
import type { Plateforme } from './types.ts';

export const pf: Plateforme = isTauri() ? (await import('./windows.ts')).windows : (await import('./web.ts')).web;
