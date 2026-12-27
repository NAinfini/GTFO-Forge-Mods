import {languages, defaultLanguage} from '../shared/i18n/languages.ts';
import type {JsonValue} from './contracts.ts';
import {isRecord} from './json.ts';
import {readTextResource, type TextLanguage} from './text-resource.ts';
import {requireRuntime, runtimeFields} from './runtime-fields.ts';

/** One text in every language that has it, keyed by interface-language code. */
export type LanguageText = Readonly<Record<string, string>>;
/** Locale messages of the namespaces below for every language: language code, then `namespace.key`. */
export type LanguageTexts = Readonly<Record<string, Readonly<Record<string, string>>>>;
/** The namespaces a template file reads its words from: `templates` (`<id>.label|description|notes|param.<parameter>`) and
 *  `templateText` (the texts a template writes into the author's document, named by the key a `$text` / `$string` marker holds). */
export const templateTextNamespaces = ['templates', 'templateText'] as const;
/** The published catalog (`data/authoring/templates.json`): the template files plus the words of every language they read. */
export const templateCatalogFormat = 'forge.template-catalog';
export function readTemplateCatalog(value: unknown): {texts: LanguageTexts; templates: readonly unknown[]} {
    runtimeFields(value, ['format', 'texts', 'templates'], 'template catalog');
    requireRuntime(value.format === templateCatalogFormat && isRecord(value.texts) && Array.isArray(value.templates), 'Invalid template catalog');
    return {texts: value.texts as LanguageTexts, templates: value.templates};
}
/** The author-text language a template document is written in; every other language is an added column. */
export const templatePrimaryLanguage: TextLanguage = 'Chinese_Simplified';
/** The interface language whose words the stored document is written in (its text columns' primary language). */
export const templateDocumentLanguage = languages.find(row => row.textLanguage === templatePrimaryLanguage)?.code ?? defaultLanguage;
const primaryCode = templateDocumentLanguage;

/** The text under `<namespace>.<key>` in every catalog language that has it. */
export function languageText(texts: LanguageTexts, key: string): LanguageText {
    return Object.fromEntries(languages.flatMap(row => (texts[row.code]?.[key] === undefined ? [] : [[row.code, texts[row.code]![key]!]])));
}
export function requiredText(texts: LanguageTexts, key: string): LanguageText {
    const text = languageText(texts, key);
    for (const code of [primaryCode, defaultLanguage]) requireRuntime(text[code] !== undefined, 'Missing template text: ' + key + ' (' + code + ')');
    return text;
}
const marker = (value: unknown, name: '$text' | '$string'): string | undefined =>
    isRecord(value) && Object.keys(value).length === 1 && typeof value[name] === 'string' ? (value[name] as string) : undefined;
/** `{"$text": key}` is the player-facing text resource written into the document (a column per language that has a game text language);
 *  `{"$string": key}` is a plain word the template writes as is, in the language it is created in. */
function resolveValue(value: JsonValue, texts: LanguageTexts, collect?: (text: LanguageText) => void): JsonValue {
    const textKey = marker(value, '$text'),
        stringKey = marker(value, '$string');
    if (textKey !== undefined) {
        const text = requiredText(texts, 'templateText.' + textKey);
        return readTextResource({
            primaryLanguage: templatePrimaryLanguage,
            texts: Object.fromEntries(languages.flatMap(row => (row.textLanguage && text[row.code] !== undefined ? [[row.textLanguage, text[row.code]]] : [])))
        }) as unknown as JsonValue;
    }
    if (stringKey !== undefined) {
        const text = requiredText(texts, 'templateText.' + stringKey);
        collect?.(text);
        return text[primaryCode]!;
    }
    return value;
}

/** A template file holds structure only; this puts its words back from the locale files. The result is the shape `readForgeTemplate` reads:
 *  the name, description, notes and parameter labels in every language, and the document's text in its columns.
 *  A language that has not translated a key simply lacks it, and readers fall back to the default language. */
export function resolveTemplateSource(input: unknown, texts: LanguageTexts): unknown {
    runtimeFields(input, ['format', 'schemaVersion', 'id', 'group', 'parameters', 'document'], 'template', ['part']);
    const raw = input as Record<string, unknown> & {
        id: string;
        parameters: Record<string, unknown>[];
        document: {graph: {nodes: {inputs?: Record<string, JsonValue>; parameters?: Record<string, JsonValue>}[]}};
    };
    requireRuntime(typeof raw.id === 'string' && Array.isArray(raw.parameters) && isRecord(raw.document), 'Invalid template: ' + String(raw.id));
    const stem = 'templates.' + raw.id + '.';
    const document = structuredClone(raw.document);
    for (const node of document.graph.nodes)
        for (const bag of ['inputs', 'parameters'] as const)
            for (const [name, value] of Object.entries(node[bag] ?? {})) node[bag]![name] = resolveValue(value, texts);
    const parameters = raw.parameters.map(row => {
        runtimeFields(row, ['id', 'targets'], 'template.parameters', ['value', 'advanced', 'accepts']);
        const values: Record<string, JsonValue> = {};
        const value =
            row.value === undefined
                ? undefined
                : resolveValue(row.value as JsonValue, texts, text => {
                      for (const [code, word] of Object.entries(text)) values[code] = word;
                  });
        return {
            id: row.id,
            label: requiredText(texts, stem + 'param.' + String(row.id)),
            targets: row.targets,
            ...(value === undefined ? {} : {value}),
            ...(Object.keys(values).length ? {values} : {}),
            ...(row.advanced ? {advanced: row.advanced} : {}),
            ...(row.accepts ? {accepts: row.accepts} : {})
        };
    });
    return {
        format: raw.format,
        schemaVersion: raw.schemaVersion,
        id: raw.id,
        group: raw.group,
        label: requiredText(texts, stem + 'label'),
        description: requiredText(texts, stem + 'description'),
        notes: requiredText(texts, stem + 'notes'),
        parameters,
        ...(raw.part === undefined ? {} : {part: raw.part}),
        document
    };
}
