import {t} from '../../shared/i18n/i18n.ts';
import {nativeNumber, nativeObjects} from './map-native-values.ts';
import type {NativeDataBlock, NativeGameDocument} from './map-native-types.ts';
import type {NativeBindings} from './map-native-codec.ts';
import type {NativeBlock} from './map-types.ts';
import {isRecord, jsonEqual, deepCopyForgeJson} from '../json.ts';

type Path = (string | number)[];
type Owned = {type: string; id: number; paths: Path[]; zoneOrder?: boolean};
type OwnershipGame = NativeGameDocument & {bindings?: NativeBindings; editingModuleLayouts?: number[]};

const at = (value: unknown, path: Path): unknown => {
    let current = value;
    for (const key of path) {
        if (Array.isArray(current) && typeof key === 'number') current = current[key];
        else if (isRecord(current)) current = current[String(key)];
        else return undefined;
    }
    return current;
};
const block = (game: NativeGameDocument, type: string, id: number): NativeBlock | NativeDataBlock | undefined =>
    type === 'Rundown' ? game.level : game.blocks[type]?.find(candidate => candidate.persistentID === id);
const paths = (...keys: string[]): Path[] => keys.map(key => key.split('.'));
export const nativeGeneratedEnemyGroupFields = Object.freeze([
    'Type',
    'Difficulty',
    'SpawnPlacementType',
    'MaxScore',
    'ScoreInAreaPaddingMulti',
    'RelativeWeight',
    'Roles'
] as const);
export const canvasProgressionPuzzleFields = ['PuzzleType', 'PlacementCount', 'ZonePlacementData'] as const;

// Ownership describes canvas inputs, not every default written by the compiler.
// In particular, terminal, audio, scan and supply settings remain authored data.
export function nativeOwnedFields(game: OwnershipGame): Owned[] {
    if (game.editingModuleLayouts)
        return [
            {
                type: 'Rundown',
                id: 0,
                paths: paths(
                    'Descriptive.PublicName',
                    'LevelLayoutData',
                    'SecondaryLayout',
                    'ThirdLayout',
                    'DimensionDatas',
                    ...(game.editingModuleLayouts.length ? ['Expedition.FogSettings', 'MainLayerData.ObjectiveData.WinCondition'] : [])
                )
            },
            ...game.editingModuleLayouts.map(id => ({
                type: 'LevelLayout',
                id,
                zoneOrder: true,
                paths: nativeObjects(block(game, 'LevelLayout', id)?.Zones).flatMap((_zone, index) =>
                    paths(
                        'authorId',
                        'LocalIndex',
                        'BuildFromLocalIndex',
                        'CustomGeomorph',
                        'SubComplex',
                        'CoverageMinMax',
                        'IgnoreRandomGeomorphRotation',
                        'StartPosition',
                        'StartExpansion',
                        'ZoneExpansion',
                        ...canvasProgressionPuzzleFields.map(field => 'ProgressionPuzzleToEnter.' + field),
                        'LightSettings'
                    ).map(path => ['Zones', index, ...path])
                )
            }))
        ];
    if (!game.rules) return [];
    // Layouts the generation plan builds from, one per layout block in zone order.
    const plan = game.rules.generation?.plan,
        expedition = game.level.Expedition,
        layoutIds = [...new Set((plan?.zones ?? []).map(zone => plan!.nativeInputs[zone.layout.input].blocks[zone.layout.block].id))];
    if (!isRecord(expedition)) throw Error(t('authoringMessages.englisherrors.nativeResourceData'));
    const complexResourceId = nativeNumber(expedition.ComplexResourceData),
        enemyPopulationId = nativeNumber(expedition.EnemyPopulation);
    if (!complexResourceId || !enemyPopulationId) throw Error(t('authoringMessages.englisherrors.nativeResourceData'));
    const bindings = game.bindings;
    return [
        {
            type: 'Rundown',
            id: 0,
            paths: paths(
                'Descriptive.PublicName',
                'LevelLayoutData',
                'Expedition.ComplexResourceData',
                'Expedition.EnemyPopulation',
                'Expedition.FogSettings',
                'MainLayerData.ObjectiveData.WinCondition',
                'SecondaryLayerEnabled',
                'ThirdLayerEnabled',
                'SecondaryLayout',
                'ThirdLayout',
                'DimensionDatas'
            )
        },
        ...layoutIds.map(layoutId => ({
            type: 'LevelLayout',
            id: layoutId,
            zoneOrder: true,
            paths: nativeObjects(block(game, 'LevelLayout', layoutId)?.Zones).flatMap((_zone, index) =>
                paths(
                    'LocalIndex',
                    'BuildFromLocalIndex',
                    'CustomGeomorph',
                    'SubComplex',
                    'CoverageMinMax',
                    'IgnoreRandomGeomorphRotation',
                    'StartPosition',
                    'StartExpansion',
                    'ZoneExpansion',
                    ...canvasProgressionPuzzleFields.map(field => 'ProgressionPuzzleToEnter.' + field),
                    'LightSettings'
                ).map(path => ['Zones', index, ...path])
            )
        })),
        {type: 'ComplexResourceSet', id: complexResourceId, paths: paths('ElevatorShafts_1x1', 'CustomGeomorphs_Exit_1x1', 'CustomGeomorphs_Objective_1x1')},
        {type: 'EnemyPopulation', id: enemyPopulationId, paths: paths('RoleDatas')},
        ...(game.blocks.EnemyPopulation ?? [])
            .filter(
                population =>
                    population.persistentID !== enemyPopulationId &&
                    Object.values(bindings?.blocks ?? {}).some(
                        binding =>
                            binding.type === 'Enemy' &&
                            binding.profileReferences?.some(ref => ref.type === 'EnemyPopulation' && ref.id === population.persistentID)
                    )
            )
            .map(population => ({type: 'EnemyPopulation', id: population.persistentID, paths: paths('RoleDatas')})),
        ...[
            ...new Set(
                [
                    expedition.FogSettings,
                    ...Object.entries(bindings?.blocks || {})
                        .filter(([id, row]) => id.startsWith('generated:') && row.type === 'FogSettings')
                        .map(([, row]) => row.id)
                ].filter((id): id is number => typeof id === 'number' && !!block(game, 'FogSettings', id))
            )
        ].map(id => ({
            type: 'FogSettings',
            id,
            paths: paths('Enabled', 'FogColor', 'FogDensity', 'DensityHeightMaxBoost', 'DensityHeightAltitude', 'DensityHeightRange', 'Infection')
        })),
        ...(game.blocks.EnemyGroup || [])
            .filter(group =>
                Object.entries(bindings?.blocks || {}).some(
                    ([id, row]) => id.startsWith('generated:EnemyGroup:') && row.type === 'EnemyGroup' && row.id === group.persistentID
                )
            )
            .map(group => ({type: 'EnemyGroup', id: group.persistentID, paths: paths(...nativeGeneratedEnemyGroupFields)})),
        // 区域灯只登记编译器生成的块：`Expedition.LightSettings` 指向的原版块不在本文档里，登记它会让每次原生
        // 编辑都因为找不到块而被拒。生成的块由画布按区域的方案写，所以它的设置路径也不能手改。
        ...[
            ...new Set(
                Object.entries(bindings?.blocks || {})
                    .filter(([, row]) => row.type === 'LightSettings')
                    .map(([, row]) => row.id)
            )
        ].map(id => ({type: 'LightSettings', id, paths: paths('LightCategorySettings')}))
    ];
}

const overlaps = (a: Path, b: Path) => a.slice(0, Math.min(a.length, b.length)).every((key, index) => key === b[index]);

/** Parent operations are protected too: replacing an array can replace its owned children. */
export function isNativeFieldManaged(game: OwnershipGame, type: string, id: number, path: Path): boolean {
    if (game.bindings && type === 'LevelLayout' && path.length === 3 && path[0] === 'Zones' && path[2] === 'LocalIndex') return true;
    if (game.bindings && type === 'Rundown' && path.length === 1 && ['LevelLayoutData', 'SecondaryLayout', 'ThirdLayout'].includes(String(path[0])))
        return true;
    const value = type === 'Rundown' ? game.level : block(game, type, id);
    for (let index = 0; index < path.length; index++) {
        const parent = at(value, path.slice(0, index));
        if (isRecord(parent) && typeof parent.authorId === 'string' && parent.authorId.startsWith('canvas:')) return true;
    }
    const owner = nativeOwnedFields(game).find(candidate => candidate.type === type && candidate.id === id);
    return (
        !!owner &&
        (path[0] === 'persistentID' ||
            path[0] === 'internalEnabled' ||
            owner.paths.some(owned => overlaps(owned, path)) ||
            (!!owner.zoneOrder && overlaps(['Zones'], path) && path.length <= 1))
    );
}

/** Validate before entering project change(), so rejected native edits never enter project history. */
export function editAuthoredNativeGame<T extends OwnershipGame>(game: T, edit: (draft: T) => void): T {
    const draft = deepCopyForgeJson(game);
    edit(draft);
    if (!game.rules && !game.editingModuleLayouts) return draft;
    const reject = (): never => {
        throw Error(t('authoringMessages.mapNativeOwnership.this_field_is_managed_by_ab8674'));
    };
    if (!jsonEqual(game.rules, draft.rules)) reject();
    if (!jsonEqual(game.editingModuleLayouts, draft.editingModuleLayouts)) reject();
    for (const before of game.blocks.WardenObjective || []) {
        const managed = nativeObjects(before.EventsOnElevatorLand).filter(event => typeof event.authorId === 'string' && event.authorId.startsWith('canvas:'));
        const after = nativeObjects(block(draft, 'WardenObjective', before.persistentID)?.EventsOnElevatorLand).filter(
            event => typeof event.authorId === 'string' && event.authorId.startsWith('canvas:')
        );
        if (!jsonEqual(managed, after)) reject();
    }
    for (const owner of nativeOwnedFields(game)) {
        const before = block(game, owner.type, owner.id),
            after = block(draft, owner.type, owner.id);
        if (!before || !after) throw Error(t('authoringMessages.mapNativeOwnership.this_field_is_managed_by_ab8674'));
        // A duplicate ID can change which version export/reference lookup resolves.
        if (owner.type !== 'Rundown' && draft.blocks[owner.type]?.filter(candidate => candidate.persistentID === owner.id).length !== 1) reject();
        if (!jsonEqual(before.internalEnabled, after.internalEnabled)) reject();
        if (
            owner.zoneOrder &&
            !jsonEqual(
                nativeObjects(before.Zones).map(zone => zone.LocalIndex),
                nativeObjects(after.Zones).map(zone => zone.LocalIndex)
            )
        )
            reject();
        if (owner.paths.some(path => !jsonEqual(at(before, path), at(after, path)))) reject();
    }
    return draft;
}
