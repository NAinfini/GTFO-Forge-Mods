import {defineDataResource} from './lib/data-resource.ts';
import {vanillaNativeRowReference} from './vanilla-native-values.ts';
export {vanillaNativeRow} from './vanilla-native-values.ts';
import {t} from '../shared/i18n/i18n.ts';
import {vanillaContextAxis, vanillaContextLabel, type VanillaReadingAxis} from './vanilla-context-label.ts';
import {propertyValueText} from './property-value.ts';
import {enemyPartTranslationKey} from './enemy/enemy-part-copy.ts';
import {formatNumber} from '../shared/i18n/format.ts';
import {isFiniteNumber, isRecord, jsonEqual} from './json.ts';

export type VanillaValue = number | boolean | string | unknown[] | Record<string, unknown>;
/** Qualified results only. Full readings and proofs remain in the local raw archives. */
export interface VanillaContextRow {
    readonly dataBlockType: string;
    readonly dataBlockId: number;
    readonly context: {
        readonly state: string;
        readonly model?: string;
        readonly part?: string;
        readonly limbId?: number;
        readonly path?: string;
        readonly material?: string;
        readonly shader?: string;
        readonly property?: string;
        readonly renderers?: readonly string[];
    };
    readonly rawValue: VanillaValue | null;
    /** Only a proved successful typed native-null read carries this receipt. */
    readonly nativeNull?: {readonly path: string; readonly after: string};
    readonly observations: number;
    readonly archives: readonly {readonly sha256: string; readonly lines: readonly number[]}[];
    readonly conflict?: true;
}
/** A failed native initialization is evidence of an unavailable baseline, never a value. */
interface VanillaTerminalRow {
    readonly dataBlockType: string;
    readonly dataBlockId: number;
    readonly context: {readonly state: string};
    readonly failure: {readonly nativeMethod: string; readonly exceptionType: string; readonly configuration: Readonly<Record<string, unknown>>};
    readonly observations: number;
    readonly archives: readonly {readonly sha256: string; readonly lines: readonly number[]}[];
}
/** A scoped owner ruling is not a failed capture or a substitute native value. */
interface VanillaOwnerRuling {
    readonly scope: 'all-fields-without-qualified-readings';
    readonly authority: 'owner';
    readonly source: 'owner-decision:734586b58fcbbf06e7914dd95bf4fd53ea15349e';
    readonly dataBlockType: 'Enemy';
    readonly dataBlockId: number;
    readonly name: 'Cocoon' | 'Striker_Boss';
    readonly reason: string;
}
interface VanillaReadingContext {
    readonly state?: string;
    readonly model?: string;
    readonly dataBlockType?: string;
    readonly dataBlockId?: number;
    /** Exact captured object name; no guessed limb-number to body-part mapping. */
    readonly part?: string;
    readonly limbId?: number;
    /** The enemy's other body parts. When `part` has no row of its own, it is one of the rows not named after
     *  another part; if all of those agree, that shared reading is its value. */
    readonly otherParts?: readonly string[];
}
export interface VanillaFieldValue {
    /** Lookup-only projection. Captured rows keep their original RGBA and receipts. */
    readonly projection?: 'scanner-size';
    readonly status:
        | 'found-offline'
        | 'found-ingame'
        | 'from-code'
        | 'needs-ingame'
        | 'no-vanilla'
        | 'not-applicable'
        | 'native-initialization-failed'
        | 'not-finished-in-game';
    readonly value?: VanillaValue;
    readonly sources?: readonly string[];
    readonly reason?: string;
    readonly variants?: readonly {animationController: number; value: VanillaValue; sources: readonly string[]}[];
    readonly contexts?: readonly {
        readonly [key: string]: unknown;
        readonly populationId?: number;
        readonly roleDataIndex?: number;
        readonly value: VanillaValue;
        readonly sources: readonly string[];
    }[];
    readonly rule?: string;
    readonly staticInputs?: Readonly<Record<string, VanillaValue>>;
    readonly capture?: {component: string; field: string; when?: string; members?: readonly string[]};
    readonly runtimeReadings?: readonly VanillaContextRow[];
    readonly terminalReadings?: readonly VanillaTerminalRow[];
    readonly ownerRuling?: VanillaOwnerRuling;
}
interface VanillaProjection {
    sources: Record<string, {rawValue?: VanillaValue}>;
    values: Record<string, VanillaFieldValue>;
    enemies: Record<string, {fields: Record<string, string>}>;
    weapons: Record<string, {itemId: number; fields: Record<string, string>}>;
    items: Record<string, {fields: Record<string, string>}>;
}
type Domain = 'enemies' | 'weapons' | 'items';
interface VanillaIndex {
    sources: VanillaProjection['sources'];
    entries: VanillaProjection[Domain];
    files: string[];
}
const root = 'data/catalogs/';
const views = new WeakMap<VanillaIndex, VanillaProjection>();
const indexResource = (domain: Domain) => defineDataResource(root + `vanilla-values-${domain}.json`, value => value as VanillaIndex);
const chunkResource = (file: string) => defineDataResource(root + file, value => value as Record<string, VanillaFieldValue>);
/** The enemy and equipment editors request only their own display/context values. */
export async function loadVanillaValues(kind: 'enemy' | 'equipment'): Promise<void> {
    await Promise.all(
        (kind === 'enemy' ? ['enemies'] : ['weapons', 'items']).map(async domain => {
            const key = domain as Domain,
                index = await indexResource(key).load();
            await Promise.all(index.files.map(file => chunkResource(file).load()));
            values(key);
        })
    );
}
function values(kind: Domain): VanillaProjection {
    const index = indexResource(kind).get(),
        cached = views.get(index);
    if (cached) return cached;
    const chunks = index.files.map(file => chunkResource(file).get());
    const data: VanillaProjection = {sources: index.sources, values: Object.assign({}, ...chunks), enemies: {}, weapons: {}, items: {}};
    Object.assign(data[kind], index.entries);
    views.set(index, data);
    return data;
}

const record = (value: unknown): Record<string, unknown> | undefined => (isRecord(value) ? value : undefined);
const contextValue = (field: VanillaFieldValue, row: VanillaContextRow): VanillaValue | null | undefined => {
    if (field.projection === 'scanner-size')
        return field.capture?.component === 'Enemies.EnemyAgent' &&
            field.capture.field === 'm_scannerColor' &&
            Array.isArray(row.rawValue) &&
            row.rawValue.length === 4 &&
            row.rawValue.every(value => isFiniteNumber(value))
            ? (row.rawValue[3] as number)
            : undefined;
    const members = record(row.rawValue);
    if (field.capture?.members && members) {
        const member = field.capture.field === 'm_weakspotDamageMulti' && members.m_type === 'Armor' ? 'm_armorDamageMulti' : field.capture.field;
        return members[member] as VanillaValue | undefined;
    }
    return row.rawValue;
};
const nativeNullReading = (field: VanillaFieldValue, row: VanillaContextRow): boolean =>
    field.capture?.component === 'Enemies.EnemyAgent' &&
    field.capture.field === 'MaterialHandler.m_materialRefs[].m_material' &&
    row.nativeNull?.after === 'Enemies.EnemyPrefabManager.BuildEnemyPrefab' &&
    ['EnemyAgent.MaterialHandler', 'EnemyAgent.MaterialHandler.m_materialRefs'].includes(row.nativeNull.path);
/** Resolve only the selected subject and context; keep an ambiguous list rather than choosing its first row. */
function resolveVanillaField(field: VanillaFieldValue | undefined, context: VanillaReadingContext = {}): VanillaFieldValue | undefined {
    if (!field) return undefined;
    // Ruled subjects have their own references. Never borrow a pooled value, variant or context,
    // including when the caller asks for a more specific model, limb or state.
    if (field.status === 'not-finished-in-game') {
        const ruling = field.ownerRuling;
        if (
            ruling &&
            ((context.dataBlockType !== undefined && context.dataBlockType !== ruling.dataBlockType) ||
                (context.dataBlockId !== undefined && context.dataBlockId !== ruling.dataBlockId))
        )
            return undefined;
        return {status: field.status, reason: field.reason, ownerRuling: ruling, capture: field.capture};
    }
    if (!field.projection && !field.runtimeReadings && !field.terminalReadings && !['found-ingame', 'native-initialization-failed'].includes(field.status))
        return field;
    const matchesSubject = (row: {dataBlockType: string; dataBlockId: number}) =>
        (context.dataBlockType === undefined || row.dataBlockType === context.dataBlockType) &&
        (context.dataBlockId === undefined || row.dataBlockId === context.dataBlockId);
    const readings = (field.runtimeReadings ?? []).filter(
        row =>
            matchesSubject(row) &&
            (field.projection ? contextValue(field, row) !== undefined : row.rawValue !== undefined) &&
            (row.rawValue === null ? nativeNullReading(field, row) : row.nativeNull === undefined)
    );
    const requiredState = context.state ?? field.capture?.when?.match(/state=([^;\s]+)/)?.[1];
    // Failed setup has no model/part identity. It cannot answer a more specific context query.
    const failures = (field.terminalReadings ?? []).filter(
        row =>
            matchesSubject(row) &&
            context.model === undefined &&
            context.part === undefined &&
            context.limbId === undefined &&
            (requiredState === undefined || row.context.state === requiredState || row.context.state.split('/')[0] === requiredState)
    );
    const matches = readings.filter(
        row =>
            (context.model === undefined || row.context.model === context.model) &&
            (requiredState === undefined || row.context.state === requiredState || row.context.state.split('/')[0] === requiredState) &&
            (context.part === undefined || row.context.part?.toLowerCase() === context.part.toLowerCase()) &&
            (context.limbId === undefined || row.context.limbId === context.limbId)
    );
    // Unnamed limbs can answer a requested part only when the remaining candidates all agree.
    let inferred = false;
    if (!matches.length && context.part !== undefined && context.otherParts) {
        const others = new Set(context.otherParts.map(name => name.toLowerCase()));
        const candidates = readings.filter(
            row =>
                (context.model === undefined || row.context.model === context.model) &&
                (requiredState === undefined || row.context.state === requiredState || row.context.state.split('/')[0] === requiredState) &&
                (context.limbId === undefined || row.context.limbId === context.limbId) &&
                !(row.context.part !== undefined && others.has(row.context.part.toLowerCase()))
        );
        const values = candidates.map(row => contextValue(field, row)),
            first = values[0];
        if (first !== undefined && candidates.every(row => !row.conflict) && values.every(value => value !== undefined && jsonEqual(value, first))) {
            matches.push(...candidates);
            inferred = true;
        }
    }
    const selectedSubject = context.dataBlockId !== undefined;
    // A qualified successful native read takes precedence for that subject, without inferring timing. A missing state/model/part
    // still stays unobserved; it must neither borrow another row nor revive the earlier failure.
    const failed = !readings.length && failures.length > 0 && (selectedSubject || field.status === 'native-initialization-failed');
    const status: VanillaFieldValue['status'] = failed
        ? 'native-initialization-failed'
        : matches.length
          ? selectedSubject || field.status === 'found-ingame'
              ? 'found-ingame'
              : field.status
          : 'needs-ingame';
    const values = matches.map(row => contextValue(field, row)),
        first = values[0];
    const shared =
        first !== undefined &&
        first !== null &&
        matches.every(row => !row.conflict && (inferred || jsonEqual(row.rawValue, matches[0]!.rawValue))) &&
        values.every(value => value !== undefined && jsonEqual(value, first));
    const {value: _value, ...rest} = field;
    const result: VanillaFieldValue = {
        ...rest,
        status,
        runtimeReadings: matches,
        ...(field.terminalReadings ? {terminalReadings: failures} : {}),
        ...(status === 'found-ingame' && shared ? {value: first} : {})
    };
    if (status === 'native-initialization-failed') {
        const {variants: _variants, contexts: _contexts, ...terminal} = result;
        return terminal;
    }
    return result;
}
/** Terminal reasons are distinct from pending capture and never expose internal owner evidence. */
export function vanillaTerminalText(field: VanillaFieldValue | undefined): string | undefined {
    if (field?.status === 'not-finished-in-game') return t('workshop.vanilla.notFinishedInGame');
    if (field?.status === 'native-initialization-failed') return t('common.vanilla.initializationFailed');
    return undefined;
}
/** One vanilla reading, ready to show: where it applies, and its value (or why there is none). */
export interface VanillaReadingRow {
    readonly label: string;
    readonly value?: VanillaValue;
    readonly text?: string;
}
/** How the game decides a value that is not one number: the rule first, then one row per situation, then remarks. */
export interface VanillaReading {
    readonly lead: readonly string[];
    readonly rows: readonly VanillaReadingRow[];
    readonly notes: readonly string[];
    /** What the rows are split by, so a table can name its first column. */
    readonly axis: VanillaReadingAxis;
}
/** The column names of a reading table: what the rows are split by, then 「原版值」. */
export const vanillaReadingHead = (reading: VanillaReading): [string, string] => [t(`common.vanilla.axis.${reading.axis}`), t('common.vanilla.originalColumn')];
const sharedAxis = (axes: readonly VanillaReadingAxis[]): VanillaReadingAxis => (axes.length && axes.every(axis => axis === axes[0]) ? axes[0]! : 'situation');
/** Player copy only: no source, no technical identity. Callers lay it out (a tooltip table, one line of text). */
export function vanillaReading(field: VanillaFieldValue | undefined, format: (value: VanillaValue) => string = vanillaValueText): VanillaReading | undefined {
    if (vanillaTerminalText(field)) return undefined;
    if (field && ['from-code', 'found-offline'].includes(field.status) && field.sources?.length) {
        const label = (row: NonNullable<VanillaFieldValue['contexts']>[number]) =>
            vanillaContextLabel({entry: row.entry, callingState: row.callingState, state: row.state});
        // Situations that all give the one original value add nothing to it: no table then.
        const sameAsValue = field.value !== undefined && (field.contexts ?? []).every(row => jsonEqual(row.value, field.value));
        const rows = sameAsValue ? [] : (field.contexts ?? []).map(row => ({label: label(row), value: row.value}));
        const unknownState = rows.some(row => row.label === t('common.vanilla.stateUnknown'));
        const palette = field.staticInputs?.closestDistancePalette;
        const minimum = field.staticInputs?.randomMinInclusive,
            maximum = field.staticInputs?.randomMaxExclusive;
        // With one row per situation the table already says "it depends"; only a real rule is written out.
        const rule =
            field.value === undefined
                ? palette !== undefined
                    ? t('common.vanilla.rule.distanceColour')
                    : minimum !== undefined && maximum !== undefined
                      ? t('common.vanilla.rule.randomTendrilAngle', {minimum: format(minimum), maximum: format(maximum)})
                      : field.rule
                : undefined;
        const scanner = field.contexts?.some(row => row.entry === 'EnemyAgent..ctor');
        return {
            lead: [rule ?? '', palette !== undefined ? t('common.vanilla.closeDistancePalette', {value: format(palette)}) : ''].filter(Boolean),
            rows,
            notes: [scanner ? t('common.vanilla.scannerInheritance') : '', unknownState ? t('common.vanilla.stateUnknownHelp') : ''].filter(Boolean),
            axis: sharedAxis((field.contexts ?? []).map(row => vanillaContextAxis({entry: row.entry, callingState: row.callingState, state: row.state})))
        };
    }
    if (!field?.runtimeReadings?.length || field.value !== undefined) return undefined;
    const states = new Set(field.runtimeReadings.map(row => row.context.state));
    let unknownState = false;
    const axes: VanillaReadingAxis[] = [];
    const rows = field.runtimeReadings.map((row): VanillaReadingRow => {
        const part = row.context.part;
        const capturedPartNames = part ? [part, part.toLowerCase()] : [];
        const partText = capturedPartNames.flatMap(capturedPartName => {
            const capturedPartKey = enemyPartTranslationKey(capturedPartName);
            if (!capturedPartKey) return [];
            const text = t(capturedPartKey);
            return text !== capturedPartKey ? [text] : [];
        })[0];
        const stateText = vanillaContextLabel(row.context);
        const partLabel = partText ?? (row.context.limbId !== undefined ? t('common.vanilla.part', {number: row.context.limbId}) : '');
        const includeState = !partLabel || states.size > 1;
        if (includeState && stateText === t('common.vanilla.stateUnknown')) unknownState = true;
        axes.push(partLabel && includeState ? 'situation' : partLabel ? 'part' : vanillaContextAxis(row.context));
        const label = [partLabel, includeState ? stateText : '', row.conflict ? t('common.vanilla.conflictingReadings') : ''].filter(Boolean).join(' · ');
        const value = contextValue(field, row);
        return value === null
            ? {label, text: t('common.vanilla.nativeEmpty')}
            : value === undefined
              ? {label, text: t('common.vanilla.unavailable')}
              : {label, value};
    });
    return {
        lead: field.status === 'needs-ingame' ? [t('common.vanilla.unavailable')] : [],
        rows,
        notes: unknownState ? [t('common.vanilla.stateUnknownHelp')] : [],
        axis: sharedAxis(axes)
    };
}
/** The same reading in one line, for a list cell or a change summary. */
export function vanillaReadingText(field: VanillaFieldValue | undefined, format: (value: VanillaValue) => string = vanillaValueText): string | undefined {
    const terminal = vanillaTerminalText(field);
    if (terminal) return terminal;
    const reading = vanillaReading(field, format);
    if (!reading) return undefined;
    const rows = reading.rows.map(row => (row.label ? row.label + '：' : '') + (row.text ?? format(row.value!)));
    return [...reading.lead, ...rows, ...reading.notes].join('；') || undefined;
}
export function vanillaValueText(value: VanillaValue): string {
    return propertyValueText(value, {
        number: item => formatNumber(item, {maximumFractionDigits: 4}),
        boolean: item => t(item ? 'common.vanilla.enabled' : 'common.vanilla.disabled'),
        string: item => (['Normal', 'Weakspot', 'Armor'].includes(item) ? t('common.vanilla.limbType.' + item) : item)
    });
}

/** One game-derived baseline for authoring; drafts continue to store only overrides. */
export function vanillaEnemyField(
    enemyId: number | string,
    fieldId: string,
    animationController?: number,
    context: VanillaReadingContext = {}
): VanillaFieldValue | undefined {
    const data = values('enemies');
    const reference = data.enemies[String(enemyId)]?.fields[fieldId];
    const source = reference ? data.values[reference] : undefined;
    // Static Size records already contain alpha from the proved constructor/reset paths. Only captured RGBA needs projection.
    const requested =
        source &&
        !['from-code', 'found-offline'].includes(source.status) &&
        /^enemy\.forge\.eec\.Model\.Scanner\.Internal_(Default|Wakeup|Detection|Heartbeat|ScoutPatrol|ScoutFeeler)Size$/.test(fieldId)
            ? {...source, projection: 'scanner-size' as const}
            : source;
    const field = resolveVanillaField(requested, {...context, dataBlockType: 'Enemy', dataBlockId: Number(enemyId)});
    if (!field || animationController === undefined || !field.variants) return field;
    const variant = field.variants.find(v => v.animationController === animationController);
    return variant ? {...field, value: variant.value, sources: variant.sources} : undefined;
}
/** Keeps native enum/ability codes in the existing editor's representation. */
export function vanillaEnemyNativeValue(enemyId: number | string, fieldId: string, context?: VanillaReadingContext): VanillaValue | undefined {
    const data = values('enemies');
    const field = vanillaEnemyField(enemyId, fieldId, undefined, context);
    if (field?.status === 'native-initialization-failed' || field?.status === 'not-finished-in-game') return undefined;
    if (field?.status === 'found-ingame' || field?.status === 'from-code') return field.value;
    if (field?.status === 'found-offline') {
        if (field.value === undefined) return undefined;
        const source = field.sources?.[0] ? data.sources[field.sources[0]] : undefined;
        return source && 'rawValue' in source ? source.rawValue : field.value;
    }
    const [, kind, ...segments] = fieldId.split('.');
    const enemy = vanillaNativeRowReference('Enemy', Number(enemyId));
    const references: Record<string, string> = {
        EnemyBalancing: 'BalancingDataId',
        EnemyDetection: 'DetectionDataId',
        EnemyMovement: 'MovementDataId',
        EnemyBehavior: 'BehaviorDataId',
        EnemySFX: 'SFXDataId'
    };
    const id = kind === 'Enemy' ? Number(enemyId) : enemy?.[references[kind!] ?? ''];
    let value: unknown = typeof id === 'number' ? vanillaNativeRowReference(kind!, id) : undefined;
    for (const key of segments
        .join('.')
        .replace(/\[(\d+)\]/g, '.$1')
        .split('.')) {
        if (value === null || typeof value !== 'object') return undefined;
        value = (value as Record<string, unknown>)[key];
    }
    return value as VanillaValue | undefined;
}
export function vanillaWeaponField(offlineId: number, fieldId: string, context: VanillaReadingContext = {}): VanillaFieldValue | undefined {
    const data = values('weapons');
    const reference = data.weapons[String(offlineId)]?.fields[fieldId];
    const field = reference ? data.values[reference] : undefined;
    const member = ({LocalPosition: 'localPosition', Rotation: 'localRotation', Scale: 'localScale'} as Record<string, string>)[fieldId.split('.').at(-1)!];
    const pose =
        field?.capture?.field === 'm_itemModelHolder' && member
            ? {...field, runtimeReadings: field.runtimeReadings?.map(row => ({...row, rawValue: record(row.rawValue)![member] as VanillaValue}))}
            : field;
    return resolveVanillaField(pose, {...context, dataBlockType: 'Item', dataBlockId: data.weapons[String(offlineId)]?.itemId});
}
export function vanillaToolField(itemId: number, block: string, path: string, context: VanillaReadingContext = {}): VanillaFieldValue | undefined {
    const data = values('items');
    const reference = data.items[String(itemId)]?.fields[`weapon.${block}.${path}`];
    return resolveVanillaField(reference ? data.values[reference] : undefined, {...context, dataBlockType: 'Item', dataBlockId: itemId});
}
