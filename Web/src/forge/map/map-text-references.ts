import {getLanguage, hasMessage, t} from '../../shared/i18n/i18n.ts';
import {nativeNumber, nativeObject, nativeObjects, nativeString} from './map-native-values.ts';
import {zoneAliases} from './map-zone-alias.ts';
import type {MapProject, NativeBlock} from './map-types.ts';
import {isImmutableForgeJson, isRecord, errorMessage} from '../json.ts';
import {isTextResource, readTextResource, type TextLanguage} from '../text-resource.ts';

/** Author text keeps stable references; only the exported copy receives game numbers. */
export const zoneTextReference = (zoneId: string) => `{zone:${zoneId}}`;
const referencePattern = /\{zone:([^{}]+)\}/g;
/** A named placeholder (`{name}`, `{zone:…}`) left unfilled; a template's numbered `{1}`…`{8}` is the game's to fill, and so are the four a HUD text reads at run time (`{value}`, `{max}`, `{percent}`, `{time}`). */
const placeholderPattern = /\{(?:zone:[^}]*|(?!(?:value|max|percent|time)\})[A-Za-z_]\w*)\}/;
const hasUnfilledPlaceholder = (value: string): boolean => placeholderPattern.test(value);

export function exportTranslation(key: string, params: Record<string, unknown> = {}, language = getLanguage()): string {
    if (!hasMessage(key, language)) throw new Error(t('mapExport.translationMissing', {}, language), {cause: {key, language}});
    const value = t(key, params, language);
    if (hasUnfilledPlaceholder(value)) throw new Error(t('mapExport.textPlaceholder', {}, language), {cause: {key, language}});
    return value;
}

export function resolveZoneText(text: string, aliases: ReadonlyMap<string, number>, language = getLanguage()): string {
    const value = text.replace(referencePattern, (_, id: string) => {
        const number = aliases.get(id);
        if (number === undefined) throw new Error(t('mapExport.textZoneMissing', {}, language), {cause: {zoneId: id}});
        return 'ZONE ' + number;
    });
    if (value.includes('{zone:')) throw new Error(t('mapExport.textZoneInvalid', {}, language));
    return value;
}

/** Author copy is literal; only explicit zone references receive game numbers. */
export function exportMapText(text: string, aliases: ReadonlyMap<string, number>, language = getLanguage()): string {
    return resolveMapText(text, aliases, language);
}
const resolveMapText = (text: string, aliases: ReadonlyMap<string, number>, language: string): string => {
    const value = resolveZoneText(text, aliases, language);
    if (hasUnfilledPlaceholder(value)) throw new Error(t('mapExport.textPlaceholder', {}, language));
    return value;
};

export function assertMapExportDocument(text: string, language: string): void {
    if (hasUnfilledPlaceholder(text)) throw new Error(t('mapExport.textPlaceholder', {}, language));
}

interface MapTextField {
    text: string;
    path: (string | number)[];
    language?: TextLanguage;
    objectId: string;
    kind: 'door' | 'terminal' | 'terminal-command' | 'text-resource';
    zoneId?: string;
    terminalIndex?: number;
    commandIndex?: number;
    field: string;
    expectedZones: string[];
}
const targetZone = (event: NativeBlock): string | null => {
    const ref = nativeObject(event.LocalIndex);
    return ref?.$ref === 'zone' && typeof ref.id === 'string' ? ref.id : null;
};

const textFreeBlocks = new WeakSet<object>();
/** These are existing free text fields, independent of runtime object/command identities. */
function mapTextFields(project: MapProject): MapTextField[] {
    const fields: MapTextField[] = [],
        known = new Map<string, Omit<MapTextField, 'text' | 'path' | 'language'>>(),
        openers = new Map<string, {zoneId: string; command: string}[]>();
    const copies = (value: unknown): string[] =>
        isTextResource(value)
            ? Object.values(readTextResource(value).texts).filter((text): text is string => text !== undefined)
            : typeof value === 'string'
              ? [value]
              : [];
    for (const [zoneIndex, zone] of project.zones.entries())
        for (const [terminalIndex, terminal] of nativeObjects(zone.nativeFields.TerminalPlacements).entries()) {
            const base = {objectId: zone.id, zoneId: zone.id, terminalIndex};
            const terminalPath = ['zones', zoneIndex, 'nativeFields', 'TerminalPlacements', terminalIndex];
            const add = (path: (string | number)[], field: string, expectedZones: string[], commandIndex?: number) => {
                known.set(JSON.stringify([...terminalPath, ...path]), {
                    ...base,
                    kind: commandIndex === undefined ? 'terminal' : 'terminal-command',
                    commandIndex,
                    field,
                    expectedZones
                });
            };
            for (const [commandIndex, command] of nativeObjects(terminal.UniqueCommands).entries()) {
                const events = nativeObjects(command.CommandEvents),
                    targets = [
                        ...new Set(
                            events.flatMap(event => {
                                const id = targetZone(event);
                                return id ? [id] : [];
                            })
                        )
                    ];
                for (const event of events)
                    if ([1, 2].includes(nativeNumber(event.Type) ?? -1)) {
                        const target = targetZone(event);
                        if (!target) continue;
                        const rows = openers.get(target) ?? [];
                        rows.push({zoneId: zone.id, command: nativeString(command.Command) ?? ''});
                        openers.set(target, rows);
                    }
                add(['UniqueCommands', commandIndex, 'CommandDesc'], 'map-authoring-panels.commandDescription', targets, commandIndex);
                for (const [lineIndex] of nativeObjects(command.PostCommandOutputs).entries())
                    add(
                        ['UniqueCommands', commandIndex, 'PostCommandOutputs', lineIndex, 'Output'],
                        'map-terminal-inspector.terminal.lineText',
                        targets,
                        commandIndex
                    );
            }
            const state = nativeObject(terminal.StartingStateData);
            if (state) {
                add(['StartingStateData', 'CustomInfoText'], 'map-terminal-inspector.terminal.startText', []);
                add(['StartingStateData', 'PasswordHintText'], 'map-terminal-inspector.terminal.hint', []);
            }
            for (const [logIndex, log] of nativeObjects(terminal.LocalLogFiles).entries())
                add(
                    ['LocalLogFiles', logIndex, 'FileContent'],
                    '',
                    copies(log.FileContent).some(text => /\bZONE\s+\d+\s*(?:终端|terminal)/i.test(text)) ? [zone.id] : []
                );
        }
    for (const [doorIndex, door] of project.doors.entries())
        if (door.lockText?.kind === 'custom') {
            const lock = door.lockText,
                zone = project.zones.find(zone => zone.entryDoorId === door.id),
                all = zone ? (openers.get(zone.id) ?? []) : [];
            const named = all.filter(row => row.command && copies(lock.text).some(text => text.includes(row.command))),
                related = named.length ? named : all;
            known.set(JSON.stringify(['doors', doorIndex, 'lockText', 'text']), {
                kind: 'door',
                objectId: door.id,
                field: 'map-door-unlock.doorUnlock.lockCustomText',
                expectedZones: [...new Set(related.map(row => row.zoneId))]
            });
        }
    // Known paths form a trie so the walk follows the document once; paths are linked
    // and only materialized for the few fields that are reported.
    type Known = Omit<MapTextField, 'text' | 'path' | 'language'>;
    const trie: PathTrie<Known> = pathTrie();
    for (const [key, context] of known) trie.set(JSON.parse(key) as (string | number)[], context);
    type Link = {parent: Link | null; key: string | number} | null;
    const materialize = (link: Link): (string | number)[] => {
        const path: (string | number)[] = [];
        for (let at = link; at; at = at.parent) path.push(at.key);
        return path.reverse();
    };
    const visit = (value: unknown, link: Link, node: PathTrie<Known> | undefined) => {
        const context = node?.value;
        if (isTextResource(value)) {
            const path = materialize(link);
            for (const [language, text] of Object.entries(readTextResource(value).texts))
                fields.push({
                    ...(context ?? {kind: 'text-resource', objectId: project.id, field: path.join('.'), expectedZones: []}),
                    path: [...path, 'texts', language],
                    language: language as TextLanguage,
                    text
                });
        } else if (typeof value === 'string' && context) fields.push({...context, path: materialize(link), text: value});
        else if (Array.isArray(value)) value.forEach((entry, index) => visit(entry, {parent: link, key: index}, node?.child(index)));
        else if (isRecord(value)) {
            const capability = typeof value.capabilityId === 'string' && isRecord(value.inputs) ? value.capabilityId : undefined;
            for (const [key, entry] of Object.entries(value)) {
                if (key === 'inputs' && capability && isRecord(entry)) {
                    const inputs: Link = {parent: link, key},
                        inputsNode = node?.child(key);
                    for (const [input, child] of Object.entries(entry)) visit(child, {parent: inputs, key: input}, inputsNode?.child(input));
                } else if (link === null && !node?.child(key) && isImmutableForgeJson(entry)) {
                    // A shared, deeply immutable block that no known path enters (the room archive every level carries)
                    // is walked once: what it yields depends on nothing else.
                    if (textFreeBlocks.has(entry as object)) continue;
                    const before = fields.length;
                    visit(entry, {parent: link, key}, undefined);
                    if (fields.length === before && entry !== null && typeof entry === 'object') textFreeBlocks.add(entry);
                } else visit(entry, {parent: link, key}, node?.child(key));
            }
        }
    };
    visit(project, null, trie);
    return fields;
}

interface PathTrie<T> {
    value?: T;
    child(key: string | number): PathTrie<T> | undefined;
    set(path: readonly (string | number)[], value: T): void;
}
function pathTrie<T>(): PathTrie<T> {
    const kids = new Map<string, PathTrie<T>>();
    const node: PathTrie<T> = {
        child: key => kids.get(String(key)),
        set(path, value) {
            if (!path.length) {
                node.value = value;
                return;
            }
            const key = String(path[0]);
            let next = kids.get(key);
            if (!next) {
                next = pathTrie<T>();
                kids.set(key, next);
            }
            next.set(path.slice(1), value);
        }
    };
    return node;
}

export function resolveMapProjectText(project: MapProject, language: string): MapProject {
    const aliases = zoneAliases(project),
        updates = pathTrie<string>();
    for (const field of mapTextFields(project)) updates.set(field.path, resolveMapText(field.text, aliases, language));
    // Only subtrees on an updated path are visited; every other subtree is kept by reference.
    const copy = (value: unknown, node: PathTrie<string> | undefined): unknown => {
        if (!node) return value;
        if (node.value !== undefined) return node.value;
        if (!Array.isArray(value) && !isRecord(value)) return value;
        let changed = false;
        const entries = Object.entries(value).map(([key, entry]) => {
            const next = copy(entry, node.child(key));
            changed ||= next !== entry;
            return [key, next];
        });
        return changed ? (Array.isArray(value) ? entries.map(([, entry]) => entry) : Object.fromEntries(entries)) : value;
    };
    return copy(project, updates) as MapProject;
}

interface MapTextProblem {
    code: string;
    text: string;
    severity: 'warning' | 'blocker';
    field: MapTextField;
}
export function mapTextProblems(project: MapProject, language = getLanguage()): MapTextProblem[] {
    const aliases = zoneAliases(project),
        problems: MapTextProblem[] = [];
    for (const field of mapTextFields(project)) {
        try {
            resolveMapText(field.text, aliases, language);
        } catch (error) {
            problems.push({code: 'zone-text-invalid', text: errorMessage(error), severity: 'blocker', field});
            continue;
        }
        const plain = field.text.replace(referencePattern, ''),
            numbers = [...plain.matchAll(/\bZONE\s+(\d+)\b/gi)].map(match => Number(match[1]));
        const expected = field.expectedZones.flatMap(id => {
            const number = aliases.get(id);
            return number === undefined ? [] : [number];
        });
        const stale = [...new Set(numbers.filter(number => (expected.length ? !expected.includes(number) : ![...aliases.values()].includes(number))))];
        if (stale.length)
            problems.push({
                code: 'zone-text-stale',
                severity: 'warning',
                field,
                text: t(
                    'mapReview.zoneTextStale',
                    {
                        written: stale.map(number => 'ZONE ' + number).join(' / '),
                        current: expected.length ? expected.map(number => 'ZONE ' + number).join(' / ') : t('mapReview.zoneTextNoMatch', {}, language)
                    },
                    language
                )
            });
    }
    return problems;
}
