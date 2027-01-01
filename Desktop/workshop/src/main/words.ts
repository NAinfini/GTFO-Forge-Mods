// The main process's own words (menu, dialogs, title bar, refusals it words itself), in the language the page shows
// (Web/locales/<language>/workshopApp.json, the same file as the settings page's workshop sections).
import { app } from 'electron';
import en from '../../../../Web/locales/en/workshopApp.json';
import zh from '../../../../Web/locales/zh/workshopApp.json';

const copies = { zh, en };
export type Word = keyof typeof zh;
type Language = keyof typeof copies;
const known = (code: string | null | undefined): code is Language => code !== null && code !== undefined && Object.hasOwn(copies, code);

/** The chosen language; before one is chosen, the first language of the system the program has, as the page picks it (i18n.ts). */
export function languageOf(chosen: string | null): Language {
  if (known(chosen)) return chosen;
  return (
    app
      .getPreferredSystemLanguages()
      .map((tag) => tag.toLowerCase().split('-')[0])
      .find(known) ?? 'en'
  );
}

export const say = (language: Language, word: Word, params: Record<string, string | number> = {}): string =>
  Object.entries(params).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), copies[language][word]);
