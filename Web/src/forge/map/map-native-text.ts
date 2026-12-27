import {isRecord} from '../json.ts';
import {
    authoredTextBlocks,
    isTextResource,
    isTextResourceLiteral,
    readTextResource,
    singleTextResource,
    textLanguages,
    textResourceLiteral,
    type TextResourceContract
} from '../text-resource.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {blockFor} from './map-native-lookup.ts';
import type {NativeEditingDocument, NativeGameDocument, NativeGameData} from './map-native-types.ts';
import type {JsonValue} from '../contracts.ts';
import type {MapProject} from './map-types.ts';
import {nativeBlockIdentity} from './map-native-identity.ts';
import {defineDataResource} from '../lib/data-resource.ts';
import {validateNativeDataFile} from './map-native-document.ts';

/** Editors, checks and reviews read the vanilla text table in its interface-language projection; that is enough to show or
 *  compare a text. Only copying a vanilla text into the work (copyNativeText) needs the full row, so the editing panels that copy
 *  load the full table (loadGameText) first; a copy before that load fails instead of keeping two languages. */
const textProjections = new WeakSet<object>();
export const markTextProjection = (table: object) => void textProjections.add(table);
const gameTextRows = defineDataResource('data/maps/game/Text.json', value => {
    validateNativeDataFile(value, 'native Text');
    return new Map(value.Blocks.map(row => [row.persistentID, row]));
});
export const loadGameText = (signal?: AbortSignal): Promise<unknown> => gameTextRows.load(signal);

/** Read native inputs without discarding any authored language column. */
export function nativeTextResource(view: Pick<NativeGameDocument, 'blocks'>, data: NativeGameData, value: unknown): TextResourceContract | undefined {
    return textResource(view, data, value, false);
}
/** A native input that becomes the work's own text: a vanilla text carries every language column of the full table. */
export function copyNativeText(view: Pick<NativeGameDocument, 'blocks'>, data: NativeGameData, value: unknown): TextResourceContract | undefined {
    return textResource(view, data, value, true);
}
function textResource(view: Pick<NativeGameDocument, 'blocks'>, data: NativeGameData, value: unknown, copy: boolean): TextResourceContract | undefined {
    if (value === undefined || value === null || value === 0) return undefined;
    if (isTextResource(value)) return readTextResource(value);
    if (typeof value === 'string' && value.startsWith('forge:text:') && !isTextResourceLiteral(value)) throw Error(t('logic.textInvalid'));
    let primary: TextResourceContract['primaryLanguage'] = 'English',
        id: number | undefined;
    if (isTextResourceLiteral(value)) {
        const match = /^forge:text:(\d+)@([A-Za-z_]+)$/.exec(value);
        if (!match) throw Error(t('logic.textInvalid'));
        id = Number(match[1]);
        primary = match[2] as typeof primary;
    } else if (typeof value === 'string') return singleTextResource(value);
    else if (typeof value === 'number') id = value;
    else throw Error(t('logic.textInvalid'));
    let row = blockFor(view, data, 'Text', id);
    if (!row) throw Error(t('logic.textInvalid'));
    if (copy && data.Text && textProjections.has(data.Text) && !view.blocks.Text?.includes(row)) row = gameTextRows.get().get(id) ?? row;
    const texts: TextResourceContract['texts'] = {};
    for (const key of textLanguages) {
        const column = row[key],
            text = key === 'English' ? column : isRecord(column) ? column.Translation : column;
        if (typeof text === 'string') texts[key] = text;
    }
    if (texts[primary] === undefined) {
        if (isTextResourceLiteral(value)) throw Error(t('logic.textInvalid'));
        primary = textLanguages.find(key => texts[key] !== undefined) ?? primary;
    }
    return readTextResource({primaryLanguage: primary, texts});
}

/** A compiled editing view carries references. Saving restores its original resource values. A reference the compiler
 *  wrote itself (the vanilla-shaped drop transmission) has no value in the sources; its own Text row in the view is that
 *  value, so it is restored the same way and a write-back of the compiled view (export wave preparation) keeps it. */
export function nativeTextResources(
    view: Pick<NativeGameDocument, 'blocks'>,
    data: NativeGameData,
    ...sources: unknown[]
): ReadonlyMap<string, TextResourceContract> {
    const resources = new Map<string, TextResourceContract>(),
        literals = new Set<string>();
    const visit = (value: unknown): void => {
        if (isTextResource(value)) {
            const text = readTextResource(value),
                literal = textResourceLiteral(text),
                previous = resources.get(literal);
            if (previous && JSON.stringify(previous) !== JSON.stringify(text)) throw Error(t('logic.textIdentityConflict'));
            resources.set(literal, text);
            return;
        }
        if (isTextResourceLiteral(value)) literals.add(value);
        else if (Array.isArray(value)) value.forEach(visit);
        else if (isRecord(value)) Object.values(value).forEach(visit);
    };
    sources.forEach(visit);
    for (const literal of literals) {
        if (resources.has(literal) || !view.blocks.Text?.some(row => row.persistentID === Number(/^forge:text:(\d+)@/.exec(literal)![1]))) continue;
        const text = nativeTextResource(view, data, literal);
        // Only a row that is exactly this resource (its identity is its content) stands for it.
        if (text && textResourceLiteral(text) === literal) resources.set(literal, text);
    }
    return resources;
}
export function restoreNativeTextResources(value: JsonValue, resources: ReadonlyMap<string, TextResourceContract>): JsonValue {
    if (typeof value === 'string') return resources.get(value) ?? value;
    if (Array.isArray(value)) return value.map(child => restoreNativeTextResources(child, resources));
    if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, restoreNativeTextResources(child, resources)]));
    return value;
}

/** The communications text shown on the drop (`RoleplayedWardenIntel`, set by `PlayerGuiLayer.ShowWardenIntel` at the box's
 *  small base size) in the vanilla shape: one `>… ` line per sentence and a short last line at `<size=200%><color=red>`, as 82
 *  of 86 vanilla texts emphasise their key line. A language column that already carries rich text is the author's own layout.
 *  The longest vanilla emphasised line (the text inside `<size=200%>` after the `>… ` lead, across the 84 texts that
 *  `Descriptive.RoleplayedWardenIntel` references in the Rundown and Text datablocks) is 46 characters in English and 17 in the
 *  Chinese column; a longer last line would fill the screen in large red, so it stays ordinary white text. */
export function vanillaWardenIntel(value: TextResourceContract): TextResourceContract {
    const shape = (text: string) => {
        if (text.includes('<') || !text.trim()) return text;
        const lines = text
            .split(/\r?\n/)
            .flatMap(line => line.split(/(?<=[。！？!?]|[.](?=\s))\s*/))
            .map(line => line.trim())
            .filter(Boolean)
            .map(line => (line.startsWith('>') ? line : '>… ' + line));
        lines.push(
            lines
                .pop()!
                .replace(/^(>[.…]*\s*)(.*)$/, (whole, lead: string, body: string) =>
                    body.length <= (/[㐀-鿿]/.test(body) ? 17 : 46) ? lead + '<size=200%><color=red>' + body + '</color></size>' : whole
                )
        );
        return lines.join('\n');
    };
    return {primaryLanguage: value.primaryLanguage, texts: Object.fromEntries(Object.entries(value.texts).map(([key, text]) => [key, shape(text!)]))};
}

export function registerNativeTextResources(
    project: MapProject,
    game: NativeEditingDocument,
    data: NativeGameData,
    extra: readonly TextResourceContract[] = []
): void {
    const used = new Set<string>();
    for (const text of authoredTextBlocks([project, extra])) {
        const owned = project.native?.blocks.find(row => row.type === 'Text' && row.id === text.id);
        if (owned) {
            if (JSON.stringify(owned.fields) !== JSON.stringify(text.fields)) throw Error(t('logic.textIdentityConflict'));
            continue;
        }
        const id = nativeBlockIdentity('Text', text.id, data, used);
        if (game.blocks.Text?.some(row => row.persistentID === id)) throw Error(t('logic.textIdentityConflict'));
        (game.blocks.Text ??= []).push({...text.fields, persistentID: id, internalEnabled: true});
    }
}
