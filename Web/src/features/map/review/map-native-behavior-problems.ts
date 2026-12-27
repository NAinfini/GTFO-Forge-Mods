import type {MapRundown} from '../../../forge/map/map-document.ts';
import {rundownLevelSlots} from '../../../forge/map/map-rundown.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {collectMapBehaviors, collectMapZoneEventBehaviors, mapBehaviorExportInputs, mountInputDocuments} from '../../../forge/map/map-behaviors.ts';
import {type BehaviorUsage, createBehaviorUsage} from '../../../forge/map/map-forge-plans.ts';
import {
    collectReachableEnemyBehaviors,
    MapEnemyBehaviorError,
    MapEnemyBehaviorErrors,
    MapLevelBehaviorError,
    type EnemyBehaviorLevel
} from '../../../forge/map/map-enemy-behavior-usage.ts';
import type {MapBehaviorLevel} from '../../../forge/map/map-behaviors.ts';
import {authoredEnemyReference} from '../../../forge/map/map-enemy-mounts.ts';
import {assertWaveResourceLiterals} from '../../../forge/map/map-wave-resources.ts';
import {defaultPackageName} from '../../../forge/map/map-package-name.ts';
import type {NativeGameData} from '../../../forge/map/map-native-types.ts';
import {encodeSelection, type MapSelection} from '../state/map-selection.ts';
import {mapCheckFailure} from './map-check-failure.ts';
import type {NativeWaveCheckContext} from './map-native-wave-check.ts';
import type {PresentedMapProblem} from './map-problem-presentation.ts';
import {errorMessage} from '../../../forge/json.ts';
import {assertMapObjectAddressLevelScope} from '../../../forge/map/map-object-address.ts';

type BehaviorOwner = EnemyBehaviorLevel & MapBehaviorLevel;

/** The behavior closure of the compiled levels, one verdict per level.
 *
 * The closure is built once for the whole Rundown, like the export, because documents and plans are shared
 * between levels. What each step raises is still kept with the level whose documents raised it: a mount is
 * collected level by level, enemy refusals carry their level, and a failure while resolving the shared
 * documents is traced by resolving each level alone. A level therefore reports only its own problems, and one
 * failing level never decides the conclusion of another. A failure no level owns becomes one Rundown row. */
export async function nativeBehaviorProblems(
    rundown: MapRundown,
    compiled: readonly Omit<EnemyBehaviorLevel, 'slot'>[],
    data: NativeGameData,
    language: string,
    context: NativeWaveCheckContext,
    expeditionId: string | undefined,
    authorRows: (level: EnemyBehaviorLevel) => readonly PresentedMapProblem[]
): Promise<PresentedMapProblem[]> {
    const failures = new Map<string, unknown[]>(),
        rundownRows: PresentedMapProblem[] = [];
    const fail = (levelId: string, error: unknown) => {
        context.signal?.throwIfAborted();
        failures.set(levelId, [...(failures.get(levelId) ?? []), error]);
    };
    const failRundown = (error: unknown) => {
        context.signal?.throwIfAborted();
        rundownRows.push({
            id: 'rundown:behavior:data-unavailable',
            severity: 'blocker',
            where: rundown.name,
            message: t('mapNativeChecks.failed.behavior', {}, language),
            readState: 'failed',
            diagnostics: [{source: 'behavior', detail: errorMessage(error)}]
        } as PresentedMapProblem);
    };
    {
        const slots = rundownLevelSlots(rundown),
            packageIdentity = context.packageIdentity ?? 'ForgeLocal-' + defaultPackageName(rundown);
        const owners: BehaviorOwner[] = compiled.map(level => ({...level, slot: slots.get(level.id)!, bindings: level.game.bindings, packageIdentity}));
        const resolve = async (levels: readonly BehaviorOwner[]): Promise<BehaviorUsage> => {
            const projects = levels.map(level => level.project);
            const usage = await createBehaviorUsage(mapBehaviorExportInputs(projects));
            await usage.lock(mountInputDocuments(projects));
            return usage;
        };
        let healthy: BehaviorOwner[] = owners,
            usage: BehaviorUsage | undefined;
        try {
            usage = await resolve(owners);
        } catch (error) {
            context.signal?.throwIfAborted();
            for (const level of owners)
                try {
                    await resolve([level]);
                } catch (own) {
                    fail(level.id, own);
                }
            healthy = owners.filter(level => !failures.has(level.id));
            if (!failures.size) failRundown(error);
            else if (healthy.length)
                try {
                    usage = await resolve(healthy);
                } catch (rest) {
                    failRundown(rest);
                }
        }
        if (usage) {
            const open = usage,
                addressUses: ReturnType<typeof collectMapBehaviors> = [];
            for (const level of healthy)
                try {
                    addressUses.push(...collectMapBehaviors(open, [level], owners));
                    await collectMapZoneEventBehaviors(open, [level], new Map([[level.id, level.waves]]));
                } catch (error) {
                    fail(level.id, error);
                }
            // The export's cross-level address gate: one local address that two levels use without a level scope is ambiguous.
            try {
                assertMapObjectAddressLevelScope(addressUses);
            } catch (error) {
                context.signal?.throwIfAborted();
                rundownRows.push({
                    id: 'rundown:behavior:address-ambiguous',
                    severity: 'blocker',
                    where: rundown.name,
                    message: errorMessage(error)
                } as PresentedMapProblem);
            }
            const live = healthy.filter(level => !failures.has(level.id));
            if (live.length)
                try {
                    await collectReachableEnemyBehaviors(open, live, data, createBehaviorUsage, assertWaveResourceLiterals, language);
                } catch (error) {
                    context.signal?.throwIfAborted();
                    const owned =
                        error instanceof MapEnemyBehaviorErrors
                            ? error.errors
                            : error instanceof MapEnemyBehaviorError || error instanceof MapLevelBehaviorError
                              ? [error]
                              : [];
                    for (const row of owned) fail(row.levelId, row);
                    if (!owned.length) failRundown(error);
                }
        }
    }
    const problems: PresentedMapProblem[] = [...rundownRows];
    for (const level of compiled) {
        const own = (row: PresentedMapProblem) =>
            expeditionId === undefined || expeditionId === level.id ? row : {...row, field: undefined, fixAction: undefined};
        for (const error of failures.get(level.id) ?? []) {
            if (error instanceof MapEnemyBehaviorError) {
                const room = level.project.rooms.find(room => room.enemySpawns.some(enemy => authoredEnemyReference(enemy.typeId)?.id === error.enemyId));
                const fixed = room?.enemySpawns.find(enemy => authoredEnemyReference(enemy.typeId)?.id === error.enemyId);
                const budget = level.project.zones.flatMap(zone => zone.enemies).find(enemy => authoredEnemyReference(enemy.typeId)?.id === error.enemyId);
                const selection: MapSelection | undefined =
                    fixed && room ? {type: 'enemy', id: fixed.id, roomId: room.id} : budget ? {type: 'enemy-budget', id: budget.id} : undefined;
                problems.push({
                    id: `${level.id}:enemy-behavior:${error.enemyId}`,
                    severity: 'blocker',
                    message: error.message,
                    where: error.enemyName,
                    ...(selection && (expeditionId === undefined || level.id === expeditionId)
                        ? {field: {object: encodeSelection(selection), page: 'settings', field: ''}}
                        : {})
                });
            } else problems.push(...mapCheckFailure(level, authorRows(level as EnemyBehaviorLevel), language, error, 'behavior').map(own));
        }
    }
    return problems;
}
