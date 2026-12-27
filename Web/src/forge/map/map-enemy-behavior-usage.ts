import {nativeDependencies} from './map-native-references.ts';
import {selectWaveExportResources, waveReferenceClosure, waveReferenceIssueText, waveResourceReferenceRoots} from './map-wave-export.ts';
import {addBehaviorUsage, collectBehaviorUsage, mapResourceValues, type BehaviorUsage, type ForgeBehaviorSource} from './map-forge-plans.ts';
import {scoutWaveAddresses} from './map-scout-waves.ts';
import {inspectBehavior, type BehaviorLibrary} from '../behavior-library.ts';
import type {MapProject} from './map-types.ts';
import type {NativeEditingDocument, NativeGameData} from './map-native-types.ts';
import type {MapWaveResource, WaveResourceRow} from './map-wave-resources.ts';
import {ForgeGraphValidationError} from '../graph.ts';
import {runtimePlanRefusalText} from '../runtime-compiler.ts';
import {getLanguage, t} from '../../shared/i18n/i18n.ts';
import {errorMessage, isRecord} from '../json.ts';

export interface EnemyBehaviorLevel {
    id: string;
    slot: {reference: string};
    project: MapProject;
    game: NativeEditingDocument;
    waves: readonly MapWaveResource[];
}
export class MapEnemyBehaviorError extends Error {
    constructor(
        readonly levelId: string,
        readonly enemyId: string,
        readonly enemyName: string,
        cause: unknown,
        language = getLanguage()
    ) {
        const detail = errorMessage(cause);
        const text = cause instanceof ForgeGraphValidationError ? runtimePlanRefusalText(detail, enemyName, language) : detail;
        super(enemyName + ': ' + text, {cause});
        this.name = 'MapEnemyBehaviorError';
    }
}

/** A refusal that belongs to one level and to no enemy; the check reports it on that level alone. */
export class MapLevelBehaviorError extends Error {
    constructor(
        readonly levelId: string,
        message: string
    ) {
        super(message);
        this.name = 'MapLevelBehaviorError';
    }
}

export class MapEnemyBehaviorErrors extends AggregateError {
    constructor(readonly errors: MapEnemyBehaviorError[]) {
        super(errors, errors.map(error => error.message).join('\n'));
        this.name = 'MapEnemyBehaviorErrors';
    }
}
/** Export-only mount identity; saved work IDs and the final numeric runtime attachments stay intact. */
export const enemyBehaviorMountReference = (levelId: string, blockId: string): string => JSON.stringify([levelId, blockId]);

/** Retained work is not a package root. Follow the same typed native closure and selected wave
 * closure as the writer, including waves named by already mounted, expanded behaviors. A newly
 * reached enemy may name another wave; each level/block pair is collected once, so cycles finish.
 * Neither deletion nor this projection changes the saved Enemy block or its source library. */
export async function collectReachableEnemyBehaviors(
    usage: BehaviorUsage,
    levels: readonly EnemyBehaviorLevel[],
    data: NativeGameData,
    resolve: (library: BehaviorLibrary) => Promise<BehaviorUsage>,
    validateWaves: (sources: Iterable<ForgeBehaviorSource>, resources: readonly WaveResourceRow[]) => void | Promise<void>,
    language = getLanguage()
): Promise<ReadonlySet<string>> {
    const scanned = new Set<ForgeBehaviorSource['document']>();
    const collected = new Set<string>(),
        referenced = new Set<string>(levels.flatMap(level => scoutWaveAddresses(level.project, level.id))),
        errors: MapEnemyBehaviorError[] = [];
    const owners = new Map<string, {level: EnemyBehaviorLevel; blockId: string; name: string}>();
    const native = levels.map(
        level =>
            new Set(
                nativeDependencies(level.game, data)
                    .blocks.filter(row => row.type === 'Enemy')
                    .map(row => row.id)
            )
    );
    for (;;) {
        for (const source of usage.values()) {
            if (scanned.has(source.document)) continue;
            scanned.add(source.document);
            mapResourceValues(structuredClone(source.document), (kind, value) => {
                const address = typeof value === 'string' ? value : isRecord(value) ? value.id : undefined;
                if (kind === 'wave' && typeof address === 'string') referenced.add(address);
                return value;
            });
        }
        let grew = false;
        for (const [index, level] of levels.entries()) {
            const waves = selectWaveExportResources(level.waves, referenced);
            const closure = waveReferenceClosure(waveResourceReferenceRoots(waves, level.game, false, language), level.game, data);
            if (closure.issues.length)
                throw new MapLevelBehaviorError(level.id, [...new Set(closure.issues.map(issue => waveReferenceIssueText(issue, language)))].join('\n'));
            const enemies = new Set([...native[index], ...[...closure.blocks.values()].filter(row => row.type === 'Enemy').map(row => row.block.persistentID)]);
            for (const block of level.project.native?.blocks ?? []) {
                if (block.type !== 'Enemy' || !block.behaviors) continue;
                const key = JSON.stringify([level.id, block.id]),
                    binding = level.game.bindings.blocks[block.id];
                if (collected.has(key) || binding?.type !== 'Enemy' || !enemies.has(binding.id)) continue;
                collected.add(key);
                grew = true;
                const name = typeof block.fields.name === 'string' && block.fields.name.trim() ? block.fields.name : t('common.kind.enemy', {}, language);
                const reference = enemyBehaviorMountReference(level.id, block.id);
                owners.set(reference, {level, blockId: block.id, name});
                try {
                    const own = await resolve(block.behaviors);
                    collectBehaviorUsage(own, block.behaviors, 'enemy', [{kind: 'enemy-type', reference}]);
                    for (const source of own.values()) {
                        const inspection = inspectBehavior(source.document, 'enemy', {complete: true});
                        if (!inspection.compilable) {
                            const issues = inspection.issues.flatMap(issue => (issue.issue ? [issue.issue] : []));
                            if (issues.length) throw new ForgeGraphValidationError(issues);
                            throw Error(runtimePlanRefusalText(inspection.issues.map(issue => issue.detail).join('\n'), name, language));
                        }
                    }
                    // Collected documents are already expanded by their own resolver. Keep their
                    // verified source proof and merge repeated behavior mounts through the normal table.
                    for (const source of own.values()) addBehaviorUsage(usage, source.domain, source, source.attachments);
                } catch (cause) {
                    if (cause instanceof Error && cause.name === 'AbortError') throw cause;
                    errors.push(new MapEnemyBehaviorError(level.id, block.id, name, cause, language));
                }
            }
        }
        if (!grew) {
            const resources = levels.flatMap(level =>
                selectWaveExportResources(level.waves, referenced).map(row => ({
                    address: row.address,
                    level: level.slot.reference,
                    settingsId: row.settingsId,
                    populationId: row.populationId
                }))
            );
            for (const source of usage.values())
                try {
                    await validateWaves([source], resources);
                } catch (cause) {
                    const affected = [...new Set(source.attachments.map(row => owners.get(row.reference)).filter(row => row !== undefined))];
                    if (!affected.length) throw cause;
                    for (const owner of affected) errors.push(new MapEnemyBehaviorError(owner.level.id, owner.blockId, owner.name, cause, language));
                }
            if (errors.length === 1) throw errors[0];
            if (errors.length) throw new MapEnemyBehaviorErrors(errors);
            return referenced;
        }
    }
}
