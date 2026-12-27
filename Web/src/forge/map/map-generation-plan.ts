import {z} from 'zod';
import {canonicalResourceJson} from '../json.ts';
import {sha256Bytes} from '../lib/hash.ts';
import {isRelativeFile} from '../lib/posix-path.ts';
import {formatVersion, forgeVersionMeets} from '../forge-version.ts';

/** Frozen generation input, after package block remapping. No MapProject compiler or game hooks here. */
export const mapGenerationPath = 'forge/map-generation.forge';
/** Same resource key the room workshop gives a Forge blank room (blank-room-design blankRoomResourceKey). */
const forgeRoomResourcePath = /^Assets\/Forge\/Rooms\/[a-zA-Z0-9._-]+\/[a-f0-9]{64}\.prefab$/;
export const generationRefusalCodes = [
    'gen-format',
    'gen-pin-mismatch',
    'gen-plan-conflict',
    'gen-layout-owner',
    'gen-reference-missing',
    'gen-resource-missing',
    'gen-resource-load-failed',
    'gen-cancelled',
    'gen-stale-generation',
    'gen-grid-range',
    'gen-work-budget',
    'gen-room-overlap',
    'gen-rotation-invalid',
    'gen-connection-mismatch',
    'gen-height-family',
    'gen-sequence-exhausted',
    'gen-sequence-address-unsupported',
    'gen-source-room',
    'gen-source-area',
    'gen-source-expander',
    'gen-expander-busy',
    'gen-source-cycle',
    'gen-area-identity',
    'gen-descriptor-incomplete',
    'gen-area-order',
    'gen-area-seed-count',
    'gen-area-count-unsatisfied',
    'gen-coverage-unsatisfied',
    'gen-cell-missing',
    'gen-cell-owner-conflict',
    'gen-cell-owner-inconsistent',
    'gen-root-invalid',
    'gen-dimension-mismatch',
    'gen-dimension-empty',
    'gen-footprint-ambiguous',
    'gen-cell-register-failed',
    'gen-stage-invalid',
    'gen-native-exception',
    'gen-determinism-mismatch',
    'gen-recovery-mismatch',
    'gen-connection-height',
    'gen-connection-incompatible',
    'gen-custom-plug-door',
    'gen-dimension-unsupported',
    'gen-exit-ambiguous',
    'gen-exit-mismatch',
    'gen-exit-missing',
    'gen-exit-occupied',
    'gen-expansion-count-unsatisfied',
    'gen-grid-cell-unsupported',
    'gen-resource-subcomplex',
    'gen-resource-unloaded',
    'gen-root-role-unsupported',
    'gen-source-door-required',
    'gen-source-unavailable',
    'gen-static-room-unsupported',
    'gen-static-zone-unsupported',
    'gen-placement-unsolved'
] as const;
export type GenerationRefusalCode = (typeof generationRefusalCodes)[number];
export class GenerationRefusal extends Error {
    constructor(
        public readonly code: GenerationRefusalCode,
        public readonly path: string
    ) {
        super(`${code}: ${path}`);
    }
}
// This structural schema is mirrored by MapGenerationPlan.cs; semantic references are checked below.
const zero = (n: number) => (n === 0 ? 0 : n);
const integer = (min: number, max: number) => z.number().int().min(min).max(max).transform(zero);
const index = integer(0, 0x7fffffff),
    uint32 = integer(0, 0xffffffff),
    int32 = integer(-0x80000000, 0x7fffffff);
const float = z
    .number()
    .transform(n => zero(Math.fround(n)))
    .pipe(z.number());
/** Yaw in degrees about +Y, any real in [0,360); 0 faces +Z, 90 faces +X. */
const yaw = z
    .number()
    .refine(n => n >= 0 && n < 360, 'gen-rotation-invalid')
    .transform(zero);
const text = z.string().refine(validText);
const path = text.refine(validPath);
const level = text.refine(v => /^(0|[1-9]\d*):[A-E]:(0|[1-9]\d*)$/.test(v) && Number(v.split(':')[0]) <= 0xffffffff && Number(v.split(':')[2]) <= 0x7fffffff);
const hash = text.regex(/^[a-f0-9]{64}$/);
const range = z.strictObject({start: index, count: index}),
    identity = z.strictObject({id: text, revision: text}),
    block = z.strictObject({input: index, block: index});
const cell = z.strictObject({x: int32, z: int32}),
    position = z.strictObject({x: float, y: float, z: float});
const seed = z.union([
    z.strictObject({mode: z.literal('native')}),
    z.strictObject({mode: z.literal('fixed'), type: z.literal('uint32'), value: uint32}),
    z.strictObject({mode: z.literal('fixed'), type: z.literal('int32'), value: int32})
]);
const rotation = z.discriminatedUnion('mode', [
    z.strictObject({mode: z.literal('native')}),
    z.strictObject({mode: z.literal('absolute'), yaw}),
    z.strictObject({mode: z.literal('relative'), yaw, sourceRoom: index}),
    z.strictObject({mode: z.literal('random'), candidates: z.array(yaw)})
]);
const resource = z.strictObject({
    index,
    id: text,
    revision: text,
    /** 'forge-room': a Forge room recipe that ForgeMap builds and registers in this ComplexResourceSet: a blank room (a custom
     *  geomorph or the start elevator) or a changed original room rebuilt from its own geomorph (the vanilla room's category). */
    origin: z.enum(['vanilla', 'forge-room']),
    complexResourceSet: block,
    subComplex: text,
    shard: text,
    prefabPath: path.refine(v => v.startsWith('Assets/')),
    category: z.enum(['room', 'custom-geomorph', 'elevator', 'connection', 'cap', 'divider']),
    descriptor: z.strictObject({
        id: text,
        revision: text,
        sha256: hash,
        footprint: z.array(cell),
        exits: z.array(z.strictObject({index, id: text, hierarchyPath: path, position, yaw})),
        areas: z.array(identity)
    })
});
const dimension = z.strictObject({
    index,
    id: text,
    level: index,
    nativeAddress: int32,
    dimensionBlock: block.nullable(),
    /** The whole owning native input is frozen by its byteLength / sha256 admission pin. */
    levelGenConfig: z.strictObject({
        input: index,
        owner: z.strictObject({kind: z.literal('ComplexResourceSet'), id: uint32}),
        fieldPath: z.literal('LevelGenConfig')
    }),
    rootRoom: index,
    resourceSet: block,
    extraResources: z.array(index),
    // 'arena' is read so the semantic check can refuse it with its own code.
    mode: z.enum(['native', 'static', 'arena']),
    enabled: z.boolean(),
    zones: range
});
const room = z.strictObject({
    index,
    id: text,
    room: identity,
    zone: index,
    resource: index,
    rootRole: z.enum(['none', 'zone', 'dimension', 'elevator']),
    placement: z.strictObject({space: z.enum(['zone-root', 'dimension-grid']), x: int32, z: int32, offsetX: float, offsetZ: float}).nullable(),
    rotation,
    height: float.nullable(),
    parentConnection: index.nullable(),
    sourceExit: index.nullable(),
    areaRules: range,
    /** Parts of the room's recipe this instance does not build: the panels its connections' doors would stand behind (contract §3.2 I-DOCK). Left out when there are none. */
    removedParts: z.array(text).optional()
});
const unpairedExit = z.strictObject({
    index,
    id: text,
    room: index,
    exit: index,
    treatment: z.enum(['cap', 'divider', 'open']),
    resource: index.nullable()
});
/** A loop: two free doorways that meet on the grid, outside the connection tree. `resource` is the connector the seam settled on, null for the game's choice. */
const link = z.strictObject({
    index,
    id: text,
    fromRoom: index,
    fromExit: index,
    toRoom: index,
    toExit: index,
    door: z.enum(['none', 'weak']),
    resource: index.nullable()
});
const roomAddressMap = z.strictObject({
    source: identity,
    areas: z.array(z.strictObject({source: identity, target: identity})),
    exits: z.array(z.strictObject({source: text, target: text}))
});
const sequence = z.discriminatedUnion('kind', [
    z.strictObject({
        index,
        id: text,
        zone: index,
        kind: z.literal('room'),
        cycle: z.boolean(),
        elements: z.array(z.strictObject({resource: index, addresses: z.array(roomAddressMap)}))
    }),
    z.strictObject({index, id: text, zone: index, kind: z.literal('connection'), cycle: z.boolean(), elements: z.array(index)}),
    z.strictObject({index, id: text, zone: index, kind: z.literal('height'), cycle: z.boolean(), elements: z.array(float)})
]);
const operation = z.strictObject({
    index,
    id: text,
    kind: z.enum(['load-resource', 'create-dimension', 'place-room', 'order-areas', 'connect', 'finish-exit', 'expand', 'verify-cells']),
    table: z.enum(['resources', 'dimensions', 'rooms', 'areaRules', 'connections', 'unpairedExits', 'zones']),
    input: index,
    stage: z.enum(['resources', 'dimensions', 'rooms', 'areas', 'connections', 'expansion', 'ownership']),
    ordinal: uint32,
    prerequisites: range,
    author: index
});
const authorMap = z.strictObject({
    index,
    id: text,
    work: identity,
    dimensionId: text.nullable(),
    zoneId: text.nullable(),
    roomId: text.nullable(),
    connectionId: text.nullable(),
    exitId: text.nullable(),
    areaId: text.nullable(),
    field: text
});
const generationPlanSchema = z.strictObject({
    kind: z.literal('forge-map-generation'),
    schemaVersion: z.literal(formatVersion),
    package: z.strictObject({id: text, version: text.regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/)}),
    source: identity,
    runtime: z.strictObject({id: text, major: uint32, minMinor: uint32}),
    generationFormat: z.strictObject({id: z.literal('forge-map-generation'), version: z.literal(formatVersion)}),
    nativeInputs: z.array(
        z.strictObject({
            index,
            id: text,
            path,
            byteLength: integer(0, Number.MAX_SAFE_INTEGER),
            sha256: hash,
            ownerPackage: text,
            blocks: z.array(
                z.strictObject({index, kind: z.enum(['Rundown', 'LevelLayout', 'Dimension', 'LevelGenSettings', 'ComplexResourceSet', 'Coverage']), id: uint32})
            )
        })
    ),
    resources: z.array(resource),
    levels: z.array(
        z.strictObject({
            index,
            id: text,
            reference: level,
            nativeInputs: range,
            dimensions: range,
            zones: range,
            rooms: range,
            connections: range,
            operations: range
        })
    ),
    dimensions: z.array(dimension),
    zones: z.array(
        z.strictObject({
            index,
            id: text,
            dimension: index,
            layer: integer(0, 2),
            localIndex: int32,
            layout: block,
            rootRoom: index,
            rooms: range,
            connections: range,
            areaRules: range,
            source: z.strictObject({room: index, area: index, exit: index}).nullable(),
            stop: z.strictObject({
                areaCount: int32.nullable(),
                coverage: z.strictObject({minimum: float, maximum: float}).nullable(),
                expansionCount: int32.nullable()
            }),
            seeds: z.strictObject({zone: seed, marker: seed, light: seed})
        })
    ),
    rooms: z.array(room),
    connections: z.array(
        z.strictObject({
            index,
            id: text,
            fromRoom: index,
            fromExit: index,
            toRoom: index,
            toExit: index,
            door: z.enum(['native', 'none', 'weak', 'security', 'apex', 'bulkhead']),
            resource: index.nullable(),
            directions: z.strictObject({forward: index.nullable(), right: index.nullable(), backward: index.nullable(), left: index.nullable()}).nullable(),
            /** For native selection resource retains authored geometry evidence; it is not the runtime prefab. */
            selection: z.enum(['native', 'explicit']),
            heightFamily: z.enum(['same', 'single-drop', 'double-drop']),
            edge: z.enum(['internal', 'zone-entry']),
            cap: z.enum(['native', 'none']),
            noDoorProbability: float.nullable()
        })
    ),
    unpairedExits: z.array(unpairedExit),
    areaRules: z.array(z.strictObject({index, id: text, room: index, sourceAreas: z.array(identity), order: z.array(index), seeds: z.array(seed)})),
    sequences: z.array(sequence),
    operations: z.array(operation),
    authorMap: z.array(authorMap),
    /** Left out when the plan has no loops. */
    links: z.array(link).optional()
});
export type MapGenerationPlan = z.infer<typeof generationPlanSchema>;
type GenerationRange = z.infer<typeof range>;
export type GenerationBlockRef = z.infer<typeof block>;
export type GenerationSeed = z.infer<typeof seed>;
export type GenerationResource = z.infer<typeof resource>;
export type GenerationDimension = z.infer<typeof dimension>;
export type GenerationRotation = z.infer<typeof rotation>;
export type GenerationRoom = z.infer<typeof room>;
export type GenerationRoomAddressMap = z.infer<typeof roomAddressMap>;
export type GenerationOperation = z.infer<typeof operation>;
/** Structural read: a refused value names the first failing field as `$.rooms[2].rotation.yaw`. */
function shapeRead(value: unknown): MapGenerationPlan {
    const result = generationPlanSchema.safeParse(value);
    if (result.success) return result.data;
    const issue = result.error.issues[0]!;
    fail(
        '$' + issue.path.map(key => (typeof key === 'number' ? `[${key}]` : `.${String(key)}`)).join(''),
        issue.message === 'gen-rotation-invalid' ? 'gen-rotation-invalid' : 'gen-format'
    );
}

function fail(path: string, code: GenerationRefusalCode = 'gen-format'): never {
    throw new GenerationRefusal(code, path);
}
function validText(text: string): boolean {
    for (let i = 0; i < text.length; i++) {
        const n = text.charCodeAt(i);
        if (n < 32 || n === 127) return false;
        if (n >= 0xd800 && n <= 0xdbff) {
            const low = text.charCodeAt(++i);
            if (!(low >= 0xdc00 && low <= 0xdfff)) return false;
        } else if (n >= 0xdc00 && n <= 0xdfff) return false;
    }
    return text.length > 0 && text.trim() === text && text.normalize('NFC') === text;
}
function validPath(path: string): boolean {
    return validText(path) && isRelativeFile(path) && !/[%#]/.test(path);
}

/** JSON.parse alone loses duplicate properties. This parser checks them before constructing objects. */
function parseJson(text: string): unknown {
    let at = 0;
    const ws = () => {
        while (/[\x20\t\r\n]/.test(text[at] ?? '!')) at++;
    };
    function str(): string {
        const start = at++;
        while (at < text.length) {
            const c = text[at++];
            if (c === '\\') at++;
            else if (c === '"') {
                try {
                    return JSON.parse(text.slice(start, at)) as string;
                } catch {
                    fail('$');
                }
            }
        }
        return fail('$');
    }
    function val(depth: number): unknown {
        if (depth > 64) fail('$');
        ws();
        const c = text[at];
        if (c === '"') return str();
        if (c === '{' || c === '[') {
            at++;
            ws();
            const obj: Record<string, unknown> = Object.create(null),
                a: unknown[] = [];
            const end = c === '{' ? '}' : ']';
            if (text[at] === end) {
                at++;
                return c === '{' ? obj : a;
            }
            while (true) {
                ws();
                if (c === '{') {
                    if (text[at] !== '"') fail('$');
                    const key = str();
                    ws();
                    if (text[at++] !== ':' || Object.hasOwn(obj, key)) fail('$');
                    obj[key] = val(depth + 1);
                } else a.push(val(depth + 1));
                ws();
                if (text[at] === end) {
                    at++;
                    return c === '{' ? obj : a;
                }
                if (text[at++] !== ',') fail('$');
            }
        }
        const token = /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(text.slice(at))?.[0];
        if (!token) fail('$');
        at += token.length;
        return JSON.parse(token) as unknown;
    }
    const result = val(0);
    ws();
    if (at !== text.length) fail('$');
    return result;
}

export function readMapGenerationPlan(bytes: Uint8Array): MapGenerationPlan {
    let text: string;
    try {
        text = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(bytes);
    } catch {
        return fail('$');
    }
    const plan = shapeRead(parseJson(text));
    validateSemantics(plan);
    return plan;
}
export function validateMapGenerationPlan(plan: unknown): asserts plan is MapGenerationPlan {
    validateSemantics(shapeRead(plan));
}
function validateSemantics(plan: MapGenerationPlan): void {
    const tables = [
        'nativeInputs',
        'resources',
        'levels',
        'dimensions',
        'zones',
        'rooms',
        'connections',
        'unpairedExits',
        'areaRules',
        'sequences',
        'operations',
        'authorMap'
    ] as const;
    function unique(rows: readonly {id: string}[], path: string) {
        const seen = new Set<string>();
        for (const [index, row] of rows.entries()) {
            if (seen.has(row.id)) fail(`${path}[${index}].id`);
            seen.add(row.id);
        }
    }
    // Zones, rooms and their connection, exit, Area and sequence rows keep the author's identity, which is unique
    // inside one level only: a Rundown plan merges levels without renaming them (§4.5 M12), so those tables are
    // checked per level once their owner references are known to be in bounds.
    const levelOwned: readonly string[] = ['zones', 'rooms', 'connections', 'unpairedExits', 'areaRules', 'sequences'];
    for (const name of tables) {
        const rows = plan[name];
        if (!levelOwned.includes(name)) unique(rows, name);
        rows.forEach((r, i) => {
            if (r.index !== i) fail(`${name}[${i}].index`);
        });
    }
    function ref<T>(rows: readonly T[], index: number, path: string, code: GenerationRefusalCode = 'gen-reference-missing'): T {
        if (!Number.isInteger(index) || index < 0 || index >= rows.length) fail(path, code);
        return rows[index];
    }
    function indexes(range: GenerationRange, length: number, path: string): number[] {
        if (range.start > length || range.count > length - range.start) fail(path);
        return Array.from({length: range.count}, (_, i) => range.start + i);
    }
    function contains(r: GenerationRange, i: number): boolean {
        return i >= r.start && i - r.start < r.count;
    }
    function blockRef(b: GenerationBlockRef, kind: string, path: string) {
        const input = ref(plan.nativeInputs, b.input, path);
        const item = ref(input.blocks, b.block, path);
        if (item.kind !== kind) fail(path, 'gen-layout-owner');
        return item;
    }
    // Bounds first: malformed combinations must never reach a nested unchecked subscript.
    for (const d of plan.dimensions) {
        ref(plan.levels, d.level, `dimensions[${d.index}].level`);
        ref(plan.rooms, d.rootRoom, `dimensions[${d.index}].rootRoom`);
    }
    for (const z of plan.zones) {
        ref(plan.dimensions, z.dimension, `zones[${z.index}].dimension`);
        ref(plan.rooms, z.rootRoom, `zones[${z.index}].rootRoom`);
        if (z.source) ref(plan.rooms, z.source.room, `zones[${z.index}].source.room`, 'gen-source-room');
    }
    for (const r of plan.rooms) {
        ref(plan.zones, r.zone, `rooms[${r.index}].zone`);
        ref(plan.resources, r.resource, `rooms[${r.index}].resource`, 'gen-resource-missing');
        if (r.parentConnection !== null) ref(plan.connections, r.parentConnection, `rooms[${r.index}].parentConnection`);
        if (r.rotation.mode === 'relative') ref(plan.rooms, r.rotation.sourceRoom, `rooms[${r.index}].rotation.sourceRoom`, 'gen-source-room');
    }
    for (const c of plan.connections) {
        ref(plan.rooms, c.fromRoom, `connections[${c.index}].fromRoom`);
        ref(plan.rooms, c.toRoom, `connections[${c.index}].toRoom`);
        if (c.resource !== null) ref(plan.resources, c.resource, `connections[${c.index}].resource`, 'gen-resource-missing');
        if (c.directions)
            for (const [direction, resource] of Object.entries(c.directions))
                if (resource !== null) ref(plan.resources, resource, `connections[${c.index}].directions.${direction}`, 'gen-resource-missing');
    }
    for (const u of plan.unpairedExits) {
        ref(plan.rooms, u.room, `unpairedExits[${u.index}].room`);
        if (u.resource !== null) ref(plan.resources, u.resource, `unpairedExits[${u.index}].resource`, 'gen-resource-missing');
    }
    for (const a of plan.areaRules) ref(plan.rooms, a.room, `areaRules[${a.index}].room`);
    for (const q of plan.sequences) ref(plan.zones, q.zone, `sequences[${q.index}].zone`);
    for (const o of plan.operations) {
        ref<unknown>(plan[o.table], o.input, `operations[${o.index}].input`);
        ref(plan.authorMap, o.author, `operations[${o.index}].author`);
    }
    const zoneLevel = (z: number) => plan.dimensions[plan.zones[z].dimension].level,
        roomLevel = (r: number) => zoneLevel(plan.rooms[r].zone);
    const ownerLevel = {
        dimensions: (i: number) => plan.dimensions[i].level,
        zones: zoneLevel,
        rooms: roomLevel,
        connections: (i: number) => roomLevel(plan.connections[i].toRoom),
        unpairedExits: (i: number) => roomLevel(plan.unpairedExits[i].room),
        areaRules: (i: number) => roomLevel(plan.areaRules[i].room),
        sequences: (i: number) => zoneLevel(plan.sequences[i].zone)
    };
    for (const name of ['zones', 'rooms', 'connections', 'unpairedExits', 'areaRules', 'sequences'] as const) {
        const seen = new Set<string>();
        for (const [index, row] of plan[name].entries()) {
            const key = ownerLevel[name](index) + '\0' + row.id;
            if (seen.has(key)) fail(`${name}[${index}].id`);
            seen.add(key);
        }
    }
    // Portable paths fold ASCII case only; physical aliases and links belong to the safe package capture.
    const paths = new Set<string>();
    const blockIds = new Set<string>();
    const locators = new Set<string>();
    for (const n of plan.nativeInputs) {
        if (paths.has(n.path.replace(/[A-Z]/g, c => c.toLowerCase()))) fail(`nativeInputs[${n.index}].path`);
        paths.add(n.path.replace(/[A-Z]/g, c => c.toLowerCase()));
        n.blocks.forEach((b, i) => {
            if (b.index !== i) fail(`nativeInputs[${n.index}].blocks[${i}].index`);
            const key = `${b.kind}:${b.id}`;
            if (blockIds.has(key)) fail(`nativeInputs[${n.index}].blocks[${i}].id`);
            blockIds.add(key);
        });
    }
    for (const r of plan.resources) {
        const set = blockRef(r.complexResourceSet, 'ComplexResourceSet', `resources[${r.index}].complexResourceSet`),
            locator = JSON.stringify([set.id, r.subComplex, r.shard, r.prefabPath]);
        if (locators.has(locator)) fail(`resources[${r.index}].locator`);
        locators.add(locator);
        unique(r.descriptor.exits, `resources[${r.index}].descriptor.exits`);
        unique(r.descriptor.areas, `resources[${r.index}].descriptor.areas`);
        r.descriptor.exits.forEach((e, i) => {
            if (e.index !== i) fail(`resources[${r.index}].descriptor.exits[${i}].index`);
        });
        const cells = new Set<string>();
        for (const [cellIndex, c] of r.descriptor.footprint.entries()) {
            const key = `${c.x}:${c.z}`;
            if (cells.has(key)) fail(`resources[${r.index}].descriptor.footprint[${cellIndex}]`, 'gen-footprint-ambiguous');
            cells.add(key);
        }
        if (['room', 'custom-geomorph', 'elevator'].includes(r.category) && cells.size === 0)
            fail(`resources[${r.index}].descriptor.footprint`, 'gen-footprint-ambiguous');
        if (
            (r.origin === 'forge-room') !== forgeRoomResourcePath.test(r.prefabPath) ||
            (r.origin === 'forge-room' && r.category !== 'room' && r.category !== 'custom-geomorph' && r.category !== 'elevator')
        )
            fail(`resources[${r.index}].origin`);
    }
    const levelRefs = new Set<string>();
    for (const l of plan.levels) {
        if (levelRefs.has(l.reference)) fail(`levels[${l.index}].reference`);
        levelRefs.add(l.reference);
        for (const name of ['nativeInputs', 'dimensions', 'zones', 'rooms', 'connections', 'operations'] as const)
            indexes(l[name], plan[name].length, `levels[${l.index}].${name}`);
    }
    function parentRange(child: string, parent: string, r: GenerationRange, rows: readonly {index: number}[], belongs: (i: number) => boolean) {
        for (const i of indexes(r, rows.length, `${parent}.${child}`)) if (!belongs(i)) fail(`${parent}.${child}`, 'gen-layout-owner');
    }
    for (const d of plan.dimensions) {
        if ((d as {mode: string}).mode === 'arena') fail(`dimensions[${d.index}].mode`, 'gen-dimension-unsupported');
        if (d.nativeAddress === 22) fail(`dimensions[${d.index}].nativeAddress`, 'gen-dimension-unsupported');
    }
    for (const l of plan.levels)
        if (plan.dimensions.filter(d => d.level === l.index && d.nativeAddress === 0).length !== 1)
            fail(`levels[${l.index}].mainDimension`, 'gen-dimension-mismatch');
    for (const d of plan.dimensions) {
        const l = ref(plan.levels, d.level, `dimensions[${d.index}].level`);
        if (!contains(l.dimensions, d.index)) fail(`dimensions[${d.index}].level`, 'gen-layout-owner');
        if ((d.nativeAddress === 0) !== (d.dimensionBlock === null)) fail(`dimensions[${d.index}].dimensionBlock`, 'gen-dimension-mismatch');
        if (d.dimensionBlock !== null) blockRef(d.dimensionBlock, 'Dimension', `dimensions[${d.index}].dimensionBlock`);
        blockRef(d.resourceSet, 'ComplexResourceSet', `dimensions[${d.index}].resourceSet`);
        const config = d.levelGenConfig,
            input = ref(plan.nativeInputs, config.input, `dimensions[${d.index}].levelGenConfig`);
        const owner = input.blocks.find(b => b.kind === config.owner.kind && b.id === config.owner.id);
        if (!owner) fail(`dimensions[${d.index}].levelGenConfig.owner`, 'gen-reference-missing');
        if (config.input !== d.resourceSet.input || owner.index !== d.resourceSet.block) fail(`dimensions[${d.index}].levelGenConfig`, 'gen-layout-owner');
        for (const b of [d.dimensionBlock, config, d.resourceSet])
            if (b !== null && !contains(l.nativeInputs, b.input)) fail(`dimensions[${d.index}].nativeInputs`, 'gen-layout-owner');
        const root = ref(plan.rooms, d.rootRoom, `dimensions[${d.index}].rootRoom`);
        const zone = ref(plan.zones, root.zone, `dimensions[${d.index}].rootRoom`);
        if (zone.dimension !== d.index || !['dimension', 'elevator'].includes(root.rootRole)) fail(`dimensions[${d.index}].rootRoom`, 'gen-root-invalid');
        if (plan.dimensions.some(other => other.index < d.index && other.level === d.level && other.nativeAddress === d.nativeAddress))
            fail(`dimensions[${d.index}].nativeAddress`);
        if (new Set(d.extraResources).size !== d.extraResources.length) fail(`dimensions[${d.index}].extraResources`);
        for (const i of d.extraResources) ref(plan.resources, i, `dimensions[${d.index}].extraResources`);
        parentRange('zones', `dimensions[${d.index}]`, d.zones, plan.zones, i => plan.zones[i].dimension === d.index);
    }
    const zoneAddresses = new Set<string>();
    for (const z of plan.zones) {
        const d = ref(plan.dimensions, z.dimension, `zones[${z.index}].dimension`);
        if (!contains(plan.levels[d.level].zones, z.index)) fail(`zones[${z.index}].level`, 'gen-layout-owner');
        if (!contains(d.zones, z.index)) fail(`zones[${z.index}].dimension`, 'gen-layout-owner');
        const address = `${z.dimension}:${z.layer}:${z.localIndex}`;
        if (zoneAddresses.has(address)) fail(`zones[${z.index}].address`);
        zoneAddresses.add(address);
        blockRef(z.layout, 'LevelLayout', `zones[${z.index}].layout`);
        const l = plan.levels[d.level];
        if (!contains(l.nativeInputs, z.layout.input)) fail(`zones[${z.index}].layout`, 'gen-layout-owner');
        const root = ref(plan.rooms, z.rootRoom, `zones[${z.index}].rootRoom`);
        if (root.zone !== z.index || root.rootRole === 'none') fail(`zones[${z.index}].rootRoom`, 'gen-root-invalid');
        if (z.index === plan.rooms[d.rootRoom].zone) {
            if (root.index !== d.rootRoom || root.parentConnection !== null) fail(`zones[${z.index}].rootRoom`, 'gen-root-invalid');
        } else if (root.parentConnection !== null) {
            // A zone whose first room has no door attached has no entry connection: it grows from the parent's free exit the game picks,
            // and the room stands at its own place.
            const parent = plan.connections[root.parentConnection];
            if (!parent || parent.toRoom !== root.index || parent.edge !== 'zone-entry' || plan.rooms[parent.fromRoom].zone === z.index)
                fail(`zones[${z.index}].rootRoom`, 'gen-root-invalid');
        }
        parentRange('rooms', `zones[${z.index}]`, z.rooms, plan.rooms, i => plan.rooms[i].zone === z.index);
        parentRange('connections', `zones[${z.index}]`, z.connections, plan.connections, i => plan.rooms[plan.connections[i].toRoom]?.zone === z.index);
        parentRange('areaRules', `zones[${z.index}]`, z.areaRules, plan.areaRules, i => plan.rooms[plan.areaRules[i].room]?.zone === z.index);
        if (z.stop.coverage && (z.stop.coverage.minimum < 0 || z.stop.coverage.maximum < z.stop.coverage.minimum)) fail(`zones[${z.index}].stop.coverage`);
        if ((z.stop.areaCount !== null && z.stop.areaCount < 0) || (z.stop.expansionCount !== null && z.stop.expansionCount < 0))
            fail(`zones[${z.index}].stop`);
        if (z.source) {
            const r = ref(plan.rooms, z.source.room, `zones[${z.index}].source.room`, 'gen-source-room');
            const resource = ref(plan.resources, r.resource, `zones[${z.index}].source.resource`);
            ref(resource.descriptor.areas, z.source.area, `zones[${z.index}].source.area`, 'gen-source-area');
            ref(resource.descriptor.exits, z.source.exit, `zones[${z.index}].source.exit`, 'gen-source-expander');
            if (plan.zones[r.zone]?.dimension !== z.dimension) fail(`zones[${z.index}].source`, 'gen-dimension-mismatch');
        }
    }
    function noCycles(next: (i: number) => number | null, count: number, path: (index: number) => string) {
        const done = new Set<number>();
        for (let i = 0; i < count; i++) {
            const visiting = new Set<number>();
            let n: number | null = i;
            while (n !== null && !done.has(n)) {
                if (visiting.has(n)) fail(path(n), 'gen-source-cycle');
                visiting.add(n);
                n = next(n);
            }
            for (const n of visiting) done.add(n);
        }
    }
    noCycles(
        i => {
            const s = plan.zones[i].source;
            return s ? plan.rooms[s.room].zone : null;
        },
        plan.zones.length,
        i => `zones[${i}].source`
    );
    for (const r of plan.rooms) {
        const z = ref(plan.zones, r.zone, `rooms[${r.index}].zone`);
        if (!contains(plan.levels[plan.dimensions[z.dimension].level].rooms, r.index)) fail(`rooms[${r.index}].level`, 'gen-layout-owner');
        if (!contains(z.rooms, r.index)) fail(`rooms[${r.index}].zone`, 'gen-layout-owner');
        const resource = ref(plan.resources, r.resource, `rooms[${r.index}].resource`, 'gen-resource-missing');
        if (!['room', 'custom-geomorph', 'elevator'].includes(resource.category)) fail(`rooms[${r.index}].resource`, 'gen-resource-missing');
        if (r.rotation.mode === 'relative') {
            const source = ref(plan.rooms, r.rotation.sourceRoom, `rooms[${r.index}].rotation.sourceRoom`, 'gen-source-room');
            if (plan.zones[source.zone].dimension !== z.dimension) fail(`rooms[${r.index}].rotation`, 'gen-dimension-mismatch');
        }
        if (r.rotation.mode === 'random' && (r.rotation.candidates.length === 0 || new Set(r.rotation.candidates).size !== r.rotation.candidates.length))
            fail(`rooms[${r.index}].rotation`, 'gen-rotation-invalid');
        if (r.parentConnection !== null) {
            const c = ref(plan.connections, r.parentConnection, `rooms[${r.index}].parentConnection`);
            if (c.toRoom !== r.index) fail(`rooms[${r.index}].parentConnection`, 'gen-connection-mismatch');
            if (r.sourceExit !== c.toExit) fail(`rooms[${r.index}].sourceExit`, 'gen-connection-mismatch');
        } else if (r.sourceExit !== null) fail(`rooms[${r.index}].sourceExit`, 'gen-connection-mismatch');
        parentRange('areaRules', `rooms[${r.index}]`, r.areaRules, plan.areaRules, i => plan.areaRules[i].room === r.index);
    }
    noCycles(
        i => (plan.rooms[i].rotation.mode === 'relative' ? (plan.rooms[i].rotation as Extract<GenerationRotation, {mode: 'relative'}>).sourceRoom : null),
        plan.rooms.length,
        i => `rooms[${i}].rotation`
    );
    const exits = new Set<string>(),
        incoming = new Set<number>();
    for (const c of plan.connections) {
        const from = ref(plan.rooms, c.fromRoom, `connections[${c.index}].fromRoom`),
            to = ref(plan.rooms, c.toRoom, `connections[${c.index}].toRoom`);
        if (
            !contains(plan.levels[plan.dimensions[plan.zones[to.zone].dimension].level].connections, c.index) ||
            !contains(plan.zones[to.zone].connections, c.index)
        )
            fail(`connections[${c.index}].owner`, 'gen-layout-owner');
        if (from.index === to.index) fail(`connections[${c.index}].rooms`, 'gen-connection-mismatch');
        const a = ref(plan.zones, from.zone, `connections[${c.index}].fromZone`),
            b = ref(plan.zones, to.zone, `connections[${c.index}].toZone`);
        if (a.dimension !== b.dimension) fail(`connections[${c.index}].dimension`, 'gen-dimension-mismatch');
        for (const [r, e, field] of [
            [from, c.fromExit, 'fromExit'],
            [to, c.toExit, 'toExit']
        ] as const) {
            ref(plan.resources[r.resource].descriptor.exits, e, `connections[${c.index}].${field}`);
            const key = `${r.index}:${e}`;
            if (exits.has(key)) fail(`connections[${c.index}].${field}`, 'gen-connection-mismatch');
            exits.add(key);
        }
        if (incoming.has(c.toRoom) || to.parentConnection !== c.index) fail(`connections[${c.index}].toRoom`, 'gen-connection-mismatch');
        incoming.add(c.toRoom);
        if (from.zone === to.zone ? c.edge !== 'internal' : c.edge !== 'zone-entry' || b.rootRoom !== to.index)
            fail(`connections[${c.index}].edge`, 'gen-connection-mismatch');
        if (c.selection === 'explicit' && c.resource === null) fail(`connections[${c.index}].selection`, 'gen-connection-mismatch');
        if (c.resource !== null && ref(plan.resources, c.resource, `connections[${c.index}].resource`, 'gen-resource-missing').category !== 'connection')
            fail(`connections[${c.index}].resource`, 'gen-connection-mismatch');
        if (c.edge === 'zone-entry' && c.noDoorProbability !== null) fail(`connections[${c.index}].noDoorProbability`, 'gen-connection-mismatch');
        if (c.directions) {
            const values = Object.values(c.directions).filter((value): value is number => value !== null);
            if (
                values.length === 0 ||
                values.some(value => ref(plan.resources, value, `connections[${c.index}].directions`, 'gen-resource-missing').category !== 'connection')
            )
                fail(`connections[${c.index}].directions`, 'gen-connection-mismatch');
        }
    }
    for (const u of plan.unpairedExits) {
        const r = plan.rooms[u.room];
        ref(plan.resources[r.resource].descriptor.exits, u.exit, `unpairedExits[${u.index}].exit`);
        const key = `${u.room}:${u.exit}`;
        if (exits.has(key)) fail(`unpairedExits[${u.index}].exit`, 'gen-connection-mismatch');
        exits.add(key);
        if (u.treatment === 'open' ? u.resource !== null : u.resource === null || plan.resources[u.resource].category !== u.treatment)
            fail(`unpairedExits[${u.index}].resource`, 'gen-connection-mismatch');
    }
    const linkIds = new Set<string>();
    for (const [index, l] of (plan.links ?? []).entries()) {
        const path = `links[${index}]`;
        if (l.index !== index) fail(`${path}.index`);
        const from = ref(plan.rooms, l.fromRoom, `${path}.fromRoom`),
            to = ref(plan.rooms, l.toRoom, `${path}.toRoom`);
        if (from.index === to.index) fail(`${path}.rooms`, 'gen-connection-mismatch');
        if (plan.zones[from.zone].dimension !== plan.zones[to.zone].dimension) fail(`${path}.dimension`, 'gen-dimension-mismatch');
        const key = roomLevel(to.index) + '\0' + l.id;
        if (linkIds.has(key)) fail(`${path}.id`);
        linkIds.add(key);
        for (const [r, e, field] of [
            [from, l.fromExit, 'fromExit'],
            [to, l.toExit, 'toExit']
        ] as const) {
            ref(plan.resources[r.resource].descriptor.exits, e, `${path}.${field}`);
            const exit = `${r.index}:${e}`;
            if (exits.has(exit)) fail(`${path}.${field}`, 'gen-connection-mismatch');
            exits.add(exit);
        }
        if (l.resource !== null && ref(plan.resources, l.resource, `${path}.resource`, 'gen-resource-missing').category !== 'connection')
            fail(`${path}.resource`, 'gen-connection-mismatch');
    }
    noCycles(
        i => {
            const c = plan.rooms[i].parentConnection;
            return c === null ? null : plan.connections[c].fromRoom;
        },
        plan.rooms.length,
        i => `connections[${plan.rooms[i].parentConnection}].fromRoom`
    );
    for (const a of plan.areaRules) {
        const r = ref(plan.rooms, a.room, `areaRules[${a.index}].room`);
        const z = plan.zones[r.zone];
        if (!contains(r.areaRules, a.index) || !contains(z.areaRules, a.index)) fail(`areaRules[${a.index}].room`, 'gen-area-identity');
        const actual = plan.resources[r.resource].descriptor.areas;
        if (a.sourceAreas.length !== actual.length || a.sourceAreas.some((x, i) => x.id !== actual[i].id || x.revision !== actual[i].revision))
            fail(`areaRules[${a.index}].sourceAreas`, 'gen-area-identity');
        if (a.order.length !== actual.length || new Set(a.order).size !== actual.length || a.order.some(i => i >= actual.length))
            fail(`areaRules[${a.index}].order`, 'gen-area-order');
        if (a.seeds.length !== actual.length) fail(`areaRules[${a.index}].seeds`, 'gen-area-seed-count');
    }
    const sequences = new Set<string>();
    for (const s of plan.sequences) {
        const path = `sequences[${s.index}]`;
        ref(plan.zones, s.zone, `${path}.zone`);
        const k = `${s.zone}:${s.kind}`;
        if (sequences.has(k) || s.elements.length === 0) fail(path);
        sequences.add(k);
        if (s.kind === 'room')
            for (const [elementIndex, element] of s.elements.entries()) {
                const elementPath = `${path}.elements[${elementIndex}]`,
                    target = ref(plan.resources, element.resource, `${elementPath}.resource`, 'gen-resource-missing');
                if (!['room', 'custom-geomorph', 'elevator'].includes(target.category)) fail(`${elementPath}.resource`, 'gen-resource-missing');
                const sourceKeys = new Set<string>(),
                    zoneResources = new Set(plan.rooms.filter(room => room.zone === s.zone).map(room => room.resource));
                for (const [addressIndex, address] of element.addresses.entries()) {
                    const addressPath = `${elementPath}.addresses[${addressIndex}]`,
                        sourceMatches = plan.resources.filter(
                            r => zoneResources.has(r.index) && r.descriptor.id === address.source.id && r.descriptor.revision === address.source.revision
                        );
                    if (sourceMatches.length !== 1) fail(`${addressPath}.source`, 'gen-sequence-address-unsupported');
                    if (sourceKeys.has(address.source.id + '\0' + address.source.revision)) fail(`${addressPath}.source`, 'gen-sequence-address-unsupported');
                    sourceKeys.add(address.source.id + '\0' + address.source.revision);
                    const source = sourceMatches[0].descriptor,
                        areaSources = new Set<string>(),
                        areaTargets = new Set<string>(),
                        exitSources = new Set<string>(),
                        exitTargets = new Set<string>();
                    if (address.areas.length !== source.areas.length || address.areas.length !== target.descriptor.areas.length)
                        fail(`${addressPath}.areas`, 'gen-sequence-address-unsupported');
                    for (const [mapIndex, map] of address.areas.entries()) {
                        const a = map.source.id + '\0' + map.source.revision,
                            b = map.target.id + '\0' + map.target.revision;
                        if (
                            areaSources.has(a) ||
                            areaTargets.has(b) ||
                            !source.areas.some(x => x.id === map.source.id && x.revision === map.source.revision) ||
                            !target.descriptor.areas.some(x => x.id === map.target.id && x.revision === map.target.revision)
                        )
                            fail(`${addressPath}.areas[${mapIndex}]`, 'gen-sequence-address-unsupported');
                        areaSources.add(a);
                        areaTargets.add(b);
                    }
                    if (address.exits.length !== source.exits.length || address.exits.length !== target.descriptor.exits.length)
                        fail(`${addressPath}.exits`, 'gen-sequence-address-unsupported');
                    for (const [mapIndex, map] of address.exits.entries()) {
                        if (
                            exitSources.has(map.source) ||
                            exitTargets.has(map.target) ||
                            !source.exits.some(x => x.id === map.source) ||
                            !target.descriptor.exits.some(x => x.id === map.target)
                        )
                            fail(`${addressPath}.exits[${mapIndex}]`, 'gen-sequence-address-unsupported');
                        exitSources.add(map.source);
                        exitTargets.add(map.target);
                    }
                }
            }
        else if (s.kind === 'connection') {
            for (const [elementIndex, i] of s.elements.entries())
                if (ref(plan.resources, i, `${path}.elements[${elementIndex}]`, 'gen-resource-missing').category !== 'connection')
                    fail(`${path}.elements[${elementIndex}]`, 'gen-resource-missing');
        }
    }
    const opKinds: Record<GenerationOperation['kind'], [GenerationOperation['table'], GenerationOperation['stage']]> = {
        'load-resource': ['resources', 'resources'],
        'create-dimension': ['dimensions', 'dimensions'],
        'place-room': ['rooms', 'rooms'],
        'order-areas': ['areaRules', 'areas'],
        connect: ['connections', 'connections'],
        'finish-exit': ['unpairedExits', 'connections'],
        expand: ['zones', 'expansion'],
        'verify-cells': ['rooms', 'ownership']
    };
    const stages = ['resources', 'dimensions', 'rooms', 'areas', 'connections', 'expansion', 'ownership'];
    const ordinals = new Set<string>(),
        previousByLevel = new Map<number, number>();
    for (const o of plan.operations) {
        const owners = plan.levels.filter(l => contains(l.operations, o.index));
        if (owners.length !== 1) fail(`operations[${o.index}].owner`, 'gen-layout-owner');
        const level = owners[0],
            [table, stage] = opKinds[o.kind];
        if (o.table !== table || o.stage !== stage) fail(`operations[${o.index}].stage`, 'gen-stage-invalid');
        const now = stages.indexOf(stage),
            previous = previousByLevel.get(level.index) ?? -1;
        if (now < previous) fail(`operations[${o.index}].stage`, 'gen-stage-invalid');
        previousByLevel.set(level.index, now);
        ref<unknown>(plan[table], o.input, `operations[${o.index}].input`);
        const ownerIndex =
            table === 'dimensions'
                ? plan.dimensions[o.input].level
                : table === 'zones'
                  ? plan.dimensions[plan.zones[o.input].dimension].level
                  : table === 'rooms'
                    ? plan.dimensions[plan.zones[plan.rooms[o.input].zone].dimension].level
                    : table === 'connections'
                      ? plan.dimensions[plan.zones[plan.rooms[plan.connections[o.input].toRoom].zone].dimension].level
                      : table === 'unpairedExits'
                        ? plan.dimensions[plan.zones[plan.rooms[plan.unpairedExits[o.input].room].zone].dimension].level
                        : table === 'areaRules'
                          ? plan.dimensions[plan.zones[plan.rooms[plan.areaRules[o.input].room].zone].dimension].level
                          : level.index;
        if (ownerIndex !== level.index) fail(`operations[${o.index}].owner`, 'gen-layout-owner');
        ref(plan.authorMap, o.author, `operations[${o.index}].author`);
        const key = `${o.kind}:${o.ordinal}`;
        if (ordinals.has(key)) fail(`operations[${o.index}].ordinal`);
        ordinals.add(key);
        for (const p of indexes(o.prerequisites, plan.operations.length, `operations[${o.index}].prerequisites`))
            if (p >= o.index) fail(`operations[${o.index}].prerequisites`, 'gen-source-cycle');
    }
    for (const l of plan.levels) {
        parentRange('zones', `levels[${l.index}]`, l.zones, plan.zones, i => plan.dimensions[plan.zones[i].dimension].level === l.index);
        parentRange('rooms', `levels[${l.index}]`, l.rooms, plan.rooms, i => contains(l.zones, plan.rooms[i].zone));
        parentRange('connections', `levels[${l.index}]`, l.connections, plan.connections, i => contains(l.rooms, plan.connections[i].toRoom));
    }
    for (const a of plan.authorMap) {
        if (a.work.id !== plan.source.id || a.work.revision !== plan.source.revision) fail(`authorMap[${a.index}].work`, 'gen-pin-mismatch');
        // A row that names its dimension resolves its zone, room and connection inside that dimension's level.
        const level = a.dimensionId === null ? null : (plan.dimensions.find(d => d.id === a.dimensionId)?.level ?? null);
        const owned = (table: 'dimensions' | 'zones' | 'rooms' | 'connections', index: number) => level === null || ownerLevel[table](index) === level;
        for (const [name, table] of [
            ['dimensionId', 'dimensions'],
            ['zoneId', 'zones'],
            ['roomId', 'rooms'],
            ['connectionId', 'connections']
        ] as const) {
            if (a[name] !== null && !plan[table].some((r, i) => r.id === a[name] && owned(table, i)))
                fail(`authorMap[${a.index}].${name}`, 'gen-reference-missing');
        }
        if (a.exitId !== null || a.areaId !== null) {
            const room = plan.rooms.find((r, i) => r.id === a.roomId && owned('rooms', i));
            if (!room) fail(`authorMap[${a.index}].roomId`, 'gen-reference-missing');
            const d = plan.resources[room.resource].descriptor;
            if ((a.exitId !== null && !d.exits.some(e => e.id === a.exitId)) || (a.areaId !== null && !d.areas.some(e => e.id === a.areaId)))
                fail(`authorMap[${a.index}].descriptor`, 'gen-reference-missing');
        }
    }
}

/** Key order is UTF-16 ordinal; table and list order is semantic, never sorted or silently remapped. UTF-8, no BOM/newline. */
export function writeMapGenerationPlan(plan: MapGenerationPlan): Uint8Array {
    const normalized = shapeRead(plan);
    validateSemantics(normalized);
    return new TextEncoder().encode(canonicalResourceJson(normalized));
}

interface GenerationAdmission {
    pins: {runtimeId: string; runtimeVersion: string};
    files: readonly {path: string; bytes: Uint8Array; isLink: boolean; ownerPackage: string}[];
    layoutOwners: readonly {input: number; block: number; levelReference: string; dimensionAddress: number; ownerPackage: string}[];
}
/** Admission consumes captured bytes and link evidence from the existing safe package reader; it performs no path traversal. */
export async function admitMapGenerationPlan(plan: MapGenerationPlan, context: GenerationAdmission): Promise<void> {
    validateMapGenerationPlan(plan);
    const p = context.pins;
    if (plan.runtime.id !== p.runtimeId || !forgeVersionMeets(p.runtimeVersion, `${plan.runtime.major}.${plan.runtime.minMinor}.0`))
        fail('pins', 'gen-pin-mismatch');
    for (const n of plan.nativeInputs) {
        const matches = context.files.filter(f => f.path === n.path);
        if (matches.length !== 1) fail(n.path, 'gen-reference-missing');
        const f = matches[0];
        if (f.isLink) fail(n.path);
        if (f.ownerPackage !== n.ownerPackage) fail(n.path, 'gen-layout-owner');
        const hash = await generationSha256(f.bytes);
        if (f.bytes.length !== n.byteLength || hash !== n.sha256) fail(n.path, 'gen-pin-mismatch');
    }
    for (const z of plan.zones) {
        const d = plan.dimensions[z.dimension],
            level = plan.levels[d.level];
        const owners = context.layoutOwners.filter(
            o =>
                o.input === z.layout.input &&
                o.block === z.layout.block &&
                o.levelReference === level.reference &&
                o.dimensionAddress === d.nativeAddress &&
                o.ownerPackage === plan.nativeInputs[z.layout.input].ownerPackage
        );
        if (owners.length !== 1) fail('layoutOwners', 'gen-layout-owner');
    }
}
export async function generationSha256(bytes: Uint8Array): Promise<string> {
    const hash = await sha256Bytes(bytes);
    return hash;
}
