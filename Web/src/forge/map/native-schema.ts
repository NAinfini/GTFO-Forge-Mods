import {assertForgeJson, freezeForgeJson, isRecord} from '../json.ts';
import {defineDataResource} from '../lib/data-resource.ts';
import {formatVersion} from '../forge-version.ts';
/**
 * The imported GTFO schema tables: what fields a native datablock type has, which enum a field takes
 * and what a value means, which type a reference points at, and what a block id is called.
 *
 * The tables are `catalog/native/native-schema.json`, generated from GTFO Datablock Studio (MIT) and checked
 * against our own revision-34873 dump by `Tools/Forge/import-native-schema.ts`. They are fetched on
 * demand: an editor that needs a dropdown awaits {@link loadNativeSchema} once before it reads them,
 * and the first screen never pays for half a megabyte of field names. Every accessor below is
 * synchronous after that so a render pass never awaits, and every one throws instead of returning an
 * empty answer when the table has not been loaded — a silently field-less editor is worse than a loud
 * one.
 *
 * `type` in the signatures below is a datablock type (`WardenObjective`) or a nested class
 * (`WardenObjectiveEventData`); `path` walks into nested classes and list items as `A.B`, `A[].B` or
 * `A[0].B`, or as a segment array.
 */

export type NativeFieldKind = 'scalar' | 'builtin' | 'localizedText' | 'enum' | 'ref' | 'object' | 'list' | 'unknown';

/** One field: `type` is the concrete type — scalar/builtin token, enum name, reference target, class name. */
export interface NativeSchemaField {
    name: string;
    kind: NativeFieldKind;
    type: string;
    /** Present on `list`: the item's own description (`name` is empty). */
    item?: NativeSchemaField;
    /** Present on an enum that is a bit set, so a value may combine members. */
    flags?: true;
}
export interface NativeEnumMember {
    /** `null` when the game uses the value and the upstream tables cannot name it. */
    name: string | null;
    value: number;
    dumpOnly?: true;
}
export interface NativeEnum {
    isFlags: boolean;
    open?: true;
    members: NativeEnumMember[];
}
export interface NativeSchemaType {
    fields: NativeSchemaField[];
}
export interface NativeNameIndex {
    /** True when every row was compared against our own block of the same id. */
    verified: boolean;
    rows: [number, string][];
}
export interface NativeSchemaFile {
    format: 'infini-gtfo-native-schema';
    version: typeof formatVersion;
    generatedBy: string;
    gameRevision: number;
    source: {
        upstreamUrl: string;
        upstreamCommit: string;
        upstreamFiles: string[];
        license: string;
        copyright: string;
        typeListUrl: string;
        typeListCommit: string;
        dump: {file: string; sha256: string};
    };
    types: Record<string, NativeSchemaType>;
    classes: Record<string, NativeSchemaType>;
    enums: Record<string, NativeEnum>;
    names: Record<string, NativeNameIndex>;
}

const nativeFieldKinds: readonly NativeFieldKind[] = ['scalar', 'builtin', 'localizedText', 'enum', 'ref', 'object', 'list', 'unknown'];
const hasShape = (value: Record<string, unknown>, required: readonly string[], optional: readonly string[] = []): boolean =>
    required.every(key => Object.hasOwn(value, key)) && Object.keys(value).every(key => required.includes(key) || optional.includes(key));
const stringList = (value: unknown): value is string[] => Array.isArray(value) && value.every(entry => typeof entry === 'string');
const fieldKind = (value: unknown): value is NativeFieldKind => typeof value === 'string' && nativeFieldKinds.some(kind => kind === value);
const schemaField = (value: unknown): value is NativeSchemaField => {
    if (
        !isRecord(value) ||
        !hasShape(value, ['name', 'kind', 'type'], ['item', 'flags']) ||
        typeof value.name !== 'string' ||
        !fieldKind(value.kind) ||
        typeof value.type !== 'string'
    )
        return false;
    return (value.item === undefined || schemaField(value.item)) && (value.flags === undefined || value.flags === true);
};
const schemaType = (value: unknown): value is NativeSchemaType =>
    isRecord(value) && hasShape(value, ['fields']) && Array.isArray(value.fields) && value.fields.every(schemaField);
const enumMember = (value: unknown): value is NativeEnumMember =>
    isRecord(value) &&
    hasShape(value, ['name', 'value'], ['dumpOnly']) &&
    (value.name === null || typeof value.name === 'string') &&
    typeof value.value === 'number' &&
    Number.isSafeInteger(value.value) &&
    (value.dumpOnly === undefined || value.dumpOnly === true);
const schemaEnum = (value: unknown): value is NativeEnum =>
    isRecord(value) &&
    hasShape(value, ['isFlags', 'members'], ['open']) &&
    typeof value.isFlags === 'boolean' &&
    (value.open === undefined || value.open === true) &&
    Array.isArray(value.members) &&
    value.members.every(enumMember);
const nameIndex = (value: unknown): value is NativeNameIndex =>
    isRecord(value) &&
    hasShape(value, ['verified', 'rows']) &&
    typeof value.verified === 'boolean' &&
    Array.isArray(value.rows) &&
    value.rows.every(row => Array.isArray(row) && row.length === 2 && typeof row[0] === 'number' && Number.isSafeInteger(row[0]) && typeof row[1] === 'string');
const recordOf = <T>(value: unknown, entry: (candidate: unknown) => candidate is T): value is Record<string, T> =>
    isRecord(value) && Object.values(value).every(entry);

function assertNativeSchemaFile(value: unknown): asserts value is NativeSchemaFile {
    assertForgeJson(value, 'native schema');
    if (
        !isRecord(value) ||
        !hasShape(value, ['format', 'version', 'generatedBy', 'gameRevision', 'source', 'types', 'classes', 'enums', 'names']) ||
        value.format !== 'infini-gtfo-native-schema' ||
        value.version !== formatVersion ||
        typeof value.generatedBy !== 'string' ||
        typeof value.gameRevision !== 'number' ||
        !Number.isSafeInteger(value.gameRevision) ||
        !isRecord(value.source) ||
        !hasShape(value.source, ['upstreamUrl', 'upstreamCommit', 'upstreamFiles', 'license', 'copyright', 'typeListUrl', 'typeListCommit', 'dump']) ||
        typeof value.source.upstreamUrl !== 'string' ||
        typeof value.source.upstreamCommit !== 'string' ||
        !stringList(value.source.upstreamFiles) ||
        typeof value.source.license !== 'string' ||
        typeof value.source.copyright !== 'string' ||
        typeof value.source.typeListUrl !== 'string' ||
        typeof value.source.typeListCommit !== 'string' ||
        !isRecord(value.source.dump) ||
        !hasShape(value.source.dump, ['file', 'sha256']) ||
        typeof value.source.dump.file !== 'string' ||
        typeof value.source.dump.sha256 !== 'string' ||
        !/^[a-f0-9]{64}$/.test(value.source.dump.sha256) ||
        !recordOf(value.types, schemaType) ||
        !recordOf(value.classes, schemaType) ||
        !recordOf(value.enums, schemaEnum) ||
        !recordOf(value.names, nameIndex)
    )
        throw Error('NATIVE_SCHEMA_INVALID');
}
const nativeSchemaResource = defineDataResource('data/native/native-schema.json', value => {
    assertNativeSchemaFile(value);
    return freezeForgeJson(value);
});

/** Loads the tables once; a failed request is retried by the next caller. */
export function loadNativeSchema(): Promise<NativeSchemaFile> {
    return nativeSchemaResource.load();
}

function schema(): NativeSchemaFile {
    return nativeSchemaResource.get();
}

const containerOf = (type: string): NativeSchemaType | undefined => schema().types[type] ?? schema().classes[type];

/**
 * One path as segments; `A[].B`, `A[0].B` and `A.0.B` all walk through the list item. A list index
 * carries no schema information — a list has one item description — so a purely numeric segment is
 * dropped. That is what lets a walker that owns its own indices (`Zones.0.LightSettings`) ask this
 * module the same question as a caller that writes the documented `Zones[0].LightSettings`.
 */
export function nativePathSegments(path: string | readonly (string | number)[]): string[] {
    const text = typeof path === 'string' ? path : path.join('.');
    return text
        .split('.')
        .map(segment => segment.replace(/\[[^\]]*\]/g, ''))
        .filter(segment => segment.length > 0 && !/^\d+$/.test(segment));
}

/** The fields a type or nested class declares, in the game's own order; `[]` when it has none. */
export function nativeFieldsOf(type: string): NativeSchemaField[] {
    return containerOf(type)?.fields ?? [];
}

/** The fields of a nested class (an object field or a list item). A class may share its name with a datablock type
 *  (`Loot` is both a table and the class of its `LootCollection` entries); a nested field always means the class. */
export function nativeClassFieldsOf(type: string): NativeSchemaField[] {
    return (schema().classes[type] ?? schema().types[type])?.fields ?? [];
}

const fieldIndexes = new WeakMap<NativeSchemaField[], Map<string, NativeSchemaField>>();
function namedField(fields: NativeSchemaField[], name: string): NativeSchemaField | undefined {
    let index = fieldIndexes.get(fields);
    if (!index) {
        index = new Map();
        // Preserve Array.find's first-match behavior, even if an imported table repeats a name.
        for (const field of fields) if (!index.has(field.name)) index.set(field.name, field);
        fieldIndexes.set(fields, index);
    }
    return index.get(name);
}
// Paths come from authored documents too. Bound their memory independently of document size.
const fieldPaths = new Map<string, NativeSchemaField | null>();
const fieldPathLimit = 4096;

/**
 * The field a path names, or `null` when the type, a segment or an intermediate container is unknown
 * (a scalar has no fields, so a path through one has no answer). A list segment yields the list item's
 * own description, which is how a dropdown for `EventsOnActivate[].Type` finds its enum.
 */
export function nativeField(type: string, path: string | readonly (string | number)[]): NativeSchemaField | null {
    const text = typeof path === 'string' ? path : path.join('.');
    if (typeof type !== 'string' || type.length + text.length > 2048) return resolveNativeField(type, text);
    // Array indices carry no schema information. Key the same path for every list row;
    // otherwise a large native table evicts the field index on each complete traversal.
    const canonical = /\[|(?:^|\.)\d+(?:\.|$)|^\.|\.\.|\.$/.test(text) ? nativePathSegments(text).join('.') : text;
    const key = type.length + ':' + type + canonical;
    if (fieldPaths.has(key)) return fieldPaths.get(key)!;
    const result = resolveNativeField(type, canonical);
    if (fieldPaths.size >= fieldPathLimit) fieldPaths.delete(fieldPaths.keys().next().value!);
    fieldPaths.set(key, result);
    return result;
}
function resolveNativeField(type: string, path: string): NativeSchemaField | null {
    const segments = nativePathSegments(path);
    if (!segments.length) return null;
    let fields = nativeFieldsOf(type);
    for (const [index, segment] of segments.entries()) {
        // A datablock type that shares its name with a nested class also answers for the class's members (field id `Loot.m_type`).
        const field = namedField(fields, segment) ?? (index === 0 ? namedField(nativeClassFieldsOf(type), segment) : undefined);
        if (!field) return null;
        if (index === segments.length - 1) return field;
        if (field.kind === 'object') fields = nativeClassFieldsOf(field.type);
        else if (field.kind === 'list') fields = field.item ? (field.item.kind === 'object' ? nativeClassFieldsOf(field.item.type) : [field.item]) : [];
        else return null;
    }
    return null;
}

/** One enum's members and whether a value may combine them (`flags`) or go beyond them (`open`). */
export function nativeEnum(name: string): NativeEnum | null {
    return schema().enums[name] ?? null;
}

/**
 * What a value means: the member's name, the members a `flags` value combines (ascending by value), or
 * `null` when the enum is unknown or the value is not one the table can name — a value the game uses
 * but upstream cannot name (a `dumpOnly` member) has no name and is reported as `null` rather than
 * mislabelled, so the caller shows the raw number.
 */
export function nativeEnumLabel(name: string, value: number): string | string[] | null {
    const definition = nativeEnum(name);
    if (!definition || !Number.isSafeInteger(value)) return null;
    const exact = definition.members.find(member => member.value === value);
    if (exact) return exact.name;
    if (!definition.isFlags) return null;
    // The game writes a flag value as a plain combination and also as `~member` (a negative number
    // whose bits above the member mask are all set); inside the mask both describe the same set.
    const mask = definition.members.reduce((all, member) => all | (member.value > 0 ? member.value : 0), 0);
    if ((value & ~mask) !== 0 && (~value & ~mask) !== 0) return null;
    let rest = value & mask;
    const names: string[] = [];
    for (const member of definition.members) {
        if (member.value <= 0 || (rest & member.value) !== member.value) continue;
        if (member.name === null) return null;
        rest &= ~member.value;
        names.push(member.name);
    }
    return rest === 0 ? names : null;
}

/**
 * The datablock type a reference field points at, or `null` when the path is not a reference.
 *
 * Three field shapes are references, and the schema is the only place that decides it:
 * a `ref` field carries the target type; a `localizedText` field carries a `Text` block id in its
 * numeric form (and a literal string in its other form, which no caller rewrites); a list of `ref`
 * items carries the item's target type. A path that walks into a list answers with the item's
 * target because a list has one item description, so the walkers can ask about `A[3]` exactly as
 * they ask about `A`. A list of `localizedText` items is a list of Text references.
 */
export function nativeRefTarget(type: string, path: string | readonly (string | number)[]): string | null {
    const field = nativeField(type, path);
    if (!field) return null;
    if (field.kind === 'ref') return field.type;
    if (field.kind === 'localizedText') return 'Text';
    if (field.kind === 'list' && field.item?.kind === 'ref') return field.item.type;
    if (field.kind === 'list' && field.item?.kind === 'localizedText') return 'Text';
    return null;
}

/**
 * The datablock types we write and therefore renumber: the 24 types our own revision-34873 dump owns
 * (`Source/map-workshop/native-datablocks.json`) plus `EnemyDetection` and `EnemySFX`, which the game data
 * build publishes from the same `resources.assets`. `Item` is also the immutable item catalog the supply
 * editor reads; `EnemyBalancing`/`EnemyMovement`/`EnemyBehavior`/`EnemyDetection`/`EnemySFX` are the blocks an
 * authored enemy variant copies when its values in them differ from its source. A reference to a type outside this list keeps its
 * vanilla ID — the export never writes that type, so its blocks cannot move, and rewriting the number
 * would point the reference at nothing.
 */
export const EXPORTED_NATIVE_TYPES: readonly string[] = Object.freeze([
    'Rundown',
    'LevelLayout',
    'WardenObjective',
    'FogSettings',
    'ChainedPuzzle',
    'ChainedPuzzleType',
    'Dimension',
    'ComplexResourceSet',
    'EnemyPopulation',
    'EnemyGroup',
    'Enemy',
    'EnemyBalancing',
    'EnemyMovement',
    'EnemyBehavior',
    'EnemyDetection',
    'EnemySFX',
    'SurvivalWaveSettings',
    'SurvivalWavePopulation',
    'ExpeditionBalance',
    'LightSettings',
    'Item',
    'ConsumableDistribution',
    'BigPickupDistribution',
    'Loot',
    'Text',
    'PlayerDialog'
]);

let exportedTypes: Set<string> | undefined;

/** The exported types as a set, for the membership test below. */
function nativeExportedTypes(): Set<string> {
    return (exportedTypes ??= new Set(EXPORTED_NATIVE_TYPES));
}

/**
 * The class of the level object an expedition editor edits. It is a class, not a `Rundown` block: the
 * editors name that object `'Rundown'`/`0` because it is the expedition's level slot, and that name has
 * no matching schema fields, so the walkers that carry it ask the schema as this class instead.
 */
export const EXPEDITION_NATIVE_TYPE = 'ExpeditionInTierData';

/**
 * The reference an authored field actually is: the schema's reference target, but only when we export
 * that target. A reference to a type we do not write (`Text.CharacterMetaData`,
 * `Zones[].StaticSpawnDataContainers[].StaticSpawnDataId`) is `null` here, which keeps its vanilla ID
 * through renumbering instead of rewriting it to a block id the export never allocates.
 */
export function nativeReferenceTarget(type: string, path: string | readonly (string | number)[]): string | null {
    const target = nativeRefTarget(type === 'Rundown' ? EXPEDITION_NATIVE_TYPE : type, path);
    return target && nativeExportedTypes().has(target) ? target : null;
}

const nameIndexes = new Map<string, Map<number, string>>();

/** What a block id is called. For the types our own dump owns this is our own block's name; see `names[].verified`. */
export function nativeBlockName(type: string, id: number): string | null {
    const cached = nameIndexes.get(type);
    if (cached) return cached.get(id) ?? null;
    const rows = new Map<number, string>(schema().names[type]?.rows ?? []);
    nameIndexes.set(type, rows);
    return rows.get(id) ?? null;
}

/**
 * The neutral value of a field's kind — 0 for a number, a reference or a localized text id, `''` for a
 * string, `false` for a boolean, `[]` for a list, the lowest member for an enum and the empty set for
 * a flags enum. Anything whose neutral value the schema cannot state (`object`, `builtin`, `unknown`)
 * answers `null` instead of a guess: a business default (which wave, which fog) is not the schema's to
 * decide.
 */
export function nativeDefaultFor(type: string, path: string | readonly (string | number)[]): number | string | boolean | unknown[] | null {
    const field = nativeField(type, path);
    if (!field) return null;
    switch (field.kind) {
        case 'scalar':
            if (field.type === 'String') return '';
            if (field.type === 'Boolean') return false;
            return 0;
        case 'localizedText':
        case 'ref':
            return 0;
        case 'list':
            return [];
        case 'enum': {
            const definition = nativeEnum(field.type);
            if (!definition) return null;
            return field.flags ? 0 : definition.members.length ? definition.members[0].value : null;
        }
        default:
            return null;
    }
}

const builtinComponents: Readonly<Record<string, readonly string[]>> = {
    Vector2: ['x', 'y'],
    Vector3: ['x', 'y', 'z'],
    Vector4: ['x', 'y', 'z', 'w'],
    Color: ['r', 'g', 'b', 'a']
};

function canonicalField(field: NativeSchemaField, current: unknown): unknown {
    switch (field.kind) {
        // The game's own tables write an unset text as `""`; the field is a text id, whose unset form is 0.
        case 'localizedText':
            return current === '' ? 0 : current;
        // A Unity vector serializer also emits its read-only properties (`magnitude`, `sqrMagnitude`, `normalized`);
        // the native block has no such member, so only the components are kept.
        case 'builtin': {
            const components = builtinComponents[field.type];
            if (components && isRecord(current)) for (const key of Object.keys(current)) if (!components.includes(key)) delete current[key];
            return current;
        }
        case 'object':
            if (isRecord(current)) canonicalizeNativeValue(field.type, current);
            return current;
        case 'list':
            return field.item && Array.isArray(current) ? current.map(item => canonicalField(field.item!, item)) : current;
        default:
            return current;
    }
}

/**
 * Rewrites a native block (or nested class value) in place to the one form each schema field type has on
 * the wire: an unset localized text is the id 0, and a vector or color carries only its components.
 * Fields the schema does not know are left alone — they are the author's to fix, never silently dropped.
 */
export function canonicalizeNativeValue(type: string, value: Record<string, unknown>): void {
    for (const field of nativeFieldsOf(type)) if (Object.hasOwn(value, field.name)) value[field.name] = canonicalField(field, value[field.name]);
}
