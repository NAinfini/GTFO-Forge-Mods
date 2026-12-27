import {defineDataResource} from '../lib/data-resource.ts';

/** Serialized navigation clearance, not mesh bounds or a measured in-game collision capsule.
 * The evidence records model scaling and runtime navigation overrides as unverified: do not
 * multiply this height by SizeRange, or manufacture it from EnemyCollisionRadius. */
export interface EnemySpawnHeightSource {
    kind: 'native-navigation';
    gameBuild: string;
    prefab: string;
    file: string;
    pathId: string;
    field: 'NavMeshAgent.height';
    height: number;
    scaling: 'unscaled-prefab';
}

export function nativeEnemySpawnHeight(basePrefabs: unknown, gameRevision: string, flying: boolean): EnemySpawnHeightSource | null {
    // The profile's resources.assets hash matches the pinned evidence (build 20403457 / revision 34873).
    if (gameRevision !== '34873' || flying || !Array.isArray(basePrefabs) || !basePrefabs.length) return null;
    const prefabs = basePrefabs.map(path => evidence.get().basePrefabs.find(row => row.path === path));
    if (prefabs.some(row => !row)) return null;
    const navigation = prefabs.filter(row => row?.navMeshAgent);
    if (navigation.length !== 1) return null;
    const prefab = navigation[0]!,
        height = prefab.navMeshAgent!.height;
    if (!Number.isFinite(height) || height <= 0) return null;
    return {
        kind: 'native-navigation',
        gameBuild: evidence.get().build,
        prefab: prefab.path,
        file: prefab.object.file,
        pathId: prefab.object.pathId,
        field: 'NavMeshAgent.height',
        height,
        scaling: 'unscaled-prefab'
    };
}

const evidence = defineDataResource(
    'data/evidence/spawn-space-evidence.json',
    value => value as {build: string; basePrefabs: {path: string; object: {file: string; pathId: string}; navMeshAgent: {height: number} | null}[]}
);
