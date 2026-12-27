import type {NativeGameDocument} from './map-native-types.ts';
import {GenerationRefusal, validateMapGenerationPlan, type GenerationRefusalCode, type MapGenerationPlan} from './map-generation-plan.ts';
import {mapGenerationOptionsSchema} from './map-generation-options.ts';
import type {MapProject, NativeRoomTemplate} from './map-types.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {generationBuiltInDoorway, generationRoomChoice, generationFootprint, generationRoomCenter, generationTurnPoint} from './map-generation-resolve.ts';
import {NATIVE_CELL} from './map-room-layout.ts';
import {normalizeYaw, sameYaw} from './yaw.ts';
import {dimensionRootPrefab} from './map-dimension-root.ts';
import {nativeObject, nativeObjects, nativeNumber, nativeString} from './map-native-values.ts';
import type {NativeBlock} from './map-types.ts';
import {plugHeightFact, seamMeets, seamTolerance} from '../room/room-seam.ts';
import {mapRoomMarkerIssues} from './map-room-marker-checks.ts';

export interface MapGenerationIssue {
    code: string;
    severity?: 'warning';
    roomId: string | null;
    zoneId: string | null;
    connectionId: string | null;
    exitId?: string;
    option?: string;
    shortfall?: number;
    path: string;
    message: string;
}
const generationRefusalKey = (code: GenerationRefusalCode) => 'mapEditor.generation.refusal.' + code;
export function generationRefusalIssue(
    error: GenerationRefusal,
    project: Pick<MapProject, 'rooms' | 'zones'> & Partial<MapProject>,
    plan?: MapGenerationPlan,
    language?: string
): MapGenerationIssue {
    plan ??= (error as GenerationRefusal & {plan?: MapGenerationPlan}).plan;
    const match =
        /^(?:\$\.)?(rooms|connections|unpairedExits|areaRules|zones|operations|dimensions|resources|sequences|authorMap|nativeInputs|levels)\[(\d+)\]/.exec(
            error.path
        );
    const index = match ? Number(match[2]) : -1,
        table = match?.[1];
    const connection = table === 'connections' ? plan?.connections[index] : undefined;
    const operation = table === 'operations' ? plan?.operations[index] : undefined,
        author = table === 'authorMap' ? plan?.authorMap[index] : operation && plan?.authorMap[operation.author];
    const dimension = table === 'dimensions' ? plan?.dimensions[index] : undefined,
        sequence = table === 'sequences' ? plan?.sequences[index] : undefined;
    const resourceRoom =
        table === 'resources'
            ? plan?.rooms.find(
                  room =>
                      project.rooms.some(row => row.id === room.id) &&
                      (room.resource === index ||
                          plan.sequences.some(row => row.kind === 'room' && row.zone === room.zone && row.elements.some(element => element.resource === index)))
              )
            : undefined;
    const level = table === 'levels' ? plan?.levels[index] : table === 'nativeInputs' ? plan?.levels.find(level => level.id === project.id) : undefined;
    const owner =
        table === 'rooms'
            ? plan?.rooms[index]
            : connection
              ? plan?.rooms[connection.toRoom]
              : table === 'unpairedExits'
                ? plan?.rooms[plan.unpairedExits[index]?.room]
                : table === 'areaRules'
                  ? plan?.rooms[plan.areaRules[index]?.room]
                  : dimension
                    ? plan?.rooms[dimension.rootRoom]
                    : sequence
                      ? plan?.rooms[plan.zones[sequence.zone]?.rootRoom]
                      : level
                        ? plan?.rooms[level.rooms.start]
                        : resourceRoom;
    const named = project.rooms.filter(
        room =>
            room.id === (owner?.id ?? author?.roomId) ||
            room.id === error.path ||
            error.path === 'rooms.' + room.id ||
            error.path === 'connections.' + room.id ||
            error.path.startsWith(room.id + '/') ||
            error.path.startsWith('rooms.' + room.id + '.') ||
            error.path.startsWith('connections.' + room.id + '.')
    );
    const sources = project.rooms.filter(room => room.sourcePrefab === error.path || room.connection?.plugPrefab === error.path);
    let room = named.length === 1 ? named[0] : sources.length === 1 ? sources[0] : undefined;
    const zoneId = room?.zoneId ?? (table === 'zones' ? plan?.zones[index]?.id : author?.zoneId);
    let zone = project.zones.find(
        zone =>
            zone.id === zoneId ||
            zone.id === error.path ||
            error.path === 'zones.' + zone.id ||
            error.path.startsWith(zone.id + '/') ||
            error.path.startsWith('zones.' + zone.id + '.')
    );
    if (!room && !zone) {
        const dimensionKey = Object.keys(project.generation?.dimensions ?? {}).find(
            id => error.path === id || error.path === 'dimensions.' + id || error.path.startsWith(id + '/') || error.path.startsWith('dimensions.' + id + '.')
        );
        const layout = dimensionKey && project.native?.layouts.find(row => (row.dimensionId ?? 'main') === dimensionKey);
        zone = layout ? project.zones.find(zone => zone.id === layout.rootZoneId) : undefined;
    }
    room ??= zone ? project.rooms.find(row => row.zoneId === zone!.id) : undefined;
    // A package pin or missing global input is a level-wide refusal; the real entry is its focus.
    if (!room && !zone && !match && ['pins', 'bindings', 'plan', 'layoutOwners', '$'].includes(error.path))
        room = project.rooms.find(row => row.id === project.entryRoomId);
    zone ??= project.zones.find(row => row.id === room?.zoneId);
    const connectionCode = /^gen-(?:connection|exit|height-family|source-door|expander)/.test(error.code);
    const unpaired = table === 'unpairedExits' ? plan?.unpairedExits[index] : undefined;
    const exitId =
        unpaired && plan
            ? plan.resources[plan.rooms[unpaired.room].resource].descriptor.exits[unpaired.exit]?.id
            : (author?.exitId ?? room?.connection?.doorwayId);
    const connectionId =
        room &&
        (unpaired ||
            connection ||
            connectionCode ||
            error.path.startsWith('connections.') ||
            error.path.startsWith(room.id + '/entry') ||
            error.path.startsWith(room.id + '/directions')) &&
        exitId
            ? room.id
            : null;
    return {
        code: error.code,
        path: error.path,
        roomId: room?.id ?? null,
        zoneId: zone?.id ?? null,
        connectionId,
        ...(connectionId ? {exitId} : {}),
        message: t(generationRefusalKey(error.code), {}, language)
    };
}
/** Author intent remains editable while unsupported requests are blocked at the existing export gate. */
export function mapGenerationIssues(project: MapProject, templates: readonly NativeRoomTemplate[], language?: string): MapGenerationIssue[] {
    const result: MapGenerationIssue[] = mapRoomMarkerIssues(project, undefined, language),
        parsed = mapGenerationOptionsSchema.safeParse(project.generation ?? {});
    const add = (code: GenerationRefusalCode, path: string) =>
        result.push(generationRefusalIssue(new GenerationRefusal(code, path), project, undefined, language));
    if (!parsed.success) {
        for (const issue of parsed.error.issues) add('gen-format', issue.path.join('.'));
        return result;
    }
    // Shape/reference admission only. Layout, count and support decisions below read the compiled plan.
    for (const id of Object.keys(parsed.data.rooms ?? {})) if (!project.rooms.some(room => room.id === id)) add('gen-reference-missing', 'rooms.' + id);
    for (const [id, option] of Object.entries(parsed.data.connections ?? {})) {
        const room = project.rooms.find(room => room.id === id);
        if (!room?.connection) add('gen-connection-mismatch', 'connections.' + id);
        else if (option.noDoorProbability !== undefined && project.rooms.find(row => row.id === room.connection!.fromRoomId)?.zoneId !== room.zoneId)
            add('gen-source-door-required', 'connections.' + id + '.noDoorProbability');
    }
    for (const [id, option] of Object.entries(parsed.data.zones ?? {})) {
        if (!project.zones.some(zone => zone.id === id)) add('gen-reference-missing', 'zones.' + id);
        for (const [key, seed] of Object.entries(option.seeds ?? {}))
            if (seed?.mode === 'fixed' && seed.type !== 'int32') add('gen-format', `zones.${id}.seeds.${key}`);
    }
    return result;
}

/** Reader refusals and deterministic offline bounds use the same located issue format. */
export function inspectCompiledGeneration(
    plan: MapGenerationPlan,
    project: MapProject,
    language?: string,
    files: Readonly<Record<string, string>> = {}
): MapGenerationIssue[] {
    try {
        validateMapGenerationPlan(plan);
    } catch (error) {
        if (error instanceof GenerationRefusal) return [generationRefusalIssue(error, project, plan, language)];
        throw error;
    }
    const result: MapGenerationIssue[] = [],
        occupied = new Map<string, string>();
    const refuse = (code: GenerationRefusalCode, path: string) =>
        result.push(generationRefusalIssue(new GenerationRefusal(code, path), project, plan, language));
    const snapshots = new Map<number, {blocks: {data: NativeBlock}[]}>();
    for (const input of plan.nativeInputs) {
        const captured = files[input.path];
        if (!captured) {
            refuse('gen-reference-missing', `nativeInputs[${input.index}]`);
            continue;
        }
        try {
            snapshots.set(input.index, JSON.parse(captured));
        } catch {
            refuse('gen-format', `nativeInputs[${input.index}]`);
        }
    }
    const block = (ref: {input: number; block: number}) => snapshots.get(ref.input)?.blocks[ref.block]?.data;
    const configs = new Map(plan.dimensions.map(dimension => [dimension.index, nativeObject(block(dimension.resourceSet)?.LevelGenConfig)]));
    for (const dimension of plan.dimensions) {
        const path = `dimensions[${dimension.index}]`,
            config = configs.get(dimension.index),
            size = nativeNumber(config?.GridSize),
            cell = nativeNumber(config?.CellDimension);
        if (!Number.isInteger(size) || size! <= 0 || size! * size! > 2147483647 || !Number.isFinite(cell) || cell! <= 0)
            refuse('gen-grid-range', path + '.grid');
        if (cell !== undefined && cell !== NATIVE_CELL) refuse('gen-grid-cell-unsupported', path + '.grid');
        if (dimension.nativeAddress === 0 && (!dimension.enabled || dimension.mode !== 'native')) refuse('gen-dimension-mismatch', path + '.mode');
        if (dimension.nativeAddress !== 0 && dimension.enabled) {
            const root = plan.rooms[dimension.rootRoom];
            let prefab = plan.resources[root.resource].prefabPath;
            try {
                prefab = generationRoomChoice(plan, root).resource.prefabPath;
            } catch (error) {
                if (!(error instanceof GenerationRefusal)) throw error;
            }
            const settings = dimension.dimensionBlock && nativeObject(block(dimension.dimensionBlock)?.DimensionData);
            if (!settings || settings.IsStaticDimension !== (dimension.mode !== 'native')) refuse('gen-dimension-mismatch', path + '.mode');
            if (plan.resources[root.resource].origin === 'vanilla' && settings?.DimensionGeomorph !== prefab)
                refuse('gen-dimension-mismatch', path + '.rootRoom');
            // A room built from pieces brings its own floor transition (the root recipe, RoomRecipeFunctions); a vanilla room must carry one.
            if (plan.resources[root.resource].origin === 'vanilla' && !dimensionRootPrefab(prefab))
                result.push({
                    ...generationRefusalIssue(new GenerationRefusal('gen-resource-missing', path + '.rootRoom'), project, plan, language),
                    code: 'gen-dimension-root',
                    message: t('mapEditor.generation.dimensionRoot', {room: project.rooms.find(room => room.id === root.id)?.name ?? root.id}, language)
                });
        }
        if (!dimension.enabled || dimension.mode !== 'static') continue;
        const zones = plan.zones.filter(zone => zone.dimension === dimension.index);
        if (zones.length !== 1) {
            refuse('gen-static-zone-unsupported', path + '.zones');
            continue;
        }
        const zone = zones[0],
            rooms = plan.rooms.filter(room => room.zone === zone.index),
            zp = `zones[${zone.index}]`;
        if (zone.layer !== 0 || zone.localIndex !== 0 || zone.source) refuse('gen-static-zone-unsupported', zp + '.source');
        if (rooms.length !== 1) {
            refuse('gen-static-room-unsupported', zp + '.rooms');
            continue;
        }
        const room = rooms[0],
            rp = `rooms[${room.index}]`,
            choice = generationRoomChoice(plan, room);
        if (
            dimension.rootRoom !== room.index ||
            zone.rootRoom !== room.index ||
            room.rootRole !== 'dimension' ||
            room.parentConnection !== null ||
            plan.connections.some(row => row.fromRoom === room.index || row.toRoom === room.index) ||
            (zone.stop.expansionCount !== null && zone.stop.expansionCount !== 0) ||
            (room.placement &&
                (room.placement.space !== 'dimension-grid' ||
                    room.placement.x !== 0 ||
                    room.placement.z !== 0 ||
                    room.placement.offsetX !== 0 ||
                    room.placement.offsetZ !== 0)) ||
            (room.height !== null && Math.abs(room.height) > 0.0001) ||
            choice.resource.category !== 'custom-geomorph'
        )
            refuse('gen-static-room-unsupported', rp + '.placement');
    }
    for (const room of plan.rooms) {
        let choice: ReturnType<typeof generationRoomChoice>;
        try {
            choice = generationRoomChoice(plan, room);
        } catch (error) {
            if (error instanceof GenerationRefusal) {
                result.push(generationRefusalIssue(error, project, plan, language));
                continue;
            }
            throw error;
        }
        const original = plan.resources[room.resource].descriptor;
        if (!choice.mapped || original.areas.some((_, i) => choice.area(i) < 0) || original.exits.some((_, i) => choice.exit(i) < 0))
            refuse('gen-sequence-address-unsupported', `rooms[${room.index}].resource`);
        if (room.rootRole === 'elevator' && (choice.resource.category !== 'elevator' || room.parentConnection !== null))
            refuse('gen-root-role-unsupported', `rooms[${room.index}].rootRole`);
        if (!room.placement) continue;
        const zone = plan.zones[room.zone],
            dimension = plan.dimensions[zone.dimension];
        const config = configs.get(dimension.index),
            size = nativeNumber(config?.GridSize),
            cellSize = nativeNumber(config?.CellDimension);
        if (!Number.isInteger(size) || size! <= 0 || !Number.isFinite(cellSize) || cellSize! <= 0) {
            refuse('gen-format', `rooms[${room.index}].placement`);
            continue;
        }
        const min = -Math.floor(size! / 2),
            max = min + size!;
        const rotation = room.rotation.mode === 'absolute' ? room.rotation.yaw : null;
        if (rotation === null) continue; // No generated seed is available; do not invent a random or native direction.
        for (const cell of generationFootprint(plan, room) ?? []) {
            const px = cell.x + room.placement.x,
                pz = cell.z + room.placement.z,
                key = dimension.index + ':' + px + ':' + pz;
            if (px < min || px >= max || pz < min || pz >= max) refuse('gen-grid-range', `rooms[${room.index}].placement`);
            if (occupied.has(key) && occupied.get(key) !== room.id) refuse('gen-room-overlap', `rooms[${room.index}].placement`);
            else occupied.set(key, room.id);
        }
    }
    for (const zone of plan.zones) {
        const rooms = plan.rooms.filter(room => room.zone === zone.index),
            path = `zones[${zone.index}]`;
        let count = 0,
            choicesKnown = true;
        for (const room of rooms) {
            try {
                count += generationRoomChoice(plan, room).resource.descriptor.areas.length;
            } catch (error) {
                if (!(error instanceof GenerationRefusal)) throw error;
                choicesKnown = false;
            }
        }
        if (zone.stop.areaCount !== null && choicesKnown && zone.stop.areaCount !== count) {
            const issue = generationRefusalIssue(new GenerationRefusal('gen-area-count-unsatisfied', path + '.stop.areaCount'), project, plan, language);
            result.push({
                ...issue,
                shortfall: zone.stop.areaCount - count,
                message: t(
                    'mapEditor.generation.countMismatch',
                    {requested: zone.stop.areaCount, actual: count, difference: zone.stop.areaCount - count},
                    language
                )
            });
        }
        const expansions = rooms.filter(room => !['elevator', 'dimension'].includes(room.rootRole)).length;
        if (zone.stop.expansionCount !== null && zone.stop.expansionCount !== expansions)
            refuse('gen-expansion-count-unsatisfied', path + '.stop.expansionCount');
    }
    const familyIndex = {same: 0, 'single-drop': 1, 'double-drop': 2},
        metres = (value: number) => Number(value.toFixed(2));
    for (const connection of plan.connections) {
        const path = `connections[${connection.index}]`,
            from = plan.rooms[connection.fromRoom],
            to = plan.rooms[connection.toRoom];
        let a: ReturnType<typeof generationRoomChoice>, b: ReturnType<typeof generationRoomChoice>;
        try {
            a = generationRoomChoice(plan, from);
            b = generationRoomChoice(plan, to);
        } catch (error) {
            if (!(error instanceof GenerationRefusal)) throw error;
            continue;
        }
        const aExit = a.exit(connection.fromExit),
            bExit = b.exit(connection.toExit),
            ae = a.resource.descriptor.exits[aExit],
            be = b.resource.descriptor.exits[bExit];
        if (!ae || !be) continue;
        if (connection.edge === 'zone-entry' && connection.noDoorProbability !== null) refuse('gen-source-door-required', path + '.noDoorProbability');
        if (
            connection.directions &&
            connection.directions[(['forward', 'right', 'backward', 'left'] as const)[Math.round(normalizeYaw(ae.yaw) / 90) % 4]] === null
        )
            refuse('gen-connection-mismatch', path + '.directions');
        // At a built-in doorway only the zone entry is built by the plain plug job that can carry a named door or connector.
        if (
            connection.edge !== 'zone-entry' &&
            (generationBuiltInDoorway(a.resource, aExit) || generationBuiltInDoorway(b.resource, bExit)) &&
            (connection.resource !== null || ['weak', 'security', 'apex', 'bulkhead'].includes(connection.door))
        )
            refuse('gen-custom-plug-door', path + '.door');
        const resource = connection.resource === null ? null : plan.resources[connection.resource];
        if (resource) {
            const set = block(resource.complexResourceSet),
                pools = Object.entries(set ?? {})
                    .filter(([, value]) => nativeObjects(value).some(row => nativeString(row.Prefab)?.toLowerCase() === resource.prefabPath.toLowerCase()))
                    .map(([key]) => key);
            const gates = pools.some(pool => pool.includes('WithGates')),
                noGates = pools.some(pool => pool.includes('NoGates'));
            const probability = connection.noDoorProbability;
            const requiresGate =
                probability !== null
                    ? probability <= 0
                        ? true
                        : probability >= 1
                          ? false
                          : null
                    : connection.door === 'native'
                      ? null
                      : connection.door !== 'none';
            // A fixed connector cannot satisfy both outcomes of a nontrivial host-seed probability.
            if (
                connection.selection === 'explicit' &&
                ((requiresGate === null && probability !== null && gates !== noGates) ||
                    (requiresGate === true && !gates) ||
                    (requiresGate === false && !noGates))
            )
                refuse('gen-connection-incompatible', path + '.door');
            const fact = plugHeightFact(resource.prefabPath);
            if (!fact || fact.family !== familyIndex[connection.heightFamily]) refuse('gen-connection-height', path + '.heightFamily');
            else if (from.height !== null && to.height !== null) {
                // The original game checks none of this (LG_BuildPlugJob.Build only picks the family from the two socket heights), so how far the two
                // doorways are from the assembly's own rise is a hint with both numbers, never a refusal.
                const delta = Math.abs(to.height + be.position.y - from.height - ae.position.y),
                    gap = fact.family === 0 ? delta : Math.abs(delta - fact.nominalRise);
                if (gap > seamTolerance.aligned)
                    result.push({
                        ...generationRefusalIssue(new GenerationRefusal('gen-connection-height', path + '.heightFamily'), project, plan, language),
                        severity: 'warning',
                        message: t(
                            fact.family === 0 ? 'mapEditor.generation.connectionStep' : 'mapEditor.generation.connectionRiseGap',
                            {delta: metres(delta), rise: metres(fact.nominalRise), gap: metres(gap)},
                            language
                        )
                    });
            }
        }
        if (from.rotation.mode === 'absolute' && to.rotation.mode === 'absolute') {
            if (!sameYaw(from.rotation.yaw + ae.yaw + 180, to.rotation.yaw + be.yaw)) refuse('gen-exit-mismatch', path + '.rotation');
            const ac = generationRoomCenter(plan, from),
                bc = generationRoomCenter(plan, to),
                cell = nativeNumber(configs.get(plan.zones[from.zone].dimension)?.CellDimension);
            if (ac && bc && cell && from.placement?.space === 'dimension-grid' && to.placement?.space === 'dimension-grid') {
                const ap = generationTurnPoint(ae.position.x, ae.position.z, from.rotation.yaw),
                    bp = generationTurnPoint(be.position.x, be.position.z, to.rotation.yaw);
                const dx = (from.placement.x + ac[0] - to.placement.x - bc[0]) * cell + from.placement.offsetX - to.placement.offsetX + ap[0] - bp[0],
                    dz = (from.placement.z + ac[1] - to.placement.z - bc[1]) * cell + from.placement.offsetZ - to.placement.offsetZ + ap[1] - bp[1];
                if (!seamMeets(dx, dz)) refuse('gen-exit-mismatch', path + '.placement');
            }
        }
    }
    return result;
}

export function compiledGenerationIssues(
    project: MapProject,
    game: NativeGameDocument,
    templates: readonly NativeRoomTemplate[],
    language?: string
): MapGenerationIssue[] {
    const issues = [
        ...mapGenerationIssues(project, templates, language),
        ...(game.rules?.generationIssues ?? []),
        ...(game.rules?.generation ? inspectCompiledGeneration(game.rules.generation.plan, project, language, game.rules.generation.files) : [])
    ];
    return [...new Map(issues.map(issue => [JSON.stringify([issue.code, issue.roomId, issue.zoneId, issue.path]), issue])).values()];
}
