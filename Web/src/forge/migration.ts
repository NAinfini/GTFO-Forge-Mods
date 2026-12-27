// 数据迁移链（契约 §1.4「数据迁移」）：状态库、作品工程与导出包、浏览器本机 IndexedDB 作品共用的版本步进。
// 每个格式版本 N 对应一条把 N-1 读成 N 的步骤；格式变更就在对应链上追加一步，网站代码只读最新格式。
// 事务、迁移前快照和迁移后核对由各介质自己承担：SQLite 在 Server/storage/schema.cts，IndexedDB 在 forge/storage/database.ts。

/** 把格式 `to - 1` 的 `C` 改写成格式 `to`；原地改写时可不返回值。`R` 由介质收窄：状态库只收同步步骤（`undefined`）。 */
export interface MigrationStep<C, R = C | void | Promise<C | void>> {
    readonly to: number;
    readonly migrate: (context: C) => R;
}

/** 从 `from` 走到 `target` 依次要执行的步骤；链不连续或 `from` 比 `target` 新时返回 null，由介质决定怎么拒绝。 */
export function migrationPath<C, R>(steps: readonly MigrationStep<C, R>[], from: number, target: number): MigrationStep<C, R>[] | null {
    if (new Set(steps.map(step => step.to)).size !== steps.length) throw Error('MIGRATION_STEP_DUPLICATE: two steps write the same format version');
    if (from > target) return null;
    const path: MigrationStep<C, R>[] = [];
    for (let version = from + 1; version <= target; version++) {
        const step = steps.find(candidate => candidate.to === version);
        if (!step) return null;
        path.push(step);
    }
    return path;
}

/** 作品工程、导出包等内存文档：按链逐步读旧写新，返回最新格式的文档。 */
export async function applyMigrations<C>(path: readonly MigrationStep<C>[], context: C): Promise<C> {
    for (const step of path) context = (await step.migrate(context)) ?? context;
    return context;
}
