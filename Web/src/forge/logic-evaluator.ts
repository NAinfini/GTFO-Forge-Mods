import type {CapabilityDefinition, GraphPort, JsonValue} from './contracts.ts';
import {portCardinality, resolveGraphContract, validateGraphParameters, validatePortLiteral} from './graph-schema.ts';
import {isEvaluatedTier} from './contracts.ts';
import type {EntityReference, TargetWorld} from './target-contracts.ts';
import {targetingBudgets} from './target-contracts.ts';
import {reference} from './target-schema.ts';
import {indexTargetWorld} from './targeting.ts';
import {requireRuntime, runtimeFields} from './runtime-fields.ts';
import {assertForgeJson, isFiniteNumber} from './json.ts';

/** The names one evaluated kind implements, in the same spelling the dispatch below reads. The
 *  editor asks this before offering a preview: a card with no implementation here runs only in
 *  game, so it says so instead of failing the author's click. Add a name here in the same change
 *  as the dispatch branch it names. */
const implementedEvaluations: Record<string, ReadonlySet<string>> = {
    selector: new Set(['instigator', 'players', 'enemies', 'shape_overlap', 'nearest']),
    condition: new Set(['compare', 'all']),
    modifier: new Set(['constant', 'add', 'clamp', 'random_range', 'element_at'])
};
/** Whether the editor may offer a value preview for one node. */
export function logicPreviewIsImplemented(capabilityId: string, kind: string): boolean {
    const name = capabilityId.split('.').at(-1);
    return name !== undefined && (implementedEvaluations[kind]?.has(name) ?? false);
}
const key = (ref: EntityReference) => JSON.stringify([ref.worldEpoch, ref.id, ref.lifeEpoch]);
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const json = (value: unknown): JsonValue => JSON.parse(JSON.stringify(value));
const distinct = (values: readonly EntityReference[]) => [...new Map(values.map(ref => [key(ref), ref])).values()];
const stable = (values: readonly EntityReference[]) => distinct(values).sort((a, b) => compare(key(a), key(b)));
function random(seed: number) {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let value = Math.imul(state ^ (state >>> 15), 1 | state);
        value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
}
/** Entities come from the world sample; every other value obeys the same contract as a typed literal. */
function checkValue(value: unknown, port: GraphPort, at: string) {
    if (value === null) {
        requireRuntime(port.nullable, at + ' cannot be null');
        return;
    }
    if (port.type === 'entity') reference(value, at);
    else validatePortLiteral(value as JsonValue, {...port, cardinality: 'one'}, at);
}
/** Cardinality is checked before the value contract; a set is never a single value. */
function checkPort(value: unknown, port: GraphPort) {
    const at = 'preview value ' + port.id;
    if (portCardinality(port) === 'many') {
        requireRuntime(Array.isArray(value) && value.length <= targetingBudgets.candidates, 'Preview target budget exceeded');
        for (const item of value) checkValue(item, {...port, nullable: false}, at);
        return;
    }
    checkValue(value, port, at);
}
function comparison(a: number, b: number, operator: unknown, tolerance: number) {
    requireRuntime(tolerance >= 0, 'Comparison tolerance must not be negative');
    switch (operator) {
        case 'eq':
            return Math.abs(a - b) <= tolerance;
        case 'ne':
            return Math.abs(a - b) > tolerance;
        case 'lt':
            return a < b - tolerance;
        case 'lte':
            return a <= b + tolerance;
        case 'gt':
            return a > b + tolerance;
        case 'gte':
            return a >= b - tolerance;
        default:
            throw Error('Unsupported comparison operator: ' + String(operator));
    }
}
/** Text and entities compare by order, as the game does (`ScalarNodes.Compare`): text by ordinal rank, an entity
 *  by id, then world epoch, then life epoch. Neither takes a tolerance. */
const ordinal = (a: string, b: string) => (a === b ? 0 : a < b ? -1 : 1);
const entityOrder = (a: EntityReference, b: EntityReference) => ordinal(a.id, b.id) || a.worldEpoch - b.worldEpoch || a.lifeEpoch - b.lifeEpoch;
export interface LogicPreview {
    kind: 'preview-only';
    outputs: Record<string, JsonValue>;
    notes: string[];
}
/** Authoring preview. It covers both evaluated tiers — `pure` reads nothing, `query` reads the world
 *  sample it is handed — and never registers a handler, schedules a game event or commits an effect.
 *  A query step whose inputs are complete and which reads no world (a set union of two explicit
 *  lists, say) previews without a sample; one that needs the world fails at the read, not here. */
export function evaluatePrimitive(
    definition: CapabilityDefinition | undefined,
    parameters: Record<string, JsonValue>,
    inputs: Record<string, JsonValue>,
    world?: TargetWorld,
    promotions: readonly string[] = []
): LogicPreview {
    const meta = definition?.graph && resolveGraphContract(definition.graph, parameters, promotions),
        capabilityId = definition?.id ?? '';
    requireRuntime(definition && meta && isEvaluatedTier(meta.execution), 'Node requires a runtime scheduler/handler; no pure preview is implemented');
    assertForgeJson(inputs, 'preview inputs');
    runtimeFields(
        inputs,
        [],
        'preview inputs',
        meta.inputs.map(port => port.id)
    );
    validateGraphParameters(parameters, meta.parameters, capabilityId);
    for (const port of meta.inputs) {
        requireRuntime(port.optional || Object.hasOwn(inputs, port.id), 'Missing preview input: ' + port.id);
        if (Object.hasOwn(inputs, port.id)) checkPort(inputs[port.id], port);
    }
    // A promoted value parameter arrives as an input with the same id.
    const setting = (id: string): JsonValue => (Object.hasOwn(parameters, id) ? parameters[id] : inputs[id]);
    const v = (id: string) => {
        const value = inputs[id];
        requireRuntime(isFiniteNumber(value), 'Invalid numeric preview input: ' + id);
        return value;
    };
    const list = (id: string): EntityReference[] => {
        const value = inputs[id];
        requireRuntime(Array.isArray(value), 'Invalid entity-list preview input: ' + id);
        return value.map((item, index) => {
            reference(item, `preview input ${id}[${index}]`);
            return item;
        });
    };
    const entity = (id: string): EntityReference | null => {
        const value = inputs[id];
        if (value === null) return null;
        reference(value, 'preview input ' + id);
        return value;
    };
    const bounded = (id: string, minimum: number, maximum: number) => {
        const value = v(id);
        requireRuntime(Number.isSafeInteger(value) && value >= minimum && value <= maximum, `${id} is outside ${minimum}…${maximum}`);
        return value;
    };
    const positive = (id: string) => {
        requireRuntime(v(id) > 0, id + ' must be positive');
        return v(id);
    };
    const seed = (id: string) => bounded(id, 0, 4294967295);
    const ordered = (low: string, high: string) => requireRuntime(v(low) <= v(high), 'Reversed preview interval');
    const notes: string[] = [];
    let value: unknown;
    let index: ReturnType<typeof indexTargetWorld> | undefined;
    const current = () => {
        requireRuntime(world, 'A complete explicit world sample is required');
        return (index ??= indexTargetWorld(world));
    };
    const resolve = (ref: EntityReference) => {
        const row = current().entities.get(ref.id);
        requireRuntime(row && key(row.ref) === key(ref), 'Stale preview entity: ' + ref.id + ' is not the named world/life epoch');
        return row;
    };
    const distance = (a: readonly number[], b: readonly number[]) => {
        const d = Math.hypot(...a.map((n, i) => n - b[i]));
        requireRuntime(Number.isFinite(d), 'Preview distance overflow');
        return d;
    };
    const maxTargets = () => bounded('max_targets', 1, targetingBudgets.targets);
    /** `players` and `enemies` are the wired-free form of the relation filter: they read every
     *  entity of one kind and keep the ones the relation names, measured from the sample's owner
     *  role because those nodes carry no anchor input. A selector that already narrowed a candidate
     *  list (an area, a chain) feeds `filter` instead, which takes its anchor explicitly, so no node
     *  both reads the world and takes candidates it did not choose. */
    const kindSelection = (kind: string) => stable([...current().entities.values()].filter(row => row.kind === kind).map(row => row.ref));
    const name = capabilityId.split('.').at(-1)!;
    if (definition.kind === 'selector') {
        if (name === 'instigator') {
            current();
            const ref = world!.actors.instigator;
            if (ref) resolve(ref);
            else requireRuntime(meta.outputs[0].nullable, 'Explicit context actor is missing: ' + name);
            value = ref ?? null;
        } else if (name === 'players' || name === 'enemies') {
            value = kindSelection(name === 'players' ? 'player' : 'enemy');
        } else if (name === 'shape_overlap') {
            const center = inputs.center as number[],
                extents = inputs.extents as number[],
                shape = setting('shape') as string;
            const inside: Record<string, (p: readonly number[]) => boolean> = {
                sphere: p => distance(p, center) <= positive('radius'),
                // Apex at the centre, opening along `direction`; `angle` is the half opening and `radius` the length.
                cone: p => {
                    const axis = inputs.direction as number[] | undefined;
                    requireRuntime(Array.isArray(axis) && axis.length === 3 && axis.every(Number.isFinite), 'A cone needs a direction');
                    const length = Math.hypot(...axis),
                        half = bounded('angle', 0, 180);
                    requireRuntime(length > 0 && half > 0, 'A cone needs a direction with length and a half opening above zero');
                    const d = distance(p, center);
                    if (d > positive('radius')) return false;
                    return d === 0 || p.reduce((sum, n, i) => sum + ((n - center[i]) * axis[i]) / length, 0) >= d * Math.cos((half * Math.PI) / 180);
                },
                cylinder: p => Math.hypot(p[0] - center[0], p[2] - center[2]) <= positive('radius') && Math.abs(p[1] - center[1]) <= positive('height') / 2,
                capsule: p => {
                    const half = Math.max(positive('height') / 2 - positive('radius'), 0),
                        dy = Math.max(Math.abs(p[1] - center[1]) - half, 0);
                    return Math.hypot(p[0] - center[0], dy, p[2] - center[2]) <= v('radius');
                },
                // Extents are half sizes along world axes.
                box: p => p.every((n, i) => Math.abs(n - center[i]) <= extents[i])
            };
            requireRuntime(Object.hasOwn(inside, shape), 'Shape needs level data and has no pure preview: ' + shape);
            // The candidate list is the whole query surface: each reference resolves to the current
            // world's own entity, and a stale or missing one stops the query instead of vanishing.
            value = stable(
                list('candidates')
                    .map(resolve)
                    .filter(row => inside[shape](row.position))
                    .map(row => row.ref)
            );
        } else if (name === 'nearest') {
            // `direction` reads one distance ordering from either end; ties break on the stable
            // reference key in both, so a tie picks the same row whichever end is asked for.
            const from = resolve(entity('anchor')!).position,
                count = maxTargets(),
                rank = (parameters.direction ?? 'nearest') === 'nearest' ? 1 : -1;
            value = stable(list('candidates'))
                .map(ref => ({ref, d: distance(resolve(ref).position, from)}))
                .sort((a, b) => rank * (a.d - b.d) || compare(key(a.ref), key(b.ref)))
                .slice(0, count)
                .map(row => row.ref);
        } else throw Error('Pure selector preview is unavailable: ' + capabilityId);
        if (Array.isArray(value) && !value.length && Object.hasOwn(parameters, 'empty'))
            requireRuntime(parameters.empty !== 'fail', 'Empty selection rejected by its empty policy');
    } else if (definition.kind === 'condition') {
        switch (name) {
            // The game's own rules: option values and flags answer equal or not equal only; text, entities, option
            // values and flags take no tolerance; an integer comparison needs whole operands; a missing tolerance is 0.
            case 'compare': {
                const type = setting('value_type') ?? 'number';
                if (type !== 'number' && type !== 'integer') requireRuntime(!Object.hasOwn(inputs, 'tolerance'), 'Only a number comparison takes a tolerance');
                if (type === 'enum' || type === 'boolean') {
                    requireRuntime(inputs.operator === 'eq' || inputs.operator === 'ne', 'An option value or a flag only compares equal or not equal');
                    value = (inputs.left === inputs.right) === (inputs.operator === 'eq');
                } else if (type === 'string' || type === 'entity') {
                    const order = type === 'string' ? ordinal(inputs.left as string, inputs.right as string) : entityOrder(entity('left')!, entity('right')!);
                    value = comparison(order, 0, inputs.operator, 0);
                } else {
                    if (type === 'integer')
                        requireRuntime(Number.isInteger(v('left')) && Number.isInteger(v('right')), 'An integer comparison requires whole operands');
                    value = comparison(v('left'), v('right'), inputs.operator, Object.hasOwn(inputs, 'tolerance') ? v('tolerance') : 0);
                }
                break;
            }
            case 'all': {
                // One logic card: an unwritten `operation` is its first member, `all`; `not` reads A alone.
                const flags = meta.inputs.map(port => inputs[port.id] === true),
                    operation = parameters.operation ?? 'all';
                value = operation === 'all' ? flags.every(Boolean) : operation === 'any' ? flags.some(Boolean) : !flags[0];
                break;
            }
            default:
                throw Error('Pure condition preview is unavailable: ' + capabilityId);
        }
    } else {
        switch (name) {
            case 'constant':
                value = setting('value');
                break;
            case 'add': {
                // One calculation card: an unwritten optional parameter is its first member. The folds
                // start from A in wiring order; absolute and round read A alone.
                const values = meta.inputs.map(port => v(port.id)),
                    operation = parameters.operation ?? 'add';
                const divide = (dividend: number, divisor: number) => {
                    if (divisor !== 0) return dividend / divisor;
                    const policy = parameters.zero_policy ?? 'reject';
                    requireRuntime(policy !== 'reject', 'Division by zero');
                    return policy === 'zero' ? 0 : dividend;
                };
                const rounding = {floor: Math.floor, ceil: Math.ceil, nearest: Math.round, truncate: Math.trunc};
                const folds: Record<string, (a: number, b: number) => number> = {
                    add: (a, b) => a + b,
                    subtract: (a, b) => a - b,
                    multiply: (a, b) => a * b,
                    divide,
                    minimum: (a, b) => Math.min(a, b),
                    maximum: (a, b) => Math.max(a, b)
                };
                if (operation === 'round') {
                    value = rounding[(parameters.mode ?? 'floor') as keyof typeof rounding](values[0]);
                    requireRuntime(Number.isSafeInteger(value), 'Invalid integer input: a rounded result must be a safe integer');
                } else value = operation === 'absolute' ? Math.abs(values[0]) : values.reduce(folds[operation as string]);
                break;
            }
            case 'clamp':
                ordered('minimum', 'maximum');
                value = Math.max(v('minimum'), Math.min(v('maximum'), v('value')));
                break;
            case 'random_range': {
                ordered('minimum', 'maximum');
                // With no seed the game draws anew for every trigger event; the preview shows one sample draw.
                const weight = random(inputs.seed === undefined || inputs.seed === null ? 0 : seed('seed'))();
                value = v('minimum') * (1 - weight) + v('maximum') * weight;
                break;
            }
            case 'element_at': {
                // A computed index is rounded down, as the game does.
                const items = inputs.items as JsonValue[],
                    at = Math.floor(v('index')),
                    policy = parameters.clamp;
                requireRuntime(items.length > 0, 'An empty list has no item to take.');
                requireRuntime(Number.isSafeInteger(at), 'Invalid number input: index');
                requireRuntime(policy !== 'refuse' || (at >= 0 && at < items.length), 'The index is outside the list');
                const wrapped = at % items.length;
                value = items[policy === 'wrap' ? (wrapped < 0 ? wrapped + items.length : wrapped) : Math.min(Math.max(at, 0), items.length - 1)];
                break;
            }
            default:
                throw Error('Pure modifier preview is unavailable: ' + capabilityId);
        }
    }
    checkPort(value, meta.outputs[0]);
    return {kind: 'preview-only', outputs: {[meta.outputs[0].id]: json(value)}, notes};
}
