import type {MapProject} from '../../forge/map/map-types.ts';
import {type BehaviorUsage} from '../../forge/map/map-forge-plans.ts';
import {mountDefinition, mountedDocument} from '../../forge/map/map-mounts.ts';
import {behaviorDisplayName} from '../../forge/behavior-name.ts';
import {missingLevelResources, levelResourceProblemText} from '../logic/level-resource-problems.ts';
import {PackageMapValidationError, type MapPackageValidationIssue} from './map-package-errors.ts';

/** Validate the actual mounted documents before wave closure can reject them without their
 * authoring location. Tables come from the completed native enumeration, never a picker cache. */
export function assertMountedLevelResources(
    levels: readonly {id: string; project: MapProject}[],
    usage: BehaviorUsage,
    waveOrigins: ReadonlyMap<string, readonly {address: string}[]>,
    language: string
): void {
    const issues: MapPackageValidationIssue[] = [];
    for (const level of levels)
        for (const mount of level.project.mounts ?? []) {
            const mounted = mountedDocument(mountDefinition(level.project, mount.behavior)!.document, mount);
            const document = usage.document({document: mounted}),
                waves = waveOrigins.get(level.id);
            const problems = missingLevelResources(document, {
                id: level.id,
                project: level.project,
                ...(waves ? {waves: waves.map(row => ({id: row.address})), waveRead: {status: 'ready' as const}} : {})
            });
            if (!problems.length) continue;
            const host = level.project.levelObjects.find(row => row.id === mount.host);
            issues.push({
                id: level.id,
                messages: problems.map(problem => levelResourceProblemText(document, problem, language)),
                where: [level.project.name, host?.name, behaviorDisplayName(document, language)].filter(Boolean).join(' · '),
                location: {levelId: level.id, hostId: mount.host, behaviorId: mount.behavior}
            });
        }
    if (issues.length) throw new PackageMapValidationError(issues);
}
