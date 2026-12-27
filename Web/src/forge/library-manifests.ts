/** The website manifest of the public library ForgeCore, in four parts (core, UI, audio, visual).
 *
 *  `Mods/ForgeCore/web-manifest.forge` is generated from the library's own code by
 *  `Tools/Forge/build-library-manifests.ts` (the export tool in `Mods/Release/export-library-manifests`), so the
 *  editors answer "what does this library provide, and with which parameters" from the library itself instead of from a
 *  list typed into the website. A missing file stops the build at the import; a file of the wrong shape throws here, naming
 *  the field. Nothing falls back to a default. */
import manifestText from '../../../Mods/ForgeCore/web-manifest.forge?raw';
import {isRecord, isFiniteNumber} from './json.ts';
import {formatVersion} from './forge-version.ts';

const library = 'ForgeCore';

export interface LibraryParameter {
    name: string;
    /** A settings type (integer, number, number-or-range, boolean, choice, name, list, object, colour) or the C# type of a code parameter. */
    type: string;
    summary: string;
    required?: true;
    min?: number;
    max?: number;
    default?: unknown;
    values?: readonly string[];
    unit?: string;
}
export interface LibraryPatch {
    module: string;
    type: string;
    method: string;
}
export interface LibraryEntry {
    id: string;
    summary: string;
    name?: string;
    parameters?: readonly LibraryParameter[];
    details?: Readonly<Record<string, string | number | boolean>>;
    patches?: readonly LibraryPatch[];
}
export interface LibraryGroup {
    id: string;
    title: string;
    entries: readonly LibraryEntry[];
}
export interface LibraryPart {
    id: string;
    title: string;
    /** The C# namespace the part's types are in. */
    namespace: string;
    groups: readonly LibraryGroup[];
}
export interface LibraryManifest {
    kind: 'forge-library-manifest';
    schemaVersion: typeof formatVersion;
    library: typeof library;
    packageName: string;
    version: string;
    parts: readonly LibraryPart[];
}

class LibraryManifestError extends Error {
    constructor(library: string, path: string, problem: string) {
        super(`${library}/web-manifest.forge ${path}: ${problem}`);
    }
}

/** Reads the manifest, or throws an error that names the field and what is wrong with it. */
export function readLibraryManifest(value: unknown): LibraryManifest {
    const fail = (path: string, problem: string): never => {
        throw new LibraryManifestError(library, path, problem);
    };
    const record = (input: unknown, path: string, allowed: readonly string[]): Record<string, unknown> => {
        if (!isRecord(input)) return fail(path, 'is not an object');
        for (const key of Object.keys(input)) if (!allowed.includes(key)) fail(`${path}.${key}`, 'is not a field of the manifest format');
        return input;
    };
    const text = (input: unknown, path: string, empty = false): string =>
        typeof input === 'string' && (empty || input.length > 0) ? input : fail(path, 'is not' + (empty ? '' : ' a non-empty') + ' text');
    const list = (input: unknown, path: string): unknown[] => (Array.isArray(input) ? input : fail(path, 'is not a list'));
    const number = (input: unknown, path: string): number => (isFiniteNumber(input) ? input : fail(path, 'is not a number'));
    const unique = (ids: string[], path: string) => {
        const seen = new Set<string>();
        for (const id of ids) {
            if (seen.has(id)) fail(path, `lists '${id}' twice`);
            seen.add(id);
        }
    };

    const root = record(value, '', ['kind', 'schemaVersion', 'library', 'packageName', 'version', 'parts']);
    if (root.kind !== 'forge-library-manifest') fail('.kind', `must be 'forge-library-manifest', not ${JSON.stringify(root.kind)}`);
    if (root.schemaVersion !== formatVersion) fail('.schemaVersion', `is ${JSON.stringify(root.schemaVersion)}; this website reads format ${formatVersion}`);
    if (root.library !== library) fail('.library', `is ${JSON.stringify(root.library)}, expected '${library}'`);
    const packageName = text(root.packageName, '.packageName');
    if (packageName !== 'NAinfini-' + library) fail('.packageName', `is '${packageName}', expected 'NAinfini-${library}'`);
    const version = text(root.version, '.version');
    if (!/^\d+\.\d+\.\d+$/.test(version)) fail('.version', `'${version}' is not major.minor.patch`);
    const readGroups = (input: unknown, path: string): LibraryGroup[] =>
        list(input, path).map((rawGroup, groupIndex): LibraryGroup => {
            const at = `${path}[${groupIndex}]`;
            const group = record(rawGroup, at, ['id', 'title', 'entries']);
            const entries = list(group.entries, at + '.entries').map((rawEntry, entryIndex): LibraryEntry => {
                const where = `${at}.entries[${entryIndex}]`;
                const entry = record(rawEntry, where, ['id', 'summary', 'name', 'parameters', 'details', 'patches']);
                const parameters =
                    entry.parameters === undefined
                        ? undefined
                        : list(entry.parameters, where + '.parameters').map((rawParameter, parameterIndex): LibraryParameter => {
                              const here = `${where}.parameters[${parameterIndex}]`;
                              const parameter = record(rawParameter, here, ['name', 'type', 'summary', 'required', 'min', 'max', 'default', 'values', 'unit']);
                              const result: LibraryParameter = {
                                  name: text(parameter.name, here + '.name'),
                                  type: text(parameter.type, here + '.type'),
                                  summary: text(parameter.summary, here + '.summary', true)
                              };
                              if (parameter.required !== undefined) {
                                  if (parameter.required !== true) fail(here + '.required', 'must be true when present');
                                  result.required = true;
                              }
                              if (parameter.min !== undefined) result.min = number(parameter.min, here + '.min');
                              if (parameter.max !== undefined) result.max = number(parameter.max, here + '.max');
                              if (result.min !== undefined && result.max !== undefined && result.min > result.max) fail(here, 'has min above max');
                              if (parameter.default !== undefined) result.default = parameter.default;
                              if (parameter.values !== undefined)
                                  result.values = list(parameter.values, here + '.values').map((item, i) => text(item, `${here}.values[${i}]`));
                              if (parameter.unit !== undefined) result.unit = text(parameter.unit, here + '.unit');
                              return result;
                          });
                if (parameters)
                    unique(
                        parameters.map(row => row.name),
                        where + '.parameters'
                    );
                const result: LibraryEntry = {id: text(entry.id, where + '.id'), summary: text(entry.summary, where + '.summary')};
                if (entry.name !== undefined) result.name = text(entry.name, where + '.name');
                if (parameters) result.parameters = parameters;
                if (entry.details !== undefined) {
                    const details = record(entry.details, where + '.details', Object.keys(isRecord(entry.details) ? entry.details : {}));
                    for (const [key, item] of Object.entries(details))
                        if (!['string', 'number', 'boolean'].includes(typeof item)) fail(`${where}.details.${key}`, 'is not text, a number or true/false');
                    result.details = details as Record<string, string | number | boolean>;
                }
                if (entry.patches !== undefined)
                    result.patches = list(entry.patches, where + '.patches').map((rawPatch, patchIndex): LibraryPatch => {
                        const here = `${where}.patches[${patchIndex}]`;
                        const patch = record(rawPatch, here, ['module', 'type', 'method']);
                        return {
                            module: text(patch.module, here + '.module'),
                            type: text(patch.type, here + '.type'),
                            method: text(patch.method, here + '.method')
                        };
                    });
                return result;
            });
            if (!entries.length) fail(at + '.entries', 'is empty');
            unique(
                entries.map(row => row.id),
                at + '.entries'
            );
            return {id: text(group.id, at + '.id'), title: text(group.title, at + '.title'), entries};
        });
    const parts = list(root.parts, '.parts').map((rawPart, partIndex): LibraryPart => {
        const at = `.parts[${partIndex}]`;
        const part = record(rawPart, at, ['id', 'title', 'namespace', 'groups']);
        const groups = readGroups(part.groups, at + '.groups');
        if (!groups.length) fail(at + '.groups', 'is empty');
        unique(
            groups.map(row => row.id),
            at + '.groups'
        );
        return {id: text(part.id, at + '.id'), title: text(part.title, at + '.title'), namespace: text(part.namespace, at + '.namespace'), groups};
    });
    if (!parts.length) fail('.parts', 'is empty');
    unique(
        parts.map(row => row.id),
        '.parts'
    );
    return {kind: 'forge-library-manifest', schemaVersion: formatVersion, library, packageName, version, parts};
}

/** The library's manifest. */
export const libraryManifest: LibraryManifest = Object.freeze(readLibraryManifest(JSON.parse(manifestText)));
