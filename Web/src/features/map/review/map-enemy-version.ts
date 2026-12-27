import {AUTHORED_ENEMY_BLOCK_PREFIX} from '../../../forge/enemy/enemy-native-blocks.ts';
import {authoredEnemyReference} from '../../../forge/map/map-enemy-mounts.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import type {EnemyMapLibrary, EnemyMapLibraryState} from '../../enemy-editor/enemy-map-library.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import type {MapProblemRow} from './map-problems.ts';
import {encodeSelection} from '../state/map-selection.ts';
import {dependencyNamePattern} from '../../../forge/content-identity.ts';
import {readPackIdentity} from '../../../shared/storage/content-pack-identities.ts';

export interface EnemyVersionFinding {
    blockId: string;
    workId: string;
    name: string;
    zoneId: string | null;
    status: 'stale' | 'unversioned' | 'missing' | 'unreadable' | 'ambiguous';
}

type NativeBlockRow = NonNullable<MapProject['native']>['blocks'][number];
/** 地图里一个作者敌人块对应的敌人作品；不是作者敌人块时 null。 */
function authoredEnemyWorkId(block: NativeBlockRow): string | null {
    return block.type === 'Enemy' && block.id.startsWith(AUTHORED_ENEMY_BLOCK_PREFIX)
        ? (block.enemySource?.workId ?? block.id.slice(AUTHORED_ENEMY_BLOCK_PREFIX.length))
        : null;
}
/** 这些关卡放进去的全部敌人作品。 */
const usedEnemyWorkIds = (projects: readonly MapProject[]) =>
    new Set(projects.flatMap(project => (project.native?.blocks ?? []).flatMap(block => authoredEnemyWorkId(block) ?? [])));

/** 只比较已放入地图的作者块；作品库里未放入的敌人不会被当成地图内容。 */
export function mapEnemyVersionFindings(project: MapProject, library: Pick<EnemyMapLibrary, 'works' | 'problems'>): EnemyVersionFinding[] {
    return (project.native?.blocks ?? []).flatMap(block => {
        const workId = authoredEnemyWorkId(block);
        if (workId === null) return [];
        const matches = library.works.filter(work => work.draft.id === workId);
        const unreadable = library.problems.some(problem => problem.id === workId);
        const status = unreadable
            ? 'unreadable'
            : matches.length > 1
              ? 'ambiguous'
              : !matches.length
                ? 'missing'
                : !block.enemySource
                  ? 'unversioned'
                  : block.enemySource.digest !== matches[0].stamp.digest
                    ? 'stale'
                    : null;
        if (!status) return [];
        return [
            {
                blockId: block.id,
                workId,
                name: typeof block.fields.name === 'string' ? block.fields.name : t('common.kind.enemy'),
                zoneId: project.zones.find(zone => zone.enemies.some(row => authoredEnemyReference(row.typeId)?.id === block.id))?.id ?? null,
                status
            }
        ];
    });
}

export function enemyVersionProblems(project: MapProject, state: EnemyMapLibraryState, language: string): MapProblemRow[] {
    const blocks = (project.native?.blocks ?? []).filter(block => block.type === 'Enemy' && block.id.startsWith(AUTHORED_ENEMY_BLOCK_PREFIX));
    if (!blocks.length) return [];
    if (state.error || state.loading || !state.library)
        return [
            {
                code: 'enemy-library',
                severity: 'blocker',
                objectId: null,
                text: t(state.error || !state.loading ? 'enemy.mapLibraryUnavailable' : 'enemy.mapLibraryLoading', {}, language)
            }
        ];
    return mapEnemyVersionFindings(project, state.library).map(finding => {
        const budget = project.zones.find(zone => zone.id === finding.zoneId)?.enemies.find(row => authoredEnemyReference(row.typeId)?.id === finding.blockId);
        return {
            code: 'enemy-version:' + finding.blockId,
            text: t('enemy.mapVersion.' + finding.status, {name: finding.name}, language),
            objectId: finding.zoneId,
            severity: 'warning',
            ...(budget ? {field: {object: encodeSelection({id: budget.id, type: 'enemy-budget'}), page: 'settings' as const, field: ''}} : {})
        };
    });
}

/** 只冻结所导出关卡引用的作品；其他作品的保存不使这次检查失效。 */
function mapEnemyLibraryRevision(projects: readonly MapProject[], library: EnemyMapLibrary): string {
    const ids = [...usedEnemyWorkIds(projects)].sort();
    return JSON.stringify(
        ids.map(id => [
            id,
            library.works
                .filter(work => work.draft.id === id)
                .map(work => work.stamp.digest)
                .sort(),
            library.problems
                .filter(problem => problem.id === id)
                .map(problem => problem.key)
                .sort()
        ])
    );
}

/** 输出前再次核对本次审阅的作品内容；缺少读取结果也不能通过。 */
export function assertEnemyExportReview(projects: readonly MapProject[], reviewed: EnemyMapLibraryState, fresh: EnemyMapLibraryState): void {
    for (const state of [reviewed, fresh]) {
        if (state.loading) throw Error(t('enemy.mapLibraryLoading'));
        if (state.error || !state.library) throw Error(t('enemy.mapLibraryUnavailable'));
    }
    if (mapEnemyLibraryRevision(projects, reviewed.library!) !== mapEnemyLibraryRevision(projects, fresh.library!))
        throw Error(t('enemy.mapVersionCheckAgain'));
}

/** 地图用到的敌人作品都内嵌进地图包；作者另把同一作品的包写成依赖时，同一份敌人会装两遍。按作品名点名拒绝。
 *  看的是作品导出时存下的包身份。 */
export function assertEnemiesNotDependencies(
    projects: readonly MapProject[],
    library: Pick<EnemyMapLibrary, 'works'>,
    extraDependencies: readonly string[]
): void {
    const names = new Map(
        extraDependencies.flatMap(pin => {
            const name = dependencyNamePattern.exec(pin)?.[1];
            return name ? [[name.toLowerCase(), pin] as const] : [];
        })
    );
    if (!names.size) return;
    const used = usedEnemyWorkIds(projects);
    for (const work of library.works.filter(row => used.has(row.draft.id))) {
        const saved = readPackIdentity('enemy:' + work.key),
            packages = saved.status === 'found' ? [saved.identity.team + '-' + saved.identity.name] : [];
        const hit = packages.find(name => names.has(name.toLowerCase()));
        if (hit) throw Error(t('mapExport.embeddedDependency', {name: work.draft.name, dependency: names.get(hit.toLowerCase())!}));
    }
}
