import {t} from '../../shared/i18n/i18n.ts';
import {referenceType} from './map-native-references.ts';
import type {NativeBlock} from './map-types.ts';
import {isRecord} from '../json.ts';
import type {JsonValue} from '../contracts.ts';
import {isTextResource, readTextResource, lowerTextResource} from '../text-resource.ts';

export interface NativeBindings {
    layouts: Record<string, {id: number; layer: number; dimension: number}>;
    zones: Record<string, {layoutId: string; index: number}>;
    blocks: Record<string, {type: string; id: number; sourceId?: number; layoutId?: string; profileReferences?: {type: string; id: number}[]}>;
    dimensions: Record<string, {index: number; static: boolean}>;
    privateEnemyGroups?: number[];
    terminals?: Record<string, {zoneId: string; index: number}>;
}
const clone = <T>(value: T): T => structuredClone(value);
const zoneEvents = new Set([1, 2, 20]);
const isEventPath = (path: readonly (string | number)[]) =>
    path.some(key => typeof key === 'string' && (key.startsWith('Events') || key === 'CommandEvents' || key.includes('_Events')));
const zoneKey = (key: string, path: readonly (string | number)[], value: NativeBlock) =>
    (key === 'LocalIndex' &&
        (path.includes('TerminalPuzzleZone') ||
            path.includes('ZonePlacementData') ||
            path.includes('ZonePlacementDatas') ||
            path.includes('BulkheadKeyPlacements') ||
            path.includes('TerminalZoneSelectionDatas') ||
            (isEventPath(path) && typeof value.Type === 'number' && zoneEvents.has(value.Type)))) ||
    (key === 'ZoneForVerification' && path.includes('ReactorWaves') && value.VerifyInOtherZone === true) ||
    (key === 'ZoneIndex' && path.includes('BulkheadDoorControllerPlacements')) ||
    (key === 'Zone' && ['BuildSecondaryFrom', 'BuildThirdFrom'].some(k => path.includes(k)));

/**
 * Typed fields only. Seeds, counts, sound IDs and unused event defaults stay numeric.
 *
 * 引用字段一律解码成 `$ref`，包括 `list<ref>` 的每一项（`Retrieve_Items[]`、`EnemyRespawnExcludeList[]`）；
 * 指向没被作者接管的原版块时保留原版数字，指向不导出的类型时同样保留。
 *
 * `root` 是这个对象在 owner 里的位置：schema 的引用判定要的是 owner 根的完整路径，而区域对象是
 * 单独解码的（区域字段的路径从 `Zones[]` 起算）。少了它，区域里的 `WardenIntel`（localizedText）
 * 或 `EnemyRespawnExcludeList` 这类字段会被当成普通数字，作者改的块就不再被引用。
 */
export function decodeNativeFields(
    value: NativeBlock,
    type: string,
    bindings: NativeBindings,
    layoutId?: string,
    root: readonly (string | number)[] = []
): NativeBlock {
    /** 一个数字引用在绑定里的落点：布局用它自己，块要求类型与布局上下文都对得上。 */
    const reference = (
        target: string | null,
        child: JsonValue,
        ownerPath: readonly (string | number)[],
        key: string | number | undefined
    ): NativeBlock | null => {
        if (!target || typeof child !== 'number' || !child) return null;
        const layer = ['MainLayerData', 'SecondaryLayerData', 'ThirdLayerData'].findIndex(name => ownerPath.includes(name));
        const context =
            layer >= 0 ? Object.keys(bindings.layouts).find(id => bindings.layouts[id].layer === layer && bindings.layouts[id].dimension === 0) : layoutId;
        const pointerLayer = type === 'Rundown' && ownerPath.length === 0 ? ['LevelLayoutData', 'SecondaryLayout', 'ThirdLayout'].indexOf(String(key)) : -1;
        const layout =
            target === 'LevelLayout' &&
            Object.entries(bindings.layouts).find(
                ([id, row]) => row.id === child && (pointerLayer >= 0 ? row.layer === pointerLayer && row.dimension === 0 : context ? id === context : true)
            );
        if (layout) return {$ref: 'layout', id: layout[0]};
        const block = Object.entries(bindings.blocks).find(([, row]) => row.type === target && row.id === child && (!row.layoutId || row.layoutId === context));
        return block ? {$ref: 'block', id: block[0]} : null;
    };
    const visit = (current: JsonValue, path: (string | number)[] = []): JsonValue => {
        // `list<ref>` 的每一项和单值引用一样是引用。列表只有一份条目描述，
        // 所以问 `A[3]` 与问 `A` 是同一个答案；非数字条目递归保留。
        if (Array.isArray(current)) {
            const target = referenceType(type, [...root, ...path]);
            return current.map((child, index) => reference(target, child, path.slice(0, -1), path.at(-1)) ?? visit(child, [...path, index]));
        }
        if (current === null || typeof current !== 'object') return current;
        const result: NativeBlock = clone(current);
        for (const [key, child] of Object.entries(current)) {
            if (
                type === 'Rundown' &&
                path.length === 0 &&
                ((current.SecondaryLayerEnabled === false && ['SecondaryLayerData', 'SecondaryLayout'].includes(key)) ||
                    (current.ThirdLayerEnabled === false && ['ThirdLayerData', 'ThirdLayout'].includes(key)))
            )
                continue;
            if (type === 'Rundown' && key === 'ZonesWithBulkheadEntrance' && Array.isArray(child)) {
                const layer = ['MainLayerData', 'SecondaryLayerData', 'ThirdLayerData'].findIndex(candidate => path.includes(candidate));
                if (layer >= 0) {
                    const owner = Object.keys(bindings.layouts).find(id => bindings.layouts[id].layer === layer && bindings.layouts[id].dimension === 0);
                    result[key] = child.map(index => {
                        if (typeof index !== 'number') return clone(index);
                        const target = Object.entries(bindings.zones).find(([, zone]) => zone.layoutId === owner && zone.index === index);
                        return target ? {$ref: 'zone', id: target[0]} : {$ref: 'inactive-bulkhead', layoutId: owner ?? null, layer, index};
                    });
                    continue;
                }
            }
            if (key === 'TerminalPuzzleZone' && current.TurnOffAlarmOnTerminal !== true) continue;
            if (key === 'TerminalZoneSelectionDatas' && (!current.PasswordProtected || !current.GeneratePassword)) continue;
            if (zoneKey(key, path, current) && typeof child === 'number') {
                let layout = layoutId;
                if (type === 'Rundown') {
                    const layer = ['MainLayerData', 'SecondaryLayerData', 'ThirdLayerData'].findIndex(candidate => path.includes(candidate));
                    if (layer >= 0)
                        layout = Object.keys(bindings.layouts).find(id => bindings.layouts[id].layer === layer && bindings.layouts[id].dimension === 0);
                }
                const eventLayer = typeof current.Layer === 'number' ? current.Layer : 0;
                const dimensionIndex = typeof current.DimensionIndex === 'number' ? current.DimensionIndex : 0;
                if (isEventPath(path))
                    layout = Object.keys(bindings.layouts).find(
                        id => bindings.layouts[id].layer === eventLayer && bindings.layouts[id].dimension === dimensionIndex
                    );
                else if (path.includes('BuildSecondaryFrom') || path.includes('BuildThirdFrom')) {
                    const layerType = typeof current.LayerType === 'number' ? current.LayerType : 0;
                    layout = Object.keys(bindings.layouts).find(id => bindings.layouts[id].layer === layerType && bindings.layouts[id].dimension === 0);
                } else if ('DimensionIndex' in current) {
                    const layer = layout ? (bindings.layouts[layout]?.layer ?? 0) : 0;
                    layout = Object.keys(bindings.layouts).find(
                        id => bindings.layouts[id].dimension === dimensionIndex && bindings.layouts[id].layer === layer
                    );
                }
                const candidates = Object.entries(bindings.zones).filter(([, zone]) => zone.layoutId === layout && zone.index === child);
                const dimension = Object.entries(bindings.dimensions).find(([, row]) => row.index === dimensionIndex && row.static);
                if (!candidates.length && dimension) {
                    result[key] = {$ref: 'static-zone', id: dimension[0], index: child};
                    continue;
                }
                if (candidates.length !== 1) {
                    result[key] = {
                        $ref: 'missing-zone',
                        index: child,
                        layoutId: layout ?? null,
                        layer: typeof current.Layer === 'number' ? current.Layer : null,
                        dimension: dimensionIndex
                    };
                    continue;
                }
                result[key] = {$ref: 'zone', id: candidates[0][0]};
                continue;
            }
            const target = referenceType(type, [...root, ...path, key]);
            const decoded = reference(target, child, path, key);
            if (decoded) {
                result[key] = decoded;
                continue;
            }
            result[key] = visit(child, [...path, key]);
        }
        if (typeof current.WorldEventObjectFilter === 'string' && zoneLandingName.test(current.WorldEventObjectFilter))
            result.WorldEventObjectFilter = zoneLandingFilter;
        const local = isRecord(result.LocalIndex) ? result.LocalIndex : null;
        if (local?.$ref === 'zone' && isEventPath(path)) {
            delete result.Layer;
            delete result.DimensionIndex;
        }
        if (
            path.includes('TerminalZoneSelectionDatas') &&
            current.SeedType === 0 &&
            local?.$ref === 'zone' &&
            typeof local.id === 'string' &&
            Number.isInteger(current.TerminalIndex)
        ) {
            const terminal = Object.entries(bindings.terminals ?? {}).find(([, row]) => row.zoneId === local.id && row.index === current.TerminalIndex);
            result.TerminalIndex = terminal ? {$ref: 'terminal', id: terminal[0]} : {$ref: 'missing-terminal', zoneId: local.id, index: current.TerminalIndex};
        }
        if (
            path.includes('TerminalPuzzleZone') &&
            current.SeedType === 0 &&
            local?.$ref === 'zone' &&
            typeof local.id === 'string' &&
            Number.isInteger(current.TerminalIndex)
        ) {
            const terminals = Object.entries(bindings.terminals ?? {}).filter(([, row]) => row.zoneId === local.id);
            if (terminals.length === 1) result.TerminalIndex = {$ref: 'only-terminal', id: terminals[0][0], rawIndex: current.TerminalIndex};
        }
        return result;
    };
    const decoded = visit(value);
    if (decoded === null || typeof decoded !== 'object' || Array.isArray(decoded)) throw Error(t('authoringMessages.englisherrors.authoringData'));
    return decoded;
}
/** A team warp (event 7 or 8) that lands in its `LocalIndex` zone. The game never reads `LocalIndex` for these events: it
 * lands on the world event object its `WorldEventObjectFilter` names, and the engine (ZoneLandingObjects) puts an object
 * named `forge-zone-landing:<dimension>/<layer>/<zone>;` in that zone's first area just before the event reads it. The
 * authored event keeps this marker; export writes the exact name from the event's own lowered zone. */
export const zoneLandingFilter = 'forge-zone-landing';
const zoneLandingName = /^forge-zone-landing:\d+\/\d+\/\d+;$/;
function zoneLandingObject(event: NativeBlock): string {
    const {DimensionIndex: dimension = 0, Layer: layer = 0, LocalIndex: zone} = event;
    if (typeof dimension !== 'number' || typeof layer !== 'number' || typeof zone !== 'number')
        throw Error(t('authoringMessages.mapNativeCodec.missing_zone_ece188', {value1: String(event.LocalIndex ?? 'unknown')}));
    return `${zoneLandingFilter}:${dimension}/${layer}/${zone};`;
}
export function encodeNativeFields(value: NativeBlock, bindings: NativeBindings): NativeBlock {
    const visit = (current: JsonValue, path: (string | number)[] = []): JsonValue => {
        if (isRecord(current) && ('primaryLanguage' in current || 'texts' in current)) return lowerTextResource(readTextResource(current));
        if (Array.isArray(current)) return current.map((child, index) => visit(child, [...path, index]));
        if (current === null || typeof current !== 'object') return current;
        const reference = typeof current.$ref === 'string' ? current.$ref : null;
        if (reference) {
            const id = typeof current.id === 'string' ? current.id : null;
            if (reference === 'zone' && path.includes('ZonesWithBulkheadEntrance')) {
                const layer = ['MainLayerData', 'SecondaryLayerData', 'ThirdLayerData'].findIndex(key => path.includes(key));
                const zone = id ? bindings.zones[id] : undefined,
                    owner = zone && bindings.layouts[zone.layoutId];
                if (!id || !owner || owner.layer !== layer || owner.dimension !== 0) throw Error(t('authoringMessages.englisherrors.bulkheadLayer'));
            }
            if (reference === 'inactive-bulkhead') {
                const layoutId = typeof current.layoutId === 'string' ? current.layoutId : null;
                const layer = typeof current.layer === 'number' ? current.layer : null;
                const index = typeof current.index === 'number' ? current.index : null;
                const layout = layoutId ? bindings.layouts[layoutId] : undefined;
                if (!layout || layer === null || index === null || layout.layer !== layer || layout.dimension !== 0)
                    throw Error(t('authoringMessages.englisherrors.bulkheadInactive'));
                if (Object.values(bindings.zones).some(zone => zone.layoutId === layoutId && zone.index === index))
                    throw Error(t('authoringMessages.englisherrors.bulkheadInactive'));
                return index;
            }
            if (reference === 'only-terminal') {
                const rawIndex = typeof current.rawIndex === 'number' ? current.rawIndex : null;
                const terminal = id ? bindings.terminals?.[id] : undefined;
                if (!id || rawIndex === null || !terminal || Object.values(bindings.terminals ?? {}).filter(row => row.zoneId === terminal.zoneId).length !== 1)
                    throw Error(t('authoringMessages.englisherrors.alarmTerminal'));
                return rawIndex;
            }
            if (reference === 'terminal') {
                const terminal = id ? bindings.terminals?.[id] : undefined;
                if (!id || !terminal) throw Error(t('authoringMessages.mapNativeCodec.missing_terminal_deaa94', {value1: id ?? 'unknown'}));
                return terminal.index;
            }
            if (reference === 'missing-terminal')
                throw Error(
                    t('authoringMessages.mapNativeCodec.missing_terminal_in_9d9802', {
                        value1: String(current.zoneId ?? 'unknown'),
                        value2: String(current.index ?? 'unknown')
                    })
                );
            if (reference === 'missing-zone')
                throw Error(
                    t('authoringMessages.mapNativeCodec.unresolved_zone_reference_zone_b349b3', {
                        value1: String(current.layoutId ?? 'unknown layout'),
                        value2: String(current.index ?? 'unknown')
                    })
                );
            if (reference === 'static-zone') {
                const index = typeof current.index === 'number' ? current.index : null;
                if (!id || index === null || !bindings.dimensions[id]?.static)
                    throw Error(t('authoringMessages.mapNativeCodec.missing_static_dimension_dcac65', {value1: id ?? 'unknown'}));
                return index;
            }
            if (reference === 'zone') {
                const target = id ? bindings.zones[id] : undefined;
                if (!id || !target) throw Error(t('authoringMessages.mapNativeCodec.missing_zone_ece188', {value1: id ?? 'unknown'}));
                return target.index;
            }
            if (reference === 'layout') {
                const target = id ? bindings.layouts[id] : undefined;
                if (!id || !target) throw Error(t('authoringMessages.mapNativeCodec.missing_layout_026105', {value1: id ?? 'unknown'}));
                return target.id;
            }
            if (reference === 'block') {
                const target = id ? bindings.blocks[id] : undefined;
                if (!id || !target) throw Error(t('authoringMessages.mapNativeCodec.missing_block_ea4b1b', {value1: id ?? 'unknown'}));
                return target.id;
            }
            throw Error(t('authoringMessages.mapNativeCodec.unknown_native_reference_664fe6', {value1: reference}));
        }
        const result: NativeBlock = {};
        for (const [key, child] of Object.entries(current)) result[key] = visit(child, [...path, key]);
        const local = isRecord(current.LocalIndex) ? current.LocalIndex : null;
        if (local?.$ref === 'zone' && typeof local.id === 'string') {
            const zone = bindings.zones[local.id],
                layout = zone && bindings.layouts[zone.layoutId];
            if (!zone || !layout) throw Error(t('authoringMessages.mapNativeCodec.missing_zone_ece188', {value1: local.id}));
            if ('Type' in current) {
                result.Layer = layout.layer;
                result.DimensionIndex = layout.dimension;
            } else if ('DimensionIndex' in current) result.DimensionIndex = layout.dimension;
        }
        if (local?.$ref === 'static-zone' && typeof local.id === 'string') {
            const dimension = bindings.dimensions[local.id];
            if (!dimension) throw Error(t('authoringMessages.mapNativeCodec.missing_static_dimension_dcac65', {value1: local.id}));
            result.DimensionIndex = dimension.index;
        }
        if (current.WorldEventObjectFilter === zoneLandingFilter) result.WorldEventObjectFilter = zoneLandingObject(result);
        const zoneReference = isRecord(current.Zone) ? current.Zone : null;
        if (zoneReference?.$ref === 'zone' && typeof zoneReference.id === 'string') {
            const zone = bindings.zones[zoneReference.id],
                layout = zone && bindings.layouts[zone.layoutId];
            if (!zone || !layout) throw Error(t('authoringMessages.mapNativeCodec.missing_zone_ece188', {value1: zoneReference.id}));
            result.LayerType = layout.layer;
        }
        return result;
    };
    const encoded = visit(value);
    if (encoded === null || typeof encoded !== 'object' || Array.isArray(encoded)) throw Error(t('authoringMessages.englisherrors.authoringData'));
    return encoded;
}
/** IDs stay with an authored object; duplicate/paste creates new identities only for the duplicate subtree. */
export function assignNativeAuthorIds(value: NativeBlock, prefix = 'native', seen = new Set<string>(), exportOwner?: string): NativeBlock {
    const reserved = new Set(seen);
    const reserve = (node: unknown): void => {
        if (isTextResource(node)) return;
        if (isRecord(node) && typeof node.authorId === 'string') reserved.add(node.authorId);
        if (node !== null && typeof node === 'object') for (const child of Object.values(node)) reserve(child);
    };
    if (exportOwner !== undefined) reserve(value);
    const visit = (node: unknown, path: (string | number)[] = []): void => {
        if (isTextResource(node)) return;
        if (Array.isArray(node)) {
            for (const [index, child] of node.entries()) {
                if (isTextResource(child)) continue;
                const childPath = [...path, index],
                    previous = isRecord(child) && typeof child.authorId === 'string' ? child.authorId : undefined;
                if (isRecord(child)) {
                    let identity = previous ?? `author:${exportOwner === undefined ? crypto.randomUUID() : JSON.stringify([exportOwner, prefix, childPath])}`;
                    if (previous === undefined && exportOwner !== undefined) {
                        const base = identity;
                        for (let suffix = 1; reserved.has(identity); suffix++) identity = `${base}:${suffix}`;
                    }
                    if (seen.has(identity)) throw Error(t('authoringMessages.englisherrors.authoringData'));
                    child.authorId = identity;
                    seen.add(identity);
                    reserved.add(identity);
                }
                visit(child, previous === undefined ? childPath : [previous]);
            }
            return;
        }
        if (isRecord(node)) for (const [key, child] of Object.entries(node)) visit(child, [...path, key]);
    };
    visit(value);
    return value;
}

/** Author copies mint persistent IDs; an export owner derives private relations from source row IDs. */
export function copyNativeAuthoredValue(value: NativeBlock, exportOwner?: string): NativeBlock {
    const result = clone(value),
        identities = new Map<string, string>();
    const copy = (node: unknown, identity = false, path: (string | number)[] = []): void => {
        if (isTextResource(node)) return;
        if (Array.isArray(node)) {
            for (const [index, child] of node.entries()) copy(child, true, [...path, index]);
            return;
        }
        if (!isRecord(node)) return;
        const previous = typeof node.authorId === 'string' ? node.authorId : undefined;
        if (identity || previous) {
            const next = `${previous?.startsWith('zone:') ? 'zone' : 'author'}:${exportOwner === undefined ? crypto.randomUUID() : JSON.stringify([exportOwner, previous ?? path])}`;
            if (previous) identities.set(previous, next);
            node.authorId = next;
        }
        for (const [key, child] of Object.entries(node)) copy(child, false, [...(previous === undefined ? path : [previous]), key]);
    };
    copy(result, true);
    const references = (node: unknown): void => {
        if (isTextResource(node)) return;
        if (!isRecord(node) && !Array.isArray(node)) return;
        if (isRecord(node) && typeof node.$ref === 'string' && typeof node.id === 'string') {
            const replacement = identities.get(node.id);
            if (replacement) node.id = replacement;
        }
        for (const child of Object.values(node)) references(child);
    };
    references(result);
    return result;
}

export function stripNativeAuthorIds(value: NativeBlock): NativeBlock;
export function stripNativeAuthorIds(value: JsonValue): JsonValue;
export function stripNativeAuthorIds(value: JsonValue): JsonValue {
    if (Array.isArray(value)) return value.map(stripNativeAuthorIds);
    if (value === null || typeof value !== 'object') return value;
    return Object.fromEntries(
        Object.entries(value)
            .filter(([key]) => key !== 'authorId' && key !== 'authorPlacement' && key !== 'authorRounds' && key !== 'authorEventVerify')
            .map(([key, child]) => [key, stripNativeAuthorIds(child)])
    );
}
