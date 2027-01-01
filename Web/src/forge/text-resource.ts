import {z} from 'zod';
import {languages} from '../shared/i18n/languages.ts';
import {isImmutableForgeJson, isRecord, jsonEqual} from './json.ts';
import type {JsonValue} from './contracts.ts';
import type {MapProject, NativeBlock} from './map/map-types.ts';
import {nativeBlockIdentity} from './map/map-native-identity.ts';
import {t} from '../shared/i18n/i18n.ts';

/** Names and order match native-schema.json / Localization.Language (revision 34873). */
export const textLanguages = [
    'English',
    'French',
    'Italian',
    'German',
    'Spanish',
    'Russian',
    'Portuguese_Brazil',
    'Polish',
    'Japanese',
    'Korean',
    'Chinese_Traditional',
    'Chinese_Simplified'
] as const;
export type TextLanguage = (typeof textLanguages)[number];
/** The author-text language that matches an interface language, from the language catalog. */
export const textLanguageOf = (locale: string): TextLanguage =>
    (languages.find(row => row.code === locale)?.textLanguage ?? languages[0]!.textLanguage) as TextLanguage;
export type TextResourceContract = {primaryLanguage: TextLanguage; texts: Partial<Record<TextLanguage, string>>};
/** Player-facing text ports and the formatters that produce their contents. */
export function playerTextField(capability: string, field: string): boolean {
    return (
        (field === 'text' &&
            [
                'forge.action.map.terminal_output',
                'forge.action.map.terminal_content',
                'forge.action.presentation.world_label',
                'forge.action.presentation.hud_message',
                'forge.action.presentation.hud_marker',
                'forge.action.presentation.interaction_text',
                'forge.action.presentation.objective_main',
                'forge.action.presentation.model_text',
                'forge.action.presentation.text_style'
            ].includes(capability)) ||
        (field === 'subtitle' && capability === 'forge.action.presentation.audio_play') ||
        (field === 'label' && capability === 'forge.action.presentation.hud_value') ||
        (['header', 'body'].includes(field) && capability === 'forge.action.presentation.objective_list') ||
        (field === 'title' && capability === 'forge.action.presentation.success_screen') ||
        (field === 'template' && capability === 'forge.modifier.value.text')
    );
}
const language = (value: unknown): value is TextLanguage => textLanguages.includes(value as TextLanguage);

/** Runtime references carry the author's primary column; the values a template fills in are packed on by the game. */
export function isTextResourceLiteral(value: unknown): value is string {
    if (typeof value !== 'string') return false;
    const match = /^forge:text:([1-9][0-9]*)@([A-Za-z_]+)$/.exec(value);
    return !!match && Number(match[1]) <= 0xffffffff && language(match[2]);
}

export function readTextResource(value: unknown): TextResourceContract {
    if (
        !isRecord(value) ||
        Object.keys(value).some(key => !['primaryLanguage', 'texts'].includes(key)) ||
        !language(value.primaryLanguage) ||
        !isRecord(value.texts) ||
        Object.entries(value.texts).some(([key, text]) => !language(key) || typeof text !== 'string') ||
        typeof value.texts[value.primaryLanguage] !== 'string'
    )
        throw Error(t('logic.textInvalid'));
    return {
        primaryLanguage: value.primaryLanguage,
        texts: Object.fromEntries(
            textLanguages.filter(key => Object.hasOwn(value.texts as object, key)).map(key => [key, (value.texts as Record<string, string>)[key]])
        )
    };
}
export function isTextResource(value: unknown): value is TextResourceContract {
    if (!isRecord(value) || !Object.hasOwn(value, 'primaryLanguage')) return false;
    try {
        readTextResource(value);
        return true;
    } catch {
        return false;
    }
}
/** Website copy keyed by interface-language code becomes one text column per language of the catalog that has a game text language. */
export function websiteTextResource(copy: Readonly<Record<string, string | undefined>>, primaryLanguage: TextLanguage): TextResourceContract {
    return readTextResource({
        primaryLanguage,
        texts: Object.fromEntries(languages.flatMap(row => (row.textLanguage && copy[row.code] !== undefined ? [[row.textLanguage, copy[row.code]]] : [])))
    });
}
export function singleTextResource(text: string, primaryLanguage: TextLanguage = 'English'): TextResourceContract {
    return {primaryLanguage, texts: {[primaryLanguage]: text}};
}
/** Player-facing words as a page-command parameter: plain words, or the text resource the per-language field saves. */
export type AuthorText = string | TextResourceContract;
const textResourceParam = z
    .strictObject({
        primaryLanguage: z.enum(textLanguages).describe('The language shown to a player whose language has no text; texts must have it'),
        texts: z.strictObject(Object.fromEntries(textLanguages.map(key => [key, z.string().optional()]))).describe('The words per language')
    })
    .refine(value => typeof value.texts[value.primaryLanguage] === 'string', {message: 'texts has no entry for primaryLanguage', path: ['texts']});
export const authorTextParam = (description: string) =>
    z
        .union([z.string(), textResourceParam])
        .describe(
            description +
                '. Plain words go into the language the editor is in; for several languages give {primaryLanguage, texts}, e.g. {"primaryLanguage":"Chinese_Simplified","texts":{"Chinese_Simplified":"危险","English":"DANGER"}}'
        );
/** A command's words as the text resource the level stores: plain words become one column in `language`. */
export const authorText = (value: AuthorText, language: TextLanguage): TextResourceContract =>
    typeof value === 'string' ? singleTextResource(value, language) : readTextResource(value);
export const authorTextBlank = (value: AuthorText): boolean =>
    typeof value === 'string' ? !value.trim() : !Object.values(value.texts).some(text => text?.trim());
/** A name kept per language (a level, a Rundown): `name` is always the primary column of `nameText`, or the only language without it. */
export type NamedText = {name: string; nameText?: TextResourceContract};
export const nameTextOf = (owner: NamedText, language: TextLanguage): TextResourceContract => owner.nameText ?? singleTextResource(owner.name, language);
export const validNameText = (owner: NamedText): boolean =>
    owner.nameText === undefined || (isTextResource(owner.nameText) && owner.nameText.texts[owner.nameText.primaryLanguage] === owner.name);
/** Plain words replace the primary column; a text resource replaces every column. False when the primary column would be blank. */
export function renameNamed(owner: NamedText, value: AuthorText): boolean {
    if (typeof value === 'string') {
        const name = value.trim();
        if (!name) return false;
        owner.name = name;
        if (owner.nameText) owner.nameText = {...owner.nameText, texts: {...owner.nameText.texts, [owner.nameText.primaryLanguage]: name}};
        return true;
    }
    const text = readTextResource(value),
        texts = Object.fromEntries(Object.entries(text.texts).map(([language, copy]) => [language, copy!.trim()])),
        name = texts[text.primaryLanguage];
    if (!name) return false;
    owner.nameText = {primaryLanguage: text.primaryLanguage, texts};
    owner.name = name;
    return true;
}
/** What a native name field carries: the name's text reference, or the plain name when it has one language. */
export const nameLiteral = (owner: NamedText): string => (owner.nameText ? textResourceLiteral(owner.nameText) : owner.name);
function textResourceFields(value: TextResourceContract): NativeBlock {
    const text = readTextResource(value),
        fields: NativeBlock = {};
    for (const key of textLanguages) {
        const copy = text.texts[key];
        if (copy !== undefined) fields[key] = key === 'English' ? copy : {Translation: copy, ShouldTranslate: false};
    }
    return fields;
}
function textResourceIdentity(value: TextResourceContract): string {
    return 'text.' + nativeBlockIdentity('Text', JSON.stringify(readTextResource(value)), {}, new Set());
}
export function textResourceLiteral(value: TextResourceContract): string {
    const text = readTextResource(value),
        id = nativeBlockIdentity('Text', textResourceIdentity(text), {}, new Set());
    return `forge:text:${id}@${text.primaryLanguage}`;
}
/** Author text is lowered to the existing vanilla resource, never replicated as a host translation. A template keeps its
 *  `{1}`…`{8}` in every language column; each client fills its own column with the values the template card packs. */
export function lowerTextResource(value: JsonValue): JsonValue {
    return isTextResource(value) ? textResourceLiteral(value) : value;
}
export function authorTextLiteral(project: MapProject, value: TextResourceContract): string {
    if (!project.native) throw Error(t('logic.textLevelRequired'));
    const text = readTextResource(value),
        id = textResourceIdentity(text),
        fields = textResourceFields(text);
    const existing = project.native.blocks.find(row => row.type === 'Text' && row.id === id);
    if (existing) {
        if (!jsonEqual(existing.fields, fields)) throw Error(t('logic.textIdentityConflict'));
    } else project.native.blocks.push({type: 'Text', id, fields});
    return textResourceLiteral(text);
}
/** 冻结过、里面没有文字的列表（一间房的几万个零件）：下次不再走一遍。 */
const textlessLists = new WeakSet<object>();
/** Collect text-port literals before native export; graph documents remain untouched for save/reopen. */
export function authoredTextBlocks(value: unknown): {id: string; type: string; fields: NativeBlock}[] {
    const found = new Map<string, {id: string; type: string; fields: NativeBlock}>();
    let seen = 0;
    const visit = (part: unknown): void => {
        if (isTextResource(part)) {
            seen++;
            const id = textResourceIdentity(part),
                fields = textResourceFields(part),
                previous = found.get(id);
            if (previous && !jsonEqual(previous.fields, fields)) throw Error(t('logic.textIdentityConflict'));
            found.set(id, {id, type: 'Text', fields});
            return;
        }
        if (Array.isArray(part)) {
            if (textlessLists.has(part)) return;
            const before = seen;
            part.forEach(visit);
            if (seen === before && isImmutableForgeJson(part)) textlessLists.add(part);
        } else if (isRecord(part)) Object.values(part).forEach(visit);
    };
    visit(value);
    return [...found.values()];
}
