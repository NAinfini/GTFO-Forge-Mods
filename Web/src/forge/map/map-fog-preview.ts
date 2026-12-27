import {isRecord, isFiniteNumber} from '../json.ts';
import type {JsonValue} from '../contracts.ts';
import {secondsFromTicks} from '../tick-time.ts';
import {createNativeEditingView} from './map-native-authoring.ts';
import {blockFor, nativeDataBlock} from './map-native-lookup.ts';
import {collectNativeEvents, type NativeEventEntry} from './map-native-event-index.ts';
import {readNativeFog} from './map-native-fog.ts';
import {fogListPick, levelStartFog} from './map-behavior-fog-references.ts';
import {nativeNumber, nativeObject, nativeObjects} from './map-native-values.ts';
import type {FogSettings} from './map-environment.ts';
import type {NativeGameData, NativeGameDocument, NativeDataBlock} from './map-native-types.ts';
import type {MapProject, NativeBlock} from './map-types.ts';
import {parseTerminalObjectTarget} from './map-level-objects.ts';
import {defineDataResource} from '../lib/data-resource.ts';
const repellerEvidenceResource = defineDataResource(
    'data/evidence/fog-repeller-range-20403457.json',
    value =>
        value as {
            buildId: string;
            ranges: {itemId: number; prefabField: string; prefabs: string[]; radiusMetres: number; basis: string; method: string; parameter: string}[];
        }
);

/** Read-only projections. These are possible writes, never a second event schedule or saved stage table. */
type FogPreviewReason = 'missing' | 'condition' | 'cycle' | 'repeat' | 'branch' | 'dynamic' | 'order' | 'timing' | 'dimension';
interface FogPreviewSource {
    ownerType: string;
    ownerId: number | string;
    path: (string | number)[];
}
export interface FogPreviewStage {
    id: string;
    kind: 'initial' | 'change' | 'cycle' | 'stop';
    dimension: number | null;
    group: 'initial' | 'door' | 'terminal' | 'objective' | 'scan' | 'world' | 'behavior';
    on: string;
    ordinal: number;
    phase?: number;
    ownerLayer?: number;
    ownerChainId?: string;
    round?: number;
    command?: string;
    terminalIndex?: number;
    zoneId?: string;
    hostName?: string;
    hostId?: string;
    source: FogPreviewSource;
    behaviorReference?: string;
    behaviorNode?: string;
    target: FogSettings | null;
    delay: number | null;
    duration: number | null;
    /** Source facts cannot observe the actual height at a transition's start. */
    startHeight: null;
    reasons: FogPreviewReason[];
}
interface FogPreview {
    dimension: number;
    groundY: null;
    stages: FogPreviewStage[];
}
const number = (value: unknown): number | null => (isFiniteNumber(value) ? value : null);
const at = (root: NativeBlock, path: readonly (string | number)[]): JsonValue | undefined =>
    path.reduce<JsonValue | undefined>((value, key) => (isRecord(value) || Array.isArray(value) ? value[key as never] : undefined), root);

function fogBlock(game: NativeGameDocument, data: NativeGameData, id: unknown): FogSettings | null {
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) return null;
    const block = blockFor(game, data, 'FogSettings', id);
    // Missing is not altitude zero; never use readNativeFog's authoring defaults for absent native fields.
    if (!block || number(block.DensityHeightAltitude) === null) return null;
    return {...readNativeFog(block), preset: block.persistentID};
}
function eventStage(entry: NativeEventEntry, root: NativeDataBlock): FogPreviewStage | null {
    const e = entry.event,
        type = nativeNumber(e.Type);
    if (entry.kind !== 'warden' || ![6, 31, 32].includes(type ?? -1)) return null;
    const path = entry.path,
        commandIndex = path.indexOf('UniqueCommands');
    const command = commandIndex >= 0 ? nativeObject(at(root, path.slice(0, commandIndex + 2))) : null;
    const group =
        entry.source === 'terminal' || entry.collection === 'EventsOnTerminalDeactivateAlarm'
            ? 'terminal'
            : entry.source === 'objective'
              ? 'objective'
              : entry.source === 'scan'
                ? 'scan'
                : entry.collection.match(/Door/)
                  ? 'door'
                  : 'world';
    const conditions = nativeObject(e.Condition),
        delay = number(e.Delay),
        duration = number(e.FogTransitionDuration);
    const siblings = at(root, path.slice(0, -1)),
        segmented = Array.isArray(siblings) && siblings.some(v => isRecord(v) && v.Type === 999);
    const reasons: FogPreviewReason[] = [];
    if (number(e.DimensionIndex) === null) reasons.push('dimension');
    if (number(conditions?.ConditionIndex) !== null && Number(conditions?.ConditionIndex) !== -1) reasons.push('condition');
    if (segmented) reasons.push('branch');
    if (type === 31 || type === 32) reasons.push('cycle');
    if (group === 'terminal' || group === 'world') reasons.push('repeat');
    if (delay === null || delay < 0 || (type !== 32 && (duration === null || duration < 0))) reasons.push('timing');
    return {
        id: `native:${entry.ownerType}:${entry.ownerId}:${path.join('/')}`,
        kind: type === 32 ? 'stop' : type === 31 ? 'cycle' : 'change',
        dimension: number(e.DimensionIndex),
        group,
        on: entry.collection,
        ordinal: Number(path.at(-1)) + 1,
        phase: nativeNumber(e.Trigger),
        source: {ownerType: entry.ownerType, ownerId: entry.ownerId, path: [...path]},
        round: entry.round ?? undefined,
        command: typeof command?.Command === 'string' ? command.Command : undefined,
        zoneId: entry.zoneId,
        terminalIndex: path.includes('TerminalPlacements') ? Number(path[path.indexOf('TerminalPlacements') + 1]) : undefined,
        target: null,
        delay,
        duration: type === 32 ? null : duration,
        startHeight: null,
        reasons
    };
}

/** Native input entry point is also used by official-level regression fixtures. Authored blocks win via blockFor. */
export function nativeFogPreview(game: NativeGameDocument, data: NativeGameData, dimension = 0, initial?: FogSettings): FogPreview {
    let first = initial ?? (dimension === 0 ? fogBlock(game, data, nativeObject(game.level.Expedition)?.FogSettings) : null);
    let initialSource: FogPreviewSource = {ownerType: 'Level', ownerId: game.presetId, path: ['Expedition', 'FogSettings']};
    const owners: {type: string; block: NativeDataBlock; dimension: number; layer?: number; chainId?: string}[] = [],
        seen = new Set<string>();
    const owner = (type: string, id: unknown, dim: number, layer?: number, chainId?: string) => {
        const key = type + ':' + id + ':' + dim + ':' + (layer ?? '') + ':' + (chainId ?? '');
        if (typeof id !== 'number' || id <= 0 || seen.has(key)) return;
        const block = blockFor(game, data, type, id);
        if (!block) return;
        seen.add(key);
        owners.push({type, block, dimension: dim, layer, chainId});
    };
    for (const [layer, key] of ['MainLayerData', 'SecondaryLayerData', 'ThirdLayerData'].entries()) {
        if ((layer === 1 && game.level.SecondaryLayerEnabled !== true) || (layer === 2 && game.level.ThirdLayerEnabled !== true)) continue;
        owner('LevelLayout', game.level[['LevelLayoutData', 'SecondaryLayout', 'ThirdLayout'][layer]!], 0, layer);
        const fields = nativeObject(game.level[key]);
        owner('WardenObjective', nativeObject(fields?.ObjectiveData)?.DataBlockId, 0, layer);
        for (const [index, reference] of nativeObjects(fields?.ChainedObjectiveData).entries())
            owner('WardenObjective', reference.DataBlockId, 0, layer, typeof reference.authorId === 'string' ? reference.authorId : `chain-index:${index}`);
    }
    for (const row of nativeObjects(game.level.DimensionDatas)) {
        if (row.Enabled !== true) continue;
        const dim = nativeNumber(row.DimensionIndex);
        if (dim === null || dim === undefined) continue;
        owner('Dimension', row.DimensionData, dim);
        const block = typeof row.DimensionData === 'number' ? blockFor(game, data, 'Dimension', row.DimensionData) : undefined;
        const settings = nativeObject(block?.DimensionData);
        owner('LevelLayout', settings?.LevelLayoutData, dim);
        if (dim === dimension && !initial) {
            first = fogBlock(game, data, settings?.DimensionFogData);
            if (block) initialSource = {ownerType: 'Dimension', ownerId: block.persistentID, path: ['DimensionData', 'DimensionFogData']};
        }
    }
    const stages: FogPreviewStage[] = [
        {
            id: 'initial',
            kind: 'initial',
            dimension,
            group: 'initial',
            on: 'initial',
            ordinal: 0,
            target: first,
            source: initialSource,
            delay: 0,
            duration: 0,
            startHeight: null,
            reasons: first ? [] : ['missing']
        }
    ];
    for (const {type, block, dimension: sourceDimension, layer, chainId} of owners) {
        for (const entry of collectNativeEvents(type, block.persistentID, block)) {
            const stage = eventStage(entry, block);
            if (!stage || (stage.dimension !== null && stage.dimension !== dimension)) continue;
            stage.ownerLayer = layer;
            stage.ownerChainId = chainId;
            stage.id += ':host:' + (layer ?? sourceDimension) + ':' + (chainId ?? 'main');
            stage.target = stage.kind === 'stop' ? null : fogBlock(game, data, entry.event.FogSetting);
            if (stage.kind !== 'stop' && !stage.target) stage.reasons.push('missing');
            if (stage.group === 'terminal' && !stage.zoneId && type === 'Dimension') stage.hostId = String(block.persistentID);
            stages.push(stage);
        }
        if (type !== 'WardenObjective' || dimension !== 0) continue;
        for (const suffix of ['ElevatorLand', 'GotoWin']) {
            const id = block['FogTransitionDataOn' + suffix];
            if (!id) continue;
            const target = fogBlock(game, data, id),
                duration = number(block['FogTransitionDurationOn' + suffix]);
            stages.push({
                id: `objective:${block.persistentID}:${layer}:${chainId ?? 'main'}:${suffix}`,
                kind: 'change',
                dimension: 0,
                group: 'objective',
                on: 'Fog' + suffix,
                source: {ownerType: type, ownerId: block.persistentID, path: ['FogTransitionDataOn' + suffix]},
                ordinal: 1,
                ownerLayer: layer,
                ownerChainId: chainId,
                target,
                delay: 0,
                duration,
                startHeight: null,
                reasons: [...(!target ? ['missing' as const] : []), ...(duration === null || duration < 0 ? ['timing' as const] : [])]
            });
        }
        for (const [index, step] of nativeObjects(block.CentralPowerGenClustser_FogDataSteps).entries()) {
            const target = fogBlock(game, data, step.m_fogDataId),
                duration = number(step.m_transitionToTime);
            stages.push({
                id: `objective:${block.persistentID}:${layer}:${chainId ?? 'main'}:generator:${index}`,
                kind: 'change',
                dimension: 0,
                group: 'objective',
                on: 'generator',
                source: {ownerType: type, ownerId: block.persistentID, path: ['CentralPowerGenClustser_FogDataSteps', index, 'm_fogDataId']},
                ordinal: index + 1,
                ownerLayer: layer,
                ownerChainId: chainId,
                target,
                delay: 0,
                duration,
                startHeight: null,
                reasons: ['order', ...(!target ? ['missing' as const] : []), ...(duration === null || duration < 0 ? ['timing' as const] : [])]
            });
        }
    }
    return {dimension, groundY: null, stages};
}

/** No geometry/runtime offsets are invented: author 3D is the selected dimension's normalized frame. */
export function mapFogPreview(project: MapProject, data: NativeGameData, dimensionId: string | null, view?: NativeGameDocument): FogPreview {
    const dimension = dimensionId === null ? 0 : project.native?.dimensions.find(row => row.id === dimensionId)?.index;
    if (dimension === undefined) throw Error('Selected dimension is missing');
    const game = view ?? createNativeEditingView(project, data);
    let initial: FogSettings | undefined;
    if (dimension === 0) {
        const setting = project.environment.fog;
        if (setting.preset === undefined) initial = {...setting};
        else {
            const raw = nativeObject(game.level.Expedition)?.FogSettings;
            const authored = typeof raw === 'number' && game.blocks.FogSettings?.some(b => b.persistentID === raw);
            const value = fogBlock(game, data, authored ? raw : setting.preset);
            // Explicitly unresolved initial selection must not fall back to the level's old preset.
            initial = value ?? undefined;
            if (!value) {
                const result = nativeFogPreview(game, data, dimension);
                result.stages[0]!.target = null;
                result.stages[0]!.reasons = ['missing'];
                return addAuthoredStages(result, project, game, data);
            }
        }
    }
    return addAuthoredStages(nativeFogPreview(game, data, dimension, initial), project, game, data);
}

function addAuthoredStages(result: FogPreview, project: MapProject, game: NativeGameDocument, data: NativeGameData): FogPreview {
    if (result.dimension === 0) result.stages[0]!.source = {ownerType: 'MapProject', ownerId: project.id, path: ['environment', 'fog']};
    const zoneDimension = (id: string) => {
        const zone = project.zones.find(z => z.id === id),
            layout = project.native?.layouts.find(l => l.id === zone?.layoutId);
        return !layout ? null : layout.dimensionId ? (project.native?.dimensions.find(d => d.id === layout.dimensionId)?.index ?? null) : 0;
    };
    for (const [eventIndex, event] of (project.zoneEvents ?? []).entries()) {
        const sourceZone = project.zones.find(z => z.id === event.zoneId);
        const dim = zoneDimension(event.zoneId);
        if (dim !== null && dim !== result.dimension) continue;
        for (const [index, effect] of event.effects.entries())
            if (effect.action === 'fog') {
                const targetZone =
                    effect.targetZone === undefined
                        ? sourceZone
                        : project.zones.find(z => z.layoutId === sourceZone?.layoutId && game.bindings?.zones[z.id]?.index === effect.targetZone);
                const target = fogBlock(game, data, effect.fogId);
                result.stages.push({
                    id: 'quick:' + event.id + ':' + effect.id,
                    kind: 'change',
                    dimension: targetZone ? dim : null,
                    group: event.timing.startsWith('terminal') ? 'terminal' : 'world',
                    source: {ownerType: 'MapProject', ownerId: project.id, path: ['zoneEvents', eventIndex, 'effects', index]},
                    on: event.timing,
                    ordinal: index + 1,
                    zoneId: event.zoneId,
                    command: event.command,
                    target,
                    delay: number(effect.delay),
                    duration: number(effect.transition ?? 3),
                    startHeight: null,
                    reasons: [
                        ...(event.timing === 'zone-enter' ? [] : ['repeat' as const]),
                        ...(dim === null || !targetZone ? ['dimension' as const] : []),
                        ...(effect.when ? ['condition' as const] : []),
                        ...(!target ? ['missing' as const] : [])
                    ]
                });
            }
    }
    const library = project.behaviors;
    for (const mount of project.mounts) {
        const ref = library?.references.find(r => r.id === mount.behavior),
            doc = library?.definitions.find(d => d.document.id === ref?.behavior)?.document;
        if (!doc) continue;
        const host = project.levelObjects.find(o => o.id === mount.host);
        let ordinal = 0;
        for (const [nodeIndex, node] of doc.graph.nodes.entries()) {
            if (!['forge.action.presentation.fog', 'forge.action.presentation.fog_cycle'].includes(node.capabilityId)) continue;
            const value = (port: string, sourceNode = node, kind: 'input' | 'parameter' = 'input'): JsonValue | undefined => {
                const edge = kind === 'input' ? doc.graph.edges.find(e => e.to.node === sourceNode.id && e.to.port === port) : undefined;
                if (edge) {
                    // This selector's declared address is already a constant; do not evaluate arbitrary wiring.
                    const source = doc.graph.nodes.find(n => n.id === edge.from.node);
                    return port === 'zone' && edge.from.port === 'target' && source?.capabilityId === 'forge.selector.target.map_object'
                        ? value('address', source, 'parameter')
                        : undefined;
                }
                const input = doc.inputs?.find(i => i.targets.some(t => t.node === sourceNode.id && t.kind === kind && t.name === port));
                if (input && mount.inputs && Object.hasOwn(mount.inputs, input.id)) return mount.inputs[input.id];
                return kind === 'input' ? sourceNode.inputs?.[port] : sourceNode.parameters?.[port];
            };
            const zone = value('zone'),
                address = typeof zone === 'string' ? zone : isRecord(zone) && typeof zone.id === 'string' ? zone.id : '';
            const match = /^(?:gtfo\.zone:)?zone\/(\d+)\//.exec(address),
                binding = game.bindings?.zones[address];
            const dim = match ? Number(match[1]) : binding ? game.bindings?.layouts[binding.layoutId]?.dimension : null;
            if (dim !== null && dim !== undefined && dim !== result.dimension) continue;
            const cycle = node.capabilityId.endsWith('fog_cycle'),
                stop = cycle && value('mode', node, 'parameter') === 'stop';
            // A fog card that picks its fog from a list may write any item of it: each item is one possible change.
            const pick = cycle ? undefined : fogListPick(doc, node),
                items = pick ? value('items', pick) : undefined,
                fogs = Array.isArray(items) ? items : [value('fog')],
                ticks = number(value('transition'));
            for (const [item, fog] of fogs.entries()) {
                const target = stop ? null : fog === levelStartFog ? (result.stages[0]?.target ?? null) : fogBlock(game, data, fog);
                const group: FogPreviewStage['group'] =
                    host?.category === 'door'
                        ? 'door'
                        : host?.category === 'terminal'
                          ? 'terminal'
                          : ['generator', 'reactor', 'uplink'].includes(host?.category ?? '')
                            ? 'objective'
                            : doc.graph.nodes.some(n => n.capabilityId.startsWith('forge.trigger.') && n.capabilityId.includes('scan'))
                              ? 'scan'
                              : host
                                ? 'world'
                                : 'behavior';
                const terminal = host?.category === 'terminal' ? parseTerminalObjectTarget(project, host.target) : null;
                result.stages.push({
                    id: 'behavior:' + mount.id + ':' + node.id + (pick ? ':' + item : ''),
                    kind: stop ? 'stop' : cycle ? 'cycle' : 'change',
                    dimension: dim ?? null,
                    group,
                    on: 'behavior',
                    ordinal: ++ordinal,
                    source: {ownerType: 'Behavior', ownerId: doc.id, path: ['graph', 'nodes', nodeIndex]},
                    hostName: host?.name ?? doc.name,
                    hostId: host?.id,
                    zoneId: terminal?.zoneId,
                    terminalIndex: terminal?.placementIndex,
                    behaviorReference: mount.behavior,
                    behaviorNode: node.id,
                    command: doc.layout?.host?.command,
                    target,
                    delay: null,
                    duration: stop ? null : ticks === null ? null : secondsFromTicks(ticks),
                    startHeight: null,
                    reasons: [
                        'dynamic',
                        ...(cycle ? ['cycle' as const] : []),
                        ...(dim === null || dim === undefined ? ['dimension' as const] : []),
                        ...(!stop && !target ? ['missing' as const] : [])
                    ]
                });
            }
        }
    }
    return result;
}

/** A chosen hypothetical start is supplied explicitly. No array predecessor becomes a live start. */
export function fogPreviewHeight(stage: FogPreviewStage, seconds: number, startHeight: number | null = null): number | null {
    if (stage.kind === 'stop' || !stage.target || !stage.target.enabled || !Number.isFinite(stage.target.height)) return null;
    if (stage.kind === 'initial') return stage.target.height;
    const delay = stage.delay,
        duration = stage.duration;
    if (delay === null || !Number.isFinite(delay) || delay < 0 || duration === null || !Number.isFinite(duration) || duration < 0 || !Number.isFinite(seconds))
        return null;
    if (seconds >= delay + duration) return stage.target.height;
    if (startHeight === null || !Number.isFinite(startHeight)) return null;
    if (seconds <= delay) return duration === 0 && seconds === delay ? stage.target.height : startHeight;
    return startHeight + (stage.target.height - startHeight) * Math.min(1, (seconds - delay) / duration);
}

/** The supplied live start is a world height, never an inferred previous preset. */
export function fogWorldHeight(stage: FogPreviewStage, seconds: number, groundY: number | null, actualStartHeight: number | null = null): number | null {
    if (stage.dimension === null || groundY === null || !Number.isFinite(groundY)) return null;
    const height = fogPreviewHeight(stage, seconds, actualStartHeight === null ? null : actualStartHeight - groundY);
    const world = height === null ? null : groundY + height;
    return world !== null && Number.isFinite(world) ? world : null;
}

export interface FogRepellerReference {
    id: string;
    kind: 'repeller' | 'turbine';
    roomId: string;
    position: number[];
    radius: number | null;
    basis: 'base' | 'active' | null;
    source: {itemId: number; prefabs: string[]; method: string; parameter: string; gameBuild: string} | null;
}
export function fogRepellerReference(
    id: string,
    roomId: string,
    position: readonly number[],
    itemId: number,
    data?: NativeGameData
): FogRepellerReference | null {
    const evidence = repellerEvidenceResource.get().ranges.find(row => row.itemId === itemId);
    if (!evidence) return null;
    const block = data && nativeDataBlock(data, 'Item', itemId),
        prefabs = block?.[evidence.prefabField];
    // An overridden prefab cannot inherit the reviewed native range just from its item ID.
    const proven = Array.isArray(prefabs) && prefabs.length === evidence.prefabs.length && prefabs.every((value, index) => value === evidence.prefabs[index]);
    return {
        id,
        kind: itemId === 117 ? 'repeller' : 'turbine',
        roomId,
        position: [...position],
        radius: proven ? evidence.radiusMetres : null,
        basis: proven ? (evidence.basis as 'base' | 'active') : null,
        source: proven
            ? {
                  itemId,
                  prefabs: [...evidence.prefabs],
                  method: evidence.method,
                  parameter: evidence.parameter,
                  gameBuild: repellerEvidenceResource.get().buildId
              }
            : null
    };
}
/** Only the 3D fog reference reads the reviewed ranges, so they are fetched with it, not with the page. */
export const loadFogRepellerRanges = (signal?: AbortSignal) => repellerEvidenceResource.load(signal);
/** Positions are authored references; ranges are reviewed base/active targets, never live states. */
export function fogRepellerReferences(project: MapProject, data?: NativeGameData): FogRepellerReference[] {
    return project.rooms.flatMap(room =>
        (room.fixedItems ?? []).flatMap(item => {
            const row = item.kind === 'item' ? fogRepellerReference(item.id, room.id, item.position, item.itemId, data) : null;
            return row ? [row] : [];
        })
    );
}
