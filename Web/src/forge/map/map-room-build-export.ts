/** `room-build.forge`（FORGE-FRAMEWORK §3.2 I-ROOM-BUILD）：每间零件清单房间（空白新建的、从原版复制来的）都按配方在原生生成前重建，配方存成按哈希命名的房间文件，
 *  room-build.forge 只写引用；原版房间照原版 prefab 生成。资源集编号沿用已编译的编号回执，配方从不自己编一个资源集 ID。 */
import {blankRoomRecipe, compiledBlankRoomLocator, roomRecordPrefab} from '../room/blank-room-recipe.ts';
import {recipeRootRole} from './map-dimension-root.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {roomIdentity, type RoomLibraryArchive} from '../room/room-library-model.ts';
import type {NativeBindings} from './map-native-codec.ts';
import {nativeNumber, nativeObject} from './map-native-values.ts';
import type {MapProject, MapRoom} from './map-types.ts';
import type {PlacementRoom} from './map-room-locators.ts';
import {requireResource} from '../resource-schema.ts';
import {mapPluginFolder} from './map-plugin-folder.ts';
import {mapRoomMarkerIssues} from './map-room-marker-checks.ts';
import {readRoomBuildDocument, roomBuildSchemaVersion, roomFileExtension, type RoomBuildRecipe} from '../room/room-build-document.ts';
import {sha256Text} from '../lib/hash.ts';

/** 导出时的一关：地图工程与能换算位姿的房间（有定位符的那些）。 */
export interface RoomExportLevel {
    reference: string;
    project: MapProject;
    rooms: ReadonlyMap<string, PlacementRoom>;
}

/** One file per room, named by the SHA-256 of its bytes (I-RESOLVE): the recipe without this package's resource-set numbers and
 *  level hosts, so a room two maps use is one file. `room-build.forge` lists the hashes with those two fields. The recipe count
 *  cap (1024) is the schema's, matching ForgeMap's reader. */
export function roomBuildFiles(recipes: readonly RoomBuildRecipe[]): Record<string, string> {
    const files: Record<string, string> = {},
        rooms = [];
    for (const recipe of readRoomBuildDocument(JSON.stringify({schemaVersion: roomBuildSchemaVersion, recipes})).recipes) {
        const {resourceSetIds, hosts, ...room} = recipe,
            text = JSON.stringify(room) + '\n',
            sha256 = sha256Text(text);
        files[`${mapPluginFolder}/forge/resources/${sha256}${roomFileExtension}`] = text;
        rooms.push({sha256, resourceSetIds, ...(hosts ? {hosts} : {})});
    }
    files[mapPluginFolder + '/forge/room-build.forge'] = JSON.stringify({schemaVersion: roomBuildSchemaVersion, rooms}) + '\n';
    return files;
}

type NumberedRoomLevel = RoomExportLevel & {bindings?: NativeBindings; exportedIds?: ReadonlyMap<string, number>};
function compiledRoomResourceSet(level: NumberedRoomLevel, room: MapRoom): number {
    const bindings = level.bindings,
        exportedIds = level.exportedIds;
    requireResource(bindings && exportedIds, `Room "${room.name}" cannot be exported because its map data is missing`);
    const layout = level.project.native?.layouts.find(row => row.id === level.project.zones.find(zone => zone.id === room.zoneId)?.layoutId);
    requireResource(layout, `Room "${room.name}" is not assigned to a map dimension`);
    const key = layout.dimensionId ?? 'main';
    let receipt = bindings.blocks['generated:ComplexResourceSet:generation:' + key];
    if (!receipt && !layout.dimensionId) receipt = bindings.blocks['generated:ComplexResourceSet:main'];
    let set: number | undefined;
    if (receipt) {
        requireResource(receipt.type === 'ComplexResourceSet', `Room "${room.name}" has invalid map data`);
        set = receipt.id;
    }
    if (set === undefined && layout.dimensionId) {
        const dimension = level.project.native?.dimensions.find(row => row.id === layout.dimensionId),
            dimensionRef = nativeObject(dimension?.fields.DimensionData);
        const owner = level.project.native?.blocks.find(row => row.id === dimensionRef?.id && row.type === 'Dimension'),
            value = nativeObject(owner?.fields.DimensionData)?.DimensionResourceSetID;
        set = nativeNumber(value);
        if (set === undefined) {
            const reference = nativeObject(value),
                binding = reference?.$ref === 'block' && typeof reference.id === 'string' ? bindings.blocks[reference.id] : undefined;
            if (binding) {
                requireResource(binding.type === 'ComplexResourceSet', `Room "${room.name}" has invalid map data`);
                set = binding.id;
            }
        }
    }
    requireResource(set !== undefined, `The selected dimension cannot load room "${room.name}"`);
    return exportedIds.get('ComplexResourceSet:' + set) ?? set;
}

/** 每条配方按资源键去重：同一配方被几个维度用到时合并资源集。 */
export function mapRoomBuildExport(levels: readonly RoomExportLevel[], archive: RoomLibraryArchive | undefined): Record<string, string> {
    const recipes = new Map<string, RoomBuildRecipe>();
    const add = (key: string, set: number, create: () => RoomBuildRecipe) => {
        let recipe = recipes.get(key);
        if (recipe) {
            if (!recipe.resourceSetIds.includes(set)) recipe.resourceSetIds.push(set);
        } else {
            recipe = create();
            recipes.set(key, recipe);
        }
        return recipe;
    };
    for (const level of levels) {
        const markerIssue = mapRoomMarkerIssues(level.project, archive ?? level.project.roomLibrary)[0];
        if (markerIssue) throw Error(markerIssue.message);
        const numbered = level as NumberedRoomLevel;
        for (const room of level.project.rooms) {
            const record = archive?.rooms.find(row => room.reference && roomIdentity(row.reference) === roomIdentity(room.reference));
            if (!record?.document.build) continue;
            const set = compiledRoomResourceSet(numbered, room);
            const path = roomRecordPrefab(record)!,
                role = recipeRootRole(level.project, room);
            const placed = level.rooms.get(room.id)?.locator,
                locator = role ? compiledBlankRoomLocator(room, numbered.bindings) : placed;
            requireResource(locator, 'Blank room has no compiled host locator');
            requireResource(path === room.sourcePrefab && locator.sourcePrefab === path, 'Blank room recipe differs from placed reference');
            if (role)
                requireResource(
                    (role === 'start') === (locator.dimension === 0) && locator.layer === 0 && locator.localIndex === 0,
                    'A custom root room must be the first room of its dimension'
                );
            const recipe = add(path, set, () => blankRoomRecipe(record, set, role));
            // One recipe per room version: the version a level or dimension starts in takes that floor transition's place everywhere,
            // so no level may also build it as an ordinary room or start a second dimension in it.
            if (role !== recipe.design.function || (role && recipe.hosts?.some(host => host.level === level.reference)))
                throw Error(t('mapRules.entryRoomReused', {room: room.name}));
            if (role) (recipe.hosts ??= []).push({level: level.reference, room: structuredClone(locator)});
        }
    }
    if (!recipes.size) return {};
    const rows = [...recipes.values()].sort((a, b) => a.id.localeCompare(b.id) || a.revision.localeCompare(b.revision));
    for (const recipe of rows) {
        recipe.resourceSetIds.sort((a, b) => a - b);
        recipe.hosts?.sort((a, b) => a.level.localeCompare(b.level));
    }
    return roomBuildFiles(rows);
}
