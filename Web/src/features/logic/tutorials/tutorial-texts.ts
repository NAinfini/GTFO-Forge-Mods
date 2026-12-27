import {languages, defaultLanguage} from '../../../shared/i18n/languages.ts';
import {readLocale} from '../../../shared/i18n/locale-source.ts';
import {localized} from '../../../shared/i18n/i18n.ts';
import type {LanguageText, LanguageTexts} from '../../../forge/template-text.ts';

/** One lesson text in every language that has it; a language without it reads the default language. */
export type TutorialText = LanguageText;
/** The lesson texts (`tutorials`) and the mechanism lesson texts (`mechanismTutorials`) share one key space. */
const namespaces = ['tutorials', 'mechanismTutorials'] as const;
let texts: LanguageTexts | undefined;

/** Reads the lesson texts of every language. The lessons and their editable examples write every language's column into the
 *  author's document, so all of them are needed before a lesson is built. */
export async function loadTutorialTexts(): Promise<void> {
    texts ??= Object.fromEntries(
        await Promise.all(
            languages.map(async language => [
                language.code,
                Object.assign({}, ...(await Promise.all(namespaces.map(namespace => readLocale(language.code, namespace)))))
            ])
        )
    );
}
export const tutorialTextsLoaded = (): boolean => texts !== undefined;

/** The text under `key` in every language that has it. */
export function tutorialCopy(key: string): TutorialText {
    if (!texts) throw Error('Tutorial texts are not loaded');
    const text: TutorialText = Object.fromEntries(
        languages.flatMap(row => (texts![row.code]?.[key] === undefined ? [] : [[row.code, texts![row.code]![key]!]]))
    );
    if (text[defaultLanguage] === undefined) throw Error('Missing tutorial text: ' + key);
    return text;
}
export const tutorialText = (value: TutorialText, language: string): string => localized(value, language);
/** A text with `{name}` placeholders filled in each language; `{1}`-style placeholders the lesson hands to the game stay as written. */
export function tutorialFill(key: string, params: Readonly<Record<string, TutorialText | string>>): TutorialText {
    return Object.fromEntries(
        Object.entries(tutorialCopy(key)).map(([code, text]) => [
            code,
            text.replace(/\{(\w+)\}/g, (whole, name: string) => {
                const value = params[name];
                return value === undefined ? whole : typeof value === 'string' ? value : localized(value, code);
            })
        ])
    );
}
/** Two texts one after the other in every language that has both. */
export const tutorialJoin = (first: TutorialText, second: TutorialText, separator = '\n'): TutorialText =>
    Object.fromEntries(Object.entries(first).flatMap(([code, text]) => (second[code] === undefined ? [] : [[code, text + separator + second[code]]])));
