import {formatVersion} from '../forge-version.ts';
import {blankRoomDesignForRoom, blankRoomExitPath, blankRoomGenerationFacts, roomRecordPrefab} from '../room/blank-room-recipe.ts';
import {blankRoomDefaultSubComplex, blankRoomSource, blankRoomStartSource} from '../room/blank-room-design.ts';
import {slotLeftOpen} from '../room/connector-keepout.ts';
import {defaultCap} from '../room/room-boundaries.ts';
import {nativeCapPrefabs} from './map-native-resource-set.ts';
import {forgeEngineIdentity} from '../forge-release.ts';
import {planRuntimeOf} from '../runtime-schema.ts';
import {defineDataResource} from '../lib/data-resource.ts';
const plugHeightsResource = defineDataResource(
    'data/native/plug-heights.json',
    value => value as {assemblies: Record<string, {family: number; nominalRise: number} | undefined>}
);
import {
    GenerationRefusal,
    generationSha256,
    writeMapGenerationPlan,
    readMapGenerationPlan,
    type MapGenerationPlan,
    type GenerationBlockRef,
    type GenerationResource,
    type GenerationSeed,
    type GenerationRoomAddressMap
} from './map-generation-plan.ts';
import {outwardYaw, turnFootprint} from './yaw.ts';
import {generationDimensionKey, generationRotation, mapGenerationOptionsSchema, type MapGenerationRoomSequenceAddress} from './map-generation-options.ts';
import {nativeDesignSignature} from './map-design-signature.ts';
import {persistMapProject} from './map-room-references.ts';
import {generationDimensionTiles} from './map-generation-layout.ts';
import {connectionSeam} from './map-room-altitude.ts';
import {projectRoomLinks, roomLinkSeam} from './map-room-links.ts';
import {fnv1a32} from '../lib/hash.ts';
import {createAnchorAssigner, roomFootprints, roomProfiles, roomRoot, withResolvedPlacements, type MapRoomTile} from './map-room-layout.ts';
import {generationBuiltInDoorway, generationRoomChoice, settleGenerationPlan} from './map-generation-resolve.ts';
import {nativeObject, nativeObjects, nativeNumber, nativeString} from './map-native-values.ts';
import {isRecord, isFiniteNumber, jsonFileText as json} from '../json.ts';
import {zoneOrder} from './map-zone-tree.ts';
import {blockFor} from './map-native-lookup.ts';
import {recipeRootRole} from './map-dimension-root.ts';
import type {MapProject, MapRoom, NativeBlock, NativeRoomTemplate} from './map-types.ts';
import type {NativeDataBlock, NativeGameData, NativeGameDocument} from './map-native-types.ts';

export interface CompiledMapGeneration {
    plan: MapGenerationPlan;
    files: Record<string, string>;
}
const nativeSeed = (): GenerationSeed => ({mode: 'native'});
const range = (start: number, count = 0) => ({start, count});
const inputKinds = ['Rundown', 'LevelLayout', 'Dimension', 'LevelGenSettings', 'ComplexResourceSet', 'Coverage'] as const;
type InputKind = (typeof inputKinds)[number];
const heightFamilies = ['same', 'single-drop', 'double-drop'] as const;
/** The height family a fixed native passage piece belongs to, read from the game's own plug assemblies. */
const plugHeightFamily = (prefabPath: string) =>
    heightFamilies[(plugHeightsResource.get().assemblies as Record<string, {family: number} | undefined>)[prefabPath.toLowerCase()]?.family ?? -1];
function refuse(code: ConstructorParameters<typeof GenerationRefusal>[0], path: string): never {
    throw new GenerationRefusal(code, path);
}
/** The plan position of a room: its anchor cell, chosen from its footprint, and the offset that puts its root back where the author placed it. */
function generationPlacement(
    assign: ReturnType<typeof createAnchorAssigner>,
    room: MapRoom,
    tile: MapRoomTile,
    footprint: readonly {x: number; z: number}[],
    footprintOf: ReturnType<typeof roomFootprints>,
    authored: boolean
) {
    // An authored room registers its anchor cell only, at any yaw; its geometry may overhang the neighbouring cells.
    const cells = authored ? [{x: 0, z: 0}] : turnFootprint(footprint, tile.rotation);
    const [x, , z] = roomRoot(tile),
        area = footprintOf(room),
        rect = area ? {x0: area.x - area.w / 2, z0: area.z - area.d / 2, x1: area.x + area.w / 2, z1: area.z + area.d / 2} : undefined;
    const anchor = assign({root: [x, z], cells, rect}) ?? refuse('gen-cell-owner-conflict', room.id);
    return {space: 'dimension-grid' as const, x: anchor.x, z: anchor.z, offsetX: anchor.offsetX, offsetZ: anchor.offsetZ};
}

/** Native inputs are frozen after author values have been applied; no legacy tuner is read here. */
export async function compileMapGeneration(
    project: MapProject,
    game: NativeGameDocument,
    data: NativeGameData,
    templates: readonly NativeRoomTemplate[],
    context: {packageId?: string; version?: string; reference?: string} = {}
): Promise<CompiledMapGeneration> {
    // Materialized room fields and the resolver's archive are not part of the saved work.
    const options = mapGenerationOptionsSchema.parse(project.generation ?? {}),
        revision = await nativeDesignSignature(persistMapProject(project));
    const dimensionTiles = generationDimensionTiles(project, templates),
        profileOf = roomProfiles([...templates]),
        footprintOf = roomFootprints(templates, project.roomLibrary);
    const plan: MapGenerationPlan = {
        kind: 'forge-map-generation',
        schemaVersion: formatVersion,
        package: {id: context.packageId ?? 'forge.preview', version: context.version ?? '1.0.0'},
        source: {id: project.id, revision},
        runtime: planRuntimeOf(forgeEngineIdentity),
        generationFormat: {id: 'forge-map-generation', version: formatVersion},
        nativeInputs: [],
        resources: [],
        levels: [],
        dimensions: [],
        zones: [],
        rooms: [],
        connections: [],
        unpairedExits: [],
        areaRules: [],
        sequences: [],
        operations: [],
        authorMap: []
    };
    try {
        // No authored rooms or generation requests: the empty plan leaves the native generation stream untouched.
        if (!project.rooms.length && !Object.keys(options).length) return {plan: readMapGenerationPlan(writeMapGenerationPlan(plan)), files: {}};
        if (!game.bindings) refuse('gen-reference-missing', 'bindings');
        const bindings = game.bindings!,
            snapshots: {kind: InputKind; id: number; data: NativeBlock}[] = [];
        const inputPath = `forge/generation-inputs/${revision}.forge`;
        const input = {
            index: 0,
            id: project.id + '/native',
            path: inputPath,
            byteLength: 0,
            sha256: '0'.repeat(64),
            ownerPackage: plan.package.id,
            blocks: [] as MapGenerationPlan['nativeInputs'][number]['blocks']
        };
        plan.nativeInputs.push(input);
        const block = (kind: InputKind, id: number): GenerationBlockRef => {
            let row = input.blocks.find(row => row.kind === kind && row.id === id);
            if (!row) {
                const value = blockFor(game, data, kind, id);
                if (!value) refuse('gen-reference-missing', `${kind}:${id}`);
                row = {index: input.blocks.length, kind, id};
                input.blocks.push(row);
                snapshots.push({kind, id, data: structuredClone(value!)});
            }
            return {input: 0, block: row.index};
        };
        const activeSets = new Set<number>([
            nativeNumber(nativeObject(game.level.Expedition)?.ComplexResourceData)!,
            ...nativeObjects(game.level.DimensionDatas).flatMap(row => {
                const dimension = blockFor(game, data, 'Dimension', nativeNumber(row.DimensionData) ?? 0);
                const set = nativeNumber(nativeObject(dimension?.DimensionData)?.DimensionResourceSetID);
                return set === undefined ? [] : [set];
            })
        ]);
        const resources = (game.blocks.ComplexResourceSet ?? [])
            .concat((data.ComplexResourceSet?.Blocks ?? []).filter(row => !game.blocks.ComplexResourceSet?.some(own => own.persistentID === row.persistentID)))
            .sort((a, b) => Number(activeSets.has(b.persistentID)) - Number(activeSets.has(a.persistentID)));
        const generatedSets = new Set((game.blocks.ComplexResourceSet ?? []).map(row => row.persistentID));
        const templateFor = (path: string) => templates.find(row => row.sourcePrefab?.toLowerCase() === path.toLowerCase());
        const mainResourceSet = nativeNumber(nativeObject(game.level.Expedition)?.ComplexResourceData);
        const forgeRoomDonors = new Map<number, number[]>(),
            forgeRoomResources = new Map<string, number>(),
            roomResources = new Map<string, number>(),
            rootRecipeResources = new Map<number, 'elevator' | 'dimension'>(),
            forgeRoomSeals = new Map<number, Map<string, string>>();
        const roomResourceSet = (room: MapRoom, resourcePath: string): number => {
            const zone = project.zones.find(row => row.id === room.zoneId),
                layout = project.native?.layouts.find(row => row.id === zone?.layoutId);
            if (!zone || !layout) refuse('gen-layout-owner', resourcePath + '/dimension');
            if (!layout.dimensionId) {
                if (mainResourceSet === undefined) refuse('gen-resource-missing', resourcePath + '/resourceSet');
                return mainResourceSet!;
            }
            const declaration = project.native?.dimensions.find(row => row.id === layout.dimensionId);
            if (!declaration) refuse('gen-dimension-mismatch', resourcePath + '/dimension');
            const dimensionRow = nativeObjects(game.level.DimensionDatas).find(row => row.DimensionIndex === declaration!.index);
            const dimension = blockFor(
                game,
                data,
                'Dimension',
                nativeNumber(dimensionRow?.DimensionData) ?? refuse('gen-reference-missing', resourcePath + '/dimension')
            );
            return (
                nativeNumber(nativeObject(dimension?.DimensionData)?.DimensionResourceSetID) ?? refuse('gen-resource-missing', resourcePath + '/resourceSet')
            );
        };
        /** A Forge blank room is registered in the frozen native resource set of the dimension that places it.
         *  Its descriptor is the recipe's own one 64 m cell, external doors and areas. */
        const forgeRoomResource = async (room: MapRoom, prefabPath: string, resourcePath: string): Promise<number> => {
            const resourceSetId = roomResourceSet(room, resourcePath),
                key = resourceSetId + '\0' + prefabPath;
            const existing = forgeRoomResources.get(key);
            if (existing !== undefined) return existing;
            const design = blankRoomDesignForRoom(room, project.roomLibrary);
            if (!design) return refuse('gen-resource-missing', resourcePath);
            // A root recipe takes the place of a floor transition built from the vanilla shaft donor: the level's start room is the
            // elevator resource, another dimension's first room that dimension's root. Each may only be that root (checked once the roles are known, below).
            const role = recipeRootRole(project, room),
                start = role === 'start';
            const layout = project.native!.layouts.find(row => row.id === project.zones.find(zone => zone.id === room.zoneId)!.layoutId)!;
            const generated = bindings.blocks['generated:ComplexResourceSet:generation:' + (layout.dimensionId ?? 'main')];
            const receipt = generated ?? (layout.dimensionId ? undefined : bindings.blocks['generated:ComplexResourceSet:main']);
            if ((receipt && (receipt.type !== 'ComplexResourceSet' || receipt.id !== resourceSetId)) || (!layout.dimensionId && !receipt))
                refuse('gen-pin-mismatch', resourcePath + '/resourceSet');
            const donor = resources.flatMap(set =>
                Object.values(set).flatMap(value =>
                    nativeObjects(value).filter(row => nativeString(row.Prefab)?.toLowerCase() === blankRoomSource.toLowerCase())
                )
            )[0];
            if (!donor) refuse('gen-resource-missing', resourcePath + '/donor');
            const facts = blankRoomGenerationFacts(design, room.name);
            const exits = facts.exits.map((door, index) => {
                if (!door.area) return refuse('gen-footprint-ambiguous', resourcePath + '/' + door.id);
                return {
                    index,
                    id: door.id,
                    hierarchyPath: blankRoomExitPath(!!role, facts.areas, door.area, door.id),
                    position: {x: door.position[0], y: door.position[1], z: door.position[2]},
                    yaw: outwardYaw(door.outward[0], door.outward[2])
                };
            });
            const descriptorHash = await generationSha256(
                new TextEncoder().encode(JSON.stringify({origin: 'forge-room', prefabPath, design, ...(role ? {[role]: true} : {})}))
            );
            const resource: GenerationResource = {
                index: plan.resources.length,
                // One resource per locked revision: two versions of one room in a level (or a Rundown) are two prefabs.
                id: room.reference!.id + '@' + room.reference!.revision + '@resource-set:' + resourceSetId,
                revision: descriptorHash,
                origin: 'forge-room',
                complexResourceSet: block('ComplexResourceSet', resourceSetId),
                subComplex: String(donor!.SubComplex),
                shard: String(donor!.Shard),
                prefabPath,
                category: start ? 'elevator' : 'custom-geomorph',
                descriptor: {
                    id: room.reference!.id,
                    revision: descriptorHash,
                    sha256: descriptorHash,
                    footprint: [{x: 0, z: 0}],
                    exits,
                    areas: facts.areas.map(area => ({id: area.id, revision: descriptorHash}))
                }
            };
            plan.resources.push(resource);
            forgeRoomResources.set(key, resource.index);
            if (role) rootRecipeResources.set(resource.index, start ? 'elevator' : 'dimension');
            // A doorway that leaves its connector slot open, as a vanilla geomorph does, is closed unconnected the vanilla way: with a vanilla cap of the room's set,
            // settled here like every connector (the one the workshop previews). Any other doorway the author did not seal gets flat panels in the door (ForgeMap).
            const capPool = (exit: (typeof design.exits)[number]) =>
                nativeCapPrefabs(
                    blockFor(game, data, 'ComplexResourceSet', resourceSetId) as unknown as NativeBlock,
                    exit.subComplex ?? blankRoomDefaultSubComplex
                );
            forgeRoomSeals.set(
                resource.index,
                new Map(
                    design.exits.flatMap(exit => {
                        const seal = exit.seal ?? (slotLeftOpen(design, exit) ? (defaultCap(capPool(exit)) ?? undefined) : undefined);
                        return seal === undefined ? [] : [[exit.id, seal] as [string, string]];
                    })
                )
            );
            // The recipe clones original parts out of every vanilla geomorph its spawners come from, so each donor's complex must be loaded with the level;
            // a root recipe also keeps the vanilla elevator shaft's floor transition, so the shaft is one more donor.
            const donorIndexes: number[] = [];
            for (const path of role ? [...facts.donors, blankRoomStartSource] : facts.donors)
                donorIndexes.push(await addResource(path, undefined, undefined, resourcePath + '/donor'));
            forgeRoomDonors.set(resource.index, donorIndexes);
            return resource.index;
        };
        const addResource = async (path: string, expected?: GenerationResource['category'], room?: MapRoom, ownerPath?: string): Promise<number> => {
            const sourceRoom = room ? generationRoomSource(project, room, templateFor(path)) : undefined,
                resourcePath = ownerPath ?? (room ? room.id + '/resource' : path);
            // Forge recipes resolve through the locked room resource, never through a vanilla pool.
            if (sourceRoom?.origin === 'forge-room') return forgeRoomResource(room!, sourceRoom.prefabPath, resourcePath);
            const existing = plan.resources.find(row => row.prefabPath.toLowerCase() === path.toLowerCase());
            if (existing) return existing.index;
            const candidates = resources.flatMap(set =>
                Object.entries(set).flatMap(([pool, value]) =>
                    nativeObjects(value)
                        .filter(row => nativeString(row.Prefab)?.toLowerCase() === path.toLowerCase())
                        .map(row => ({set, pool, row, origin: 'vanilla' as const}))
                )
            );
            // A room row the exporter copied into a generated set from another complex belongs to the vanilla set of its own complex: that set, not the copy's, is what the level must load.
            // A row the generated set's own complex lists stays with it. Among the vanilla sets, one that already owns a resource of this plan is preferred so the level loads as few sets as the rooms need.
            const fits = (row: (typeof candidates)[number]) => (expected ? resourceCategory(row.pool) === expected : true);
            const owners = new Set(plan.resources.map(row => input.blocks[row.complexResourceSet.block].id));
            const vanillaTypes = new Set(candidates.filter(row => !generatedSets.has(row.set.persistentID)).map(row => row.set.ComplexType));
            const own = candidates.filter(
                row =>
                    fits(row) &&
                    (expected !== undefined || !generatedSets.has(row.set.persistentID) || vanillaTypes.size === 0 || vanillaTypes.has(row.set.ComplexType))
            );
            const source = own.find(row => owners.has(row.set.persistentID)) ?? own[0] ?? candidates.find(fits);
            if (!source) refuse('gen-resource-missing', resourcePath);
            const {set, pool, row} = source!,
                category = resourceCategory(pool),
                template = templateFor(path);
            const descriptor = isRecord(template) && isRecord(template.descriptor) ? template.descriptor : undefined;
            const areas = Array.isArray(descriptor?.areas) ? descriptor.areas.filter(isRecord) : [];
            // LG_Area.Setup runs once per native area and reads that area's seed, so a sized room, custom geomorph or elevator whose template
            // publishes no area list cannot be generated; refuse here instead of compiling an empty area list the game rejects later.
            if (['room', 'custom-geomorph', 'elevator'].includes(category) && areas.length === 0)
                refuse('gen-descriptor-incomplete', resourcePath + '/descriptor/areas');
            const connectors = Array.isArray(descriptor?.connectors) ? descriptor.connectors.filter(isRecord).filter(row => row.expanderType === 'plug') : [];
            const declared = pool.match(/_(\d+)x(\d+)$/),
                footprint: {x: number; z: number}[] = [];
            const nativeGridShape = isRecord(template?.coverage) && isRecord(template.coverage.nativeGridShape) ? template.coverage.nativeGridShape : undefined;
            if (
                nativeGridShape &&
                (!Number.isInteger(nativeGridShape.value) ||
                    Number(nativeGridShape.value) < 0 ||
                    Number(nativeGridShape.value) > 4 ||
                    nativeGridShape.name !== ['s1x1', 's2x1', 's2x2', 'devLevel', 'custom'][Number(nativeGridShape.value)] ||
                    nativeGridShape.enum !== 'LG_GeomorphShapeType' ||
                    nativeGridShape.field !== 'LG_Geomorph.m_goShapeType')
            )
                refuse('gen-footprint-ambiguous', resourcePath + '/nativeGridShape');
            if (declared && ['room', 'custom-geomorph', 'elevator'].includes(category)) {
                const x = Number(declared[1]),
                    z = Number(declared[2]);
                if (x * z > 65536) refuse('gen-work-budget', resourcePath);
                if (nativeGridShape) {
                    const dimensions = [
                        [1, 1],
                        [2, 1],
                        [2, 2]
                    ][Number(nativeGridShape.value)];
                    if (dimensions && (dimensions[0] !== x || dimensions[1] !== z)) refuse('gen-footprint-ambiguous', resourcePath + '/nativeGridShape');
                }
                for (let a = 0; a < x; a++) for (let b = 0; b < z; b++) footprint.push({x: a, z: b});
            }
            const descriptorHash = await generationSha256(
                new TextEncoder().encode(JSON.stringify({pool, row, descriptor: descriptor ?? null, ...(nativeGridShape ? {nativeGridShape} : {})}))
            );
            const resource: GenerationResource = {
                index: plan.resources.length,
                id: template?.id ?? path,
                revision: descriptorHash,
                origin: sourceRoom?.origin ?? source!.origin,
                complexResourceSet: block('ComplexResourceSet', set.persistentID),
                subComplex: String(row.SubComplex),
                shard: String(row.Shard),
                prefabPath: nativeString(row.Prefab)!,
                category,
                descriptor: {
                    id: template?.id ?? path,
                    revision: descriptorHash,
                    sha256: descriptorHash,
                    footprint,
                    exits: connectors.map((exit, index) => {
                        const position = exit.position,
                            out = exit.outward;
                        if (
                            !Array.isArray(position) ||
                            position.length !== 3 ||
                            !position.every(value => isFiniteNumber(value)) ||
                            !Array.isArray(out) ||
                            out.length !== 3 ||
                            !out.every(value => isFiniteNumber(value)) ||
                            typeof exit.id !== 'string'
                        )
                            return refuse('gen-footprint-ambiguous', resourcePath);
                        return {
                            index,
                            id: String(exit.id),
                            hierarchyPath: exitHierarchyPath(template, descriptor, exit, resourcePath),
                            position: {x: Number(position[0]), y: Number(position[1]), z: Number(position[2])},
                            yaw: outwardYaw(Number(out[0]), Number(out[2]))
                        };
                    }),
                    areas: areas.map(area => ({id: String(area.id), revision: descriptorHash}))
                }
            };
            plan.resources.push(resource);
            return resource.index;
        };
        // Resource order preserves the existing first-use complex loading order, independent of zone sorting.
        for (const room of project.rooms) {
            if (!room.sourcePrefab) refuse('gen-resource-missing', room.id);
            roomResources.set(room.id, await addResource(room.sourcePrefab!, undefined, room));
        }
        for (const id of Object.keys(options.dimensions ?? {}))
            if (id !== 'main' && !project.native?.dimensions.some(row => row.id === id)) refuse('gen-dimension-mismatch', id);
        const dimensionIds = [
            null,
            ...(project.native?.dimensions ?? [])
                .filter(
                    dimension =>
                        Object.keys(options.dimensions?.[dimension.id] ?? {}).length > 0 ||
                        project.native?.layouts.some(
                            layout =>
                                layout.dimensionId === dimension.id &&
                                project.rooms.some(room => project.zones.find(zone => zone.id === room.zoneId)?.layoutId === layout.id)
                        )
                )
                .map(row => row.id)
        ];
        const level = {
            index: 0,
            id: project.id,
            reference: context.reference ?? '1:A:0',
            nativeInputs: range(0, 1),
            dimensions: range(0),
            zones: range(0),
            rooms: range(0),
            connections: range(0),
            operations: range(0)
        };
        plan.levels.push(level);
        const roomIndex = (id: string, ownerPath = id) => {
            const result = plan.rooms.findIndex(row => row.id === id);
            if (result < 0) refuse('gen-source-room', ownerPath);
            return result;
        };
        for (const dimensionId of dimensionIds) {
            const key = generationDimensionKey(dimensionId),
                opt = options.dimensions?.[key];
            const layouts = project.native?.layouts.filter(row => row.dimensionId === dimensionId).sort((a, b) => a.layer - b.layer) ?? [];
            const orderedZones = zoneOrder(project);
            const authoredZones = layouts.flatMap(layout =>
                project.zones.filter(zone => zone.layoutId === layout.id).sort((a, b) => orderedZones.indexOf(a.id) - orderedZones.indexOf(b.id))
            );
            if (!authoredZones.length) {
                if (opt && Object.values(opt).some(value => value !== undefined)) refuse('gen-root-invalid', key);
                continue;
            }
            const declaration = project.native?.dimensions.find(row => row.id === dimensionId),
                address = dimensionId ? declaration?.index : 0;
            if (address === undefined) refuse('gen-dimension-mismatch', key);
            const dimensionRow = nativeObjects(game.level.DimensionDatas).find(row => row.DimensionIndex === address);
            const dimensionBlock = dimensionId ? block('Dimension', nativeNumber(dimensionRow?.DimensionData) ?? refuse('gen-reference-missing', key)) : null;
            const nativeDimension = dimensionBlock ? snapshots[dimensionBlock.block].data : null;
            const dimensionData = nativeObject(nativeDimension?.DimensionData);
            const resourceSetId = dimensionId
                ? nativeNumber(dimensionData?.DimensionResourceSetID)
                : nativeNumber(nativeObject(game.level.Expedition)?.ComplexResourceData);
            if (resourceSetId === undefined) refuse('gen-resource-missing', key);
            const resourceSet = block('ComplexResourceSet', resourceSetId!);
            const dimension = {
                index: plan.dimensions.length,
                id: dimensionId ?? project.id + '/main',
                level: 0,
                nativeAddress: address!,
                dimensionBlock,
                levelGenConfig: {input: 0, owner: {kind: 'ComplexResourceSet' as const, id: resourceSetId!}, fieldPath: 'LevelGenConfig' as const},
                rootRoom: plan.rooms.length,
                resourceSet,
                extraResources: [] as number[],
                mode: opt?.mode ?? ((dimensionData?.IsStaticDimension === true ? 'static' : 'native') as 'native' | 'static'),
                enabled: opt?.enabled ?? dimensionRow?.Enabled !== false,
                zones: range(plan.zones.length)
            };
            plan.dimensions.push(dimension);
            const config = nativeObject(snapshots[resourceSet.block].data.LevelGenConfig);
            if (!config) refuse('gen-reference-missing', key + '/grid');
            if (opt?.grid && config!.GridSize !== opt.grid.size) refuse('gen-pin-mismatch', key + '/grid');
            // Cells are the engine's ownership record only: each room's cells follow its footprint (`createAnchorAssigner`).
            const assignAnchor = createAnchorAssigner();
            for (const zone of authoredZones) {
                const binding = bindings.zones[zone.id],
                    layoutBinding = binding && bindings.layouts[binding.layoutId];
                if (!binding || !layoutBinding) refuse('gen-layout-owner', zone.id);
                const zo = options.zones?.[zone.id],
                    nativeLayout = blockFor(game, data, 'LevelLayout', layoutBinding.id),
                    nativeZone = nativeObjects(nativeLayout?.Zones).find(row => row.LocalIndex === binding.index);
                if (!nativeZone) refuse('gen-reference-missing', zone.id);
                const z = {
                    index: plan.zones.length,
                    id: zone.id,
                    dimension: dimension.index,
                    layer: layoutBinding.layer,
                    localIndex: binding.index,
                    layout: block('LevelLayout', layoutBinding.id),
                    rootRoom: plan.rooms.length,
                    rooms: range(plan.rooms.length),
                    connections: range(0),
                    areaRules: range(plan.areaRules.length),
                    source: null as MapGenerationPlan['zones'][number]['source'],
                    stop: {
                        areaCount: zo?.areaCount ?? null,
                        coverage: nativeObject(nativeZone!.CoverageMinMax)
                            ? {minimum: Number(nativeObject(nativeZone!.CoverageMinMax)!.x), maximum: Number(nativeObject(nativeZone!.CoverageMinMax)!.y)}
                            : null,
                        expansionCount: zo?.expansionCount ?? null
                    },
                    seeds: {
                        zone: zo?.seeds?.zone ?? nativeFieldSeed(nativeZone!, 'SubSeed'),
                        marker: zo?.seeds?.marker ?? nativeFieldSeed(nativeZone!, 'MarkerSubSeed'),
                        light: zo?.seeds?.light ?? nativeFieldSeed(nativeZone!, 'LightsSubSeed')
                    }
                };
                plan.zones.push(z);
                const members = project.rooms.filter(room => room.zoneId === zone.id);
                // Parent before child, retaining explicit identities; a disconnected draft is refused by the reader/checks.
                const remaining = [...members],
                    ordered: MapRoom[] = [];
                while (remaining.length) {
                    const next = remaining.findIndex(room => !room.connection || !remaining.some(parent => parent.id === room.connection!.fromRoomId));
                    if (next < 0) refuse('gen-source-cycle', zone.id);
                    ordered.push(remaining.splice(next, 1)[0]);
                }
                for (const room of ordered) {
                    const resource = plan.resources[roomResources.get(room.id) ?? refuse('gen-resource-missing', room.id)],
                        ro = options.rooms?.[room.id],
                        tile = dimensionTiles.get(room.id);
                    const r = {
                        index: plan.rooms.length,
                        id: room.id,
                        room: room.reference ? {...room.reference} : refuse('gen-reference-missing', room.id + '/reference'),
                        zone: z.index,
                        resource: resource.index,
                        rootRole: (plan.rooms.length === dimension.rootRoom
                            ? address === 0
                                ? 'elevator'
                                : 'dimension'
                            : plan.rooms.length === z.rootRoom
                              ? 'zone'
                              : 'none') as MapGenerationPlan['rooms'][number]['rootRole'],
                        placement: tile
                            ? generationPlacement(
                                  assignAnchor,
                                  {...room, tile},
                                  tile,
                                  resource.descriptor.footprint,
                                  footprintOf,
                                  resource.origin === 'forge-room'
                              )
                            : null,
                        rotation: {mode: 'native'} as MapGenerationPlan['rooms'][number]['rotation'],
                        height: ro?.height ?? room.tile?.altitude ?? null,
                        parentConnection: null as number | null,
                        sourceExit: null as number | null,
                        areaRules: range(plan.areaRules.length)
                    };
                    plan.rooms.push(r);
                    if (ro?.areaOrder || ro?.areaSeeds || room.tile?.areaSeeds) {
                        const actual = resource.descriptor.areas,
                            order = ro?.areaOrder?.map(id => actual.findIndex(row => row.id === id)) ?? actual.map((_, i) => i);
                        const seeds =
                            ro?.areaSeeds ??
                            room.tile?.areaSeeds?.map(value => ({mode: 'fixed' as const, type: 'uint32' as const, value})) ??
                            actual.map(nativeSeed);
                        if (order.length !== actual.length || new Set(order).size !== actual.length || order.some(index => index < 0 || index >= actual.length))
                            refuse('gen-area-order', room.id + '/areaOrder');
                        if (seeds.length !== actual.length) refuse('gen-area-seed-count', room.id + '/areaSeeds');
                        plan.areaRules.push({index: plan.areaRules.length, id: room.id + '/areas', room: r.index, sourceAreas: actual, order, seeds});
                        r.areaRules.count = 1;
                    }
                }
                z.rooms.count = plan.rooms.length - z.rooms.start;
                z.areaRules.count = plan.areaRules.length - z.areaRules.start;
                if (zo?.rooms) {
                    const sequence = zo.rooms,
                        elements = [],
                        used = new Set<number>();
                    const members = plan.rooms.slice(z.rooms.start, z.rooms.start + z.rooms.count).filter(room => room.rootRole !== 'elevator');
                    for (const [element, path] of sequence.prefabs.entries()) {
                        const resource = await addResource(path, undefined, undefined, zone.id + '/rooms'),
                            target = plan.resources[resource];
                        const originals = [
                            ...new Set(
                                members
                                    .filter((_, ordinal) => (sequence.cycle ? ordinal % sequence.prefabs.length === element : ordinal === element))
                                    .map(room => room.resource)
                            )
                        ];
                        const addresses = originals.map(index => {
                            const source = plan.resources[index],
                                rules = (sequence.addresses ?? [])
                                    .map((row, index) => ({row, index}))
                                    .filter(
                                        ({row}) =>
                                            row.prefab.toLowerCase() === target.prefabPath.toLowerCase() &&
                                            row.sourcePrefab.toLowerCase() === source.prefabPath.toLowerCase()
                                    );
                            if (rules.length > 1) refuse('gen-sequence-address-unsupported', zone.id + '/rooms/addresses');
                            if (rules[0]) used.add(rules[0].index);
                            return roomSequenceAddresses(source, target, rules[0]?.row, zone.id + '/rooms/' + element + '/' + source.id);
                        });
                        elements.push({resource, addresses});
                    }
                    if ((sequence.addresses ?? []).some((_, index) => !used.has(index)))
                        refuse('gen-sequence-address-unsupported', zone.id + '/rooms/addresses');
                    plan.sequences.push({index: plan.sequences.length, id: zone.id + '/room', zone: z.index, kind: 'room', cycle: zo.rooms.cycle, elements});
                }
                if (zo?.connections) {
                    const elements = [];
                    for (const path of zo.connections.prefabs) elements.push(await addResource(path, 'connection', undefined, zone.id + '/connections'));
                    plan.sequences.push({
                        index: plan.sequences.length,
                        id: zone.id + '/connection',
                        zone: z.index,
                        kind: 'connection',
                        cycle: zo.connections.cycle,
                        elements
                    });
                }
                if (zo?.heights)
                    plan.sequences.push({
                        index: plan.sequences.length,
                        id: zone.id + '/height',
                        zone: z.index,
                        kind: 'height',
                        cycle: zo.heights.cycle,
                        elements: zo.heights.values
                    });
            }
            dimension.zones.count = plan.zones.length - dimension.zones.start;
            // 维度建好了区域却还没放房间：没有起点房间，生成器无从建起这个维度。指到它的起点区域，让作者先放第一间房。
            if (dimensionId && dimension.rootRoom === plan.rooms.length) refuse('gen-dimension-empty', authoredZones[0]!.id + '/rooms');
            if (opt?.rootRoomId) {
                const root = plan.rooms[roomIndex(opt.rootRoomId)];
                if (plan.zones[root.zone].dimension !== dimension.index) refuse('gen-dimension-mismatch', opt.rootRoomId + '/root');
                const previous = plan.rooms[dimension.rootRoom];
                if (previous !== root) previous.rootRole = previous.index === plan.zones[previous.zone].rootRoom ? 'zone' : 'none';
                root.rootRole = address === 0 ? 'elevator' : 'dimension';
                dimension.rootRoom = root.index;
                plan.zones[root.zone].rootRoom = root.index;
            }
        }
        // A root recipe is that floor transition itself: the start only the main dimension's root room, a dimension root only its dimension's.
        for (const r of plan.rooms) {
            const root = rootRecipeResources.get(r.resource);
            if (root && r.rootRole !== root) refuse('gen-root-role-unsupported', r.id + '/function');
        }
        for (const r of plan.rooms) {
            const tile = dimensionTiles.get(r.id),
                ro = options.rooms?.[r.id];
            r.rotation = generationRotation(ro?.rotation ?? (tile ? {mode: 'absolute', yaw: tile.rotation} : undefined), id =>
                roomIndex(id, r.id + '/rotation')
            );
        }
        // Every room instance leaves out the panels its own connections would stand behind; the room's recipe stays whole for its other instances (contract `3.2 I-DOCK).
        const removedParts = new Map<string, Set<string>>(),
            clear = (seam: ReturnType<typeof connectionSeam>) => {
                for (const row of seam?.clearance ?? [])
                    for (const part of row.removed) removedParts.set(row.roomId, (removedParts.get(row.roomId) ?? new Set()).add(part));
            };
        const exitIndex = (room: number, id: string) => {
            const index = plan.resources[plan.rooms[room].resource].descriptor.exits.findIndex(exit => exit.id === id);
            if (index < 0) refuse('gen-source-expander', plan.rooms[room].id + '/' + id);
            return index;
        };
        for (const zone of plan.zones) {
            zone.connections.start = plan.connections.length;
            for (const r of plan.rooms.slice(zone.rooms.start, zone.rooms.start + zone.rooms.count)) {
                const authored = project.rooms.find(row => row.id === r.id)!,
                    edge = authored.connection;
                if (!edge) continue;
                const from = roomIndex(edge.fromRoomId),
                    co = options.connections?.[r.id];
                if (co?.noDoorProbability !== undefined && plan.rooms[from].zone !== r.zone)
                    refuse('gen-source-door-required', 'connections.' + r.id + '.noDoorProbability');
                let directions: MapGenerationPlan['connections'][number]['directions'] = null;
                if (co?.directions && Object.values(co.directions).some(Boolean)) {
                    directions = {forward: null, right: null, backward: null, left: null};
                    for (const direction of ['forward', 'right', 'backward', 'left'] as const) {
                        const path = co.directions[direction];
                        if (path) directions[direction] = await addResource(path, 'connection', undefined, r.id + '/directions/' + direction);
                    }
                }
                // Every connector is settled here (contract `3.2 I-DOCK): what the workshops preview and check is what the game builds. A door the author
                // left to chance is settled with it, since one connector cannot be both: the same map always has the same doors.
                const zoneEntry = plan.rooms[from].zone !== r.zone,
                    chance = co?.noDoorProbability,
                    door =
                        chance === undefined ? (co?.door ?? edge.kind) : fnv1a32(project.id + '\n' + r.id + '\ndoor') / 4294967296 < chance ? 'none' : 'weak';
                const family = co?.heightFamily ? (heightFamilies.indexOf(co.heightFamily) as 0 | 1 | 2) : undefined;
                // A built-in doorway (generationBuiltInDoorway) that is not a zone entry is built by the native job with its own door-less gate: it has no
                // connector to settle, and a plan connector there is refused (gen-custom-plug-door). Only a door the author names, or a connector pinned,
                // reaches that refusal. Every other doorway, a Forge start room's included, settles its connector.
                const fromExit = exitIndex(from, edge.fromDoorwayId),
                    toExit = exitIndex(r.index, edge.doorwayId);
                const shaftExit =
                    !zoneEntry &&
                    (generationBuiltInDoorway(plan.resources[plan.rooms[from].resource], fromExit) ||
                        generationBuiltInDoorway(plan.resources[r.resource], toExit)) &&
                    !edge.plugPrefab &&
                    (door === 'none' || door === 'native');
                const seam = shaftExit
                    ? null
                    : connectionSeam(project, authored, profileOf, {
                          gated: door === 'native' ? (zoneEntry ? true : null) : door !== 'none',
                          ...(family === undefined ? {} : {family})
                      });
                clear(seam);
                const plugPrefab = seam?.plug ?? edge.plugPrefab;
                const resource = plugPrefab ? await addResource(plugPrefab, 'connection') : null;
                r.parentConnection = plan.connections.length;
                r.sourceExit = toExit;
                // An explicit author family may differ from the pinned piece's own; the checks name that mismatch.
                const heightFamily =
                    co?.heightFamily ?? (plugPrefab ? plugHeightFamily(plugPrefab) : seam?.family == null ? undefined : heightFamilies[seam.family]) ?? 'same';
                plan.connections.push({
                    index: plan.connections.length,
                    id: r.id + '/entry',
                    fromRoom: from,
                    fromExit,
                    toRoom: r.index,
                    toExit: r.sourceExit,
                    door,
                    resource,
                    directions,
                    selection: door === 'native' || resource === null ? 'native' : 'explicit',
                    heightFamily,
                    edge: zoneEntry ? 'zone-entry' : 'internal',
                    cap: 'native',
                    noDoorProbability: null
                });
            }
            zone.connections.count = plan.connections.length - zone.connections.start;
            const source = options.zones?.[zone.id]?.source;
            if (source) {
                const room = roomIndex(source.roomId, zone.id + '/source'),
                    resource = plan.resources[plan.rooms[room].resource];
                const area = resource.descriptor.areas.findIndex(row => row.id === source.areaId);
                if (area < 0) refuse('gen-source-area', source.roomId);
                zone.source = {room, area, exit: exitIndex(room, source.exitId)};
            }
        }
        const linkGrid = withResolvedPlacements(project, profileOf);
        const links: NonNullable<MapGenerationPlan['links']> = [];
        for (const link of projectRoomLinks(project, linkGrid, profileOf)) {
            const seam = roomLinkSeam(linkGrid, link, profileOf);
            clear(seam);
            const plugPrefab = seam?.plug ?? link.plugPrefab,
                fromRoom = roomIndex(link.a.roomId),
                toRoom = roomIndex(link.b.roomId);
            links.push({
                index: links.length,
                id: link.id,
                fromRoom,
                fromExit: exitIndex(fromRoom, link.a.doorwayId),
                toRoom,
                toExit: exitIndex(toRoom, link.b.doorwayId),
                door: link.kind,
                resource: plugPrefab ? await addResource(plugPrefab, 'connection') : null
            });
        }
        if (links.length) plan.links = links;
        for (const room of plan.rooms) {
            const parts = removedParts.get(room.id);
            if (parts) room.removedParts = [...parts].sort();
        }
        const connectedExits = new Set([...plan.connections, ...links].flatMap(row => [row.fromRoom + ':' + row.fromExit, row.toRoom + ':' + row.toExit]));
        for (const room of plan.rooms) {
            const authored = options.rooms?.[room.id]?.unpaired ?? {};
            for (const [id, value] of Object.entries(authored))
                plan.unpairedExits.push({
                    index: plan.unpairedExits.length,
                    id: room.id + '/' + id + '/finish',
                    room: room.index,
                    exit: exitIndex(room.index, id),
                    treatment: value.treatment,
                    resource:
                        value.treatment === 'open'
                            ? null
                            : await addResource(value.prefab ?? refuse('gen-resource-missing', room.id + '/' + id), value.treatment)
                });
            // A doorway the room's author sealed, or whose open slot takes a vanilla cap: `open` leaves it open, a prefab path caps it with that plug cap. Any other gets ForgeMap's flat panels.
            for (const [id, seal] of forgeRoomSeals.get(room.resource) ?? []) {
                const exit = exitIndex(room.index, id);
                if (id in authored || connectedExits.has(room.index + ':' + exit)) continue;
                plan.unpairedExits.push({
                    index: plan.unpairedExits.length,
                    id: room.id + '/' + id + '/finish',
                    room: room.index,
                    exit,
                    treatment: seal === 'open' ? 'open' : 'cap',
                    resource: seal === 'open' ? null : await addResource(seal, 'cap')
                });
            }
        }
        for (const dimension of plan.dimensions) {
            const used = new Set(plan.rooms.filter(room => plan.zones[room.zone].dimension === dimension.index).map(room => room.resource));
            dimension.extraResources = [
                ...new Set([
                    ...dimension.extraResources,
                    ...plan.resources.filter(row => used.has(row.index) && row.prefabPath.includes('/Complex/')).map(row => row.index),
                    ...[...used].flatMap(index => forgeRoomDonors.get(index) ?? [])
                ])
            ];
        }
        settleGenerationPlan(plan, dimension => Number(nativeObject(snapshots[dimension.resourceSet.block].data.LevelGenConfig)?.CellDimension));
        for (const [kind, table, stage] of [
            ['load-resource', 'resources', 'resources'],
            ['create-dimension', 'dimensions', 'dimensions'],
            ['place-room', 'rooms', 'rooms'],
            ['order-areas', 'areaRules', 'areas'],
            ['connect', 'connections', 'connections'],
            ['finish-exit', 'unpairedExits', 'connections'],
            ['expand', 'zones', 'expansion'],
            ['verify-cells', 'rooms', 'ownership']
        ] as const) {
            for (const row of plan[table]) {
                const roomId =
                    table === 'rooms'
                        ? row.id
                        : table === 'areaRules'
                          ? plan.rooms[(row as MapGenerationPlan['areaRules'][number]).room].id
                          : table === 'connections'
                            ? plan.rooms[(row as MapGenerationPlan['connections'][number]).toRoom].id
                            : table === 'unpairedExits'
                              ? plan.rooms[(row as MapGenerationPlan['unpairedExits'][number]).room].id
                              : null;
                const room = plan.rooms.find(room => room.id === roomId),
                    zone = room ? plan.zones[room.zone] : table === 'zones' ? plan.zones[row.index] : null;
                const author = plan.authorMap.length;
                const exit =
                    table === 'connections'
                        ? plan.resources[room!.resource].descriptor.exits[(row as MapGenerationPlan['connections'][number]).toExit]
                        : table === 'unpairedExits'
                          ? plan.resources[room!.resource].descriptor.exits[(row as MapGenerationPlan['unpairedExits'][number]).exit]
                          : undefined;
                plan.authorMap.push({
                    index: author,
                    id: `${kind}/${row.id}`,
                    work: plan.source,
                    dimensionId: zone ? plan.dimensions[zone.dimension].id : null,
                    zoneId: zone?.id ?? null,
                    roomId,
                    connectionId: table === 'connections' ? row.id : null,
                    exitId: exit?.id ?? null,
                    areaId: null,
                    field: kind
                });
                const index = plan.operations.length;
                plan.operations.push({
                    index,
                    id: `${kind}/${row.id}`,
                    kind,
                    table,
                    input: row.index,
                    stage,
                    ordinal: index,
                    prerequisites: range(0, index),
                    author
                });
            }
        }
        // Every declared Area and exit has a stable owner, including ones without a custom rule.
        for (const room of plan.rooms) {
            const zone = plan.zones[room.zone],
                dimension = plan.dimensions[zone.dimension],
                descriptor = plan.resources[room.resource].descriptor;
            for (const [field, rows] of [
                ['area', descriptor.areas],
                ['exit', descriptor.exits]
            ] as const)
                for (const row of rows)
                    plan.authorMap.push({
                        index: plan.authorMap.length,
                        id: room.id + '/' + field + '/' + row.id,
                        work: plan.source,
                        dimensionId: dimension.id,
                        zoneId: zone.id,
                        roomId: room.id,
                        connectionId: null,
                        exitId: field === 'exit' ? row.id : null,
                        areaId: field === 'area' ? row.id : null,
                        field
                    });
        }
        level.dimensions.count = plan.dimensions.length;
        level.zones.count = plan.zones.length;
        level.rooms.count = plan.rooms.length;
        level.connections.count = plan.connections.length;
        level.operations.count = plan.operations.length;
        // Freeze the resolved root and execution mode into the native data too. The author-owned layout and
        // environment fields stay intact; the structural defaults used to create a dimension are not its root.
        for (const dimension of plan.dimensions) {
            if (!dimension.dimensionBlock) continue;
            const snapshot = snapshots[dimension.dimensionBlock.block],
                settings = nativeObject(snapshot.data.DimensionData);
            if (!settings) refuse('gen-reference-missing', dimension.id + '/DimensionData');
            const resource = generationRoomChoice(plan, plan.rooms[dimension.rootRoom]).resource;
            // Recipe keys are not native asset paths; their native bootstrap prefab remains explicitly declared.
            const prefab = resource.origin === 'vanilla' ? resource.prefabPath : nativeString(settings!.DimensionGeomorph);
            const isStatic = dimension.mode !== 'native';
            if (!prefab) refuse('gen-resource-missing', dimension.id + '/DimensionGeomorph');
            const own = nativeObject(game.blocks.Dimension?.find(row => row.persistentID === snapshot.id)?.DimensionData);
            if (!own && (settings!.DimensionGeomorph !== prefab || settings!.IsStaticDimension !== isStatic))
                refuse('gen-dimension-mismatch', dimension.id + '/DimensionData');
            settings!.DimensionGeomorph = prefab;
            settings!.IsStaticDimension = isStatic;
            if (own) {
                own.DimensionGeomorph = prefab;
                own.IsStaticDimension = isStatic;
            }
        }
        const text = json({blocks: snapshots});
        input.byteLength = new TextEncoder().encode(text).length;
        input.sha256 = await generationSha256(new TextEncoder().encode(text));
        return {plan: readMapGenerationPlan(writeMapGenerationPlan(plan)), files: {[inputPath]: text}};
    } catch (error) {
        throw generationPlanRefusal(error, plan);
    }
}
function nativeFieldSeed(zone: NativeBlock, field: string): GenerationSeed {
    const value = nativeNumber(zone[field]);
    return value === undefined ? nativeSeed() : {mode: 'fixed', type: 'int32', value};
}
function resourceCategory(pool: string): GenerationResource['category'] {
    return pool.startsWith('ElevatorShafts')
        ? 'elevator'
        : pool.startsWith('GeomorphTiles')
          ? 'room'
          : pool.startsWith('CustomGeomorphs')
            ? 'custom-geomorph'
            : /Cap/.test(pool)
              ? 'cap'
              : /Divider/.test(pool)
                ? 'divider'
                : 'connection';
}

/** Names may prove a unique default. Different names require the author's complete bijection. */
function roomSequenceAddresses(
    source: GenerationResource,
    target: GenerationResource,
    option: MapGenerationRoomSequenceAddress | undefined,
    path: string
): GenerationRoomAddressMap {
    const map = <T extends {id: string}>(kind: 'areas' | 'exits', sources: readonly T[], targets: readonly T[], sameName: (a: T, b: T) => boolean) => {
        const rules = option?.[kind] ?? [],
            from = new Set<string>(),
            to = new Set<string>();
        for (const rule of rules) {
            if (from.has(rule.source) || to.has(rule.target) || !sources.some(row => row.id === rule.source) || !targets.some(row => row.id === rule.target))
                refuse('gen-sequence-address-unsupported', path + '/' + kind);
            from.add(rule.source);
            to.add(rule.target);
        }
        const chosen = new Set<string>();
        const result = sources.map(row => {
            const explicit = rules.find(rule => rule.source === row.id);
            const matches = explicit ? targets.filter(target => target.id === explicit.target) : targets.filter(target => sameName(row, target));
            if (matches.length !== 1 || chosen.has(matches[0].id)) refuse('gen-sequence-address-unsupported', path + '/' + kind + '/' + row.id);
            chosen.add(matches[0].id);
            return {source: row, target: matches[0]};
        });
        if (result.length !== targets.length) refuse('gen-sequence-address-unsupported', path + '/' + kind);
        return result;
    };
    const areas = map('areas', source.descriptor.areas, target.descriptor.areas, (a, b) => a.id === b.id || a.id.split('/').at(-1) === b.id.split('/').at(-1));
    const exits = map(
        'exits',
        source.descriptor.exits,
        target.descriptor.exits,
        (a, b) => a.id === b.id || a.hierarchyPath.split('/').slice(1).join('/') === b.hierarchyPath.split('/').slice(1).join('/')
    ).map(row => ({source: row.source.id, target: row.target.id}));
    return {source: {id: source.descriptor.id, revision: source.descriptor.revision}, areas, exits};
}

function exitHierarchyPath(
    template: NativeRoomTemplate | undefined,
    descriptor: Record<string, unknown> | undefined,
    exit: Record<string, unknown>,
    path: string
): string {
    const source = template?.portalSources?.[String(exit.id)]?.path;
    if (typeof source === 'string') return source;
    const hierarchy = isRecord(descriptor?.hierarchy) ? descriptor.hierarchy : null,
        nodes = Array.isArray(hierarchy?.nodes) ? hierarchy.nodes.filter(isRecord) : [];
    const names: string[] = [],
        seen = new Set<string>();
    let node = nodes.find(row => row.id === exit.node);
    while (node) {
        if (typeof node.id !== 'string' || seen.has(node.id) || typeof node.name !== 'string')
            return refuse('gen-footprint-ambiguous', path + '/' + String(exit.id));
        seen.add(node.id);
        names.unshift(node.name);
        node = node.parent === null ? undefined : nodes.find(row => row.id === node!.parent);
    }
    if (!names.length) refuse('gen-reference-missing', path + '/' + String(exit.id));
    return names.join('/');
}
/** Keep the reader's exact partial table for locating its refusal. */
export function generationPlanRefusal(error: unknown, plan: MapGenerationPlan): unknown {
    return error instanceof GenerationRefusal ? Object.assign(error, {plan}) : error;
}
/** The locked room definition decides the source; a Forge recipe is not a vanilla prefab. */
export function generationRoomSource(project: MapProject, room: MapRoom, template?: NativeRoomTemplate) {
    const record = project.roomLibrary?.rooms.find(
        record => record.reference.id === room.reference?.id && record.reference.revision === room.reference?.revision
    );
    if (!record && room.sourcePrefab && template?.sourcePrefab === room.sourcePrefab) return {origin: 'vanilla' as const, prefabPath: room.sourcePrefab!};
    if (!record || roomRecordPrefab(record) !== room.sourcePrefab) refuse('gen-resource-missing', room.id + '/resource');
    return record!.document.build
        ? {origin: 'forge-room' as const, reference: record!.reference, resource: record!.resource, prefabPath: roomRecordPrefab(record!)!}
        : {origin: 'vanilla' as const, prefabPath: record!.document.native?.sourcePrefab ?? refuse('gen-resource-missing', room.id + '/resource')};
}
