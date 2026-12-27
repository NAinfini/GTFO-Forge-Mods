// 敌人工坊的本机作品库：本次构建锁定的敌人档案与外观库，加上这台设备上的敌人作品。作品页（首页与左栏「我的敌人」）
// 读它，编辑器按作品键从它的存储打开一份作品；改作品本身由编辑器外壳管（撤销、保存）。
import {t} from '../../shared/i18n/i18n.ts';
import {createListeners} from '../../forge/lib/listeners.ts';
import {StoredRowError} from '../../forge/storage/stored-row.ts';
import {loadEnemySources, validateAuthoringProject} from '../../forge/authoring-projects.ts';
import {
    createDraft,
    EnemyDraftReadError,
    enemyPartIds,
    prototypeById,
    validateDraft,
    type EnemyDraft,
    type EnemyPartId,
    type EnemyProfile,
    type ProfilePrototype
} from '../../forge/enemy/enemy-editor-model.ts';
import type {EnemyVisualLibrary} from '../../forge/enemy/enemy-visual-library.ts';
import {addContentProjectCopy, rebindEnemyBehaviors} from '../../shared/storage/content-project-backup.ts';
import {openEnemyEditorStore, type EnemyEditorStore} from './enemy-editor-store.ts';
import {prototypeName, variantName} from './enemy-choice-labels.ts';
import {errorMessage, isRecord} from '../../forge/json.ts';
import {DRAFT_CORRUPT} from '../../shared/storage/enemy-drafts.ts';

export interface EnemySources {
    profile: EnemyProfile;
    visualLibrary: EnemyVisualLibrary;
}

export const enemySourcesQuery = {
    queryKey: ['enemy-editor-sources'],
    queryFn: ({signal}: {signal: AbortSignal}) => loadEnemyEditorSources(signal),
    staleTime: Infinity,
    gcTime: Infinity
} as const;

/** 本次构建锁定的敌人档案与外观库：读一次，所有访问共用（查询缓存）。 */
async function loadEnemyEditorSources(signal?: AbortSignal): Promise<EnemySources> {
    const {profile, visuals} = await loadEnemySources(signal);
    return {profile, visualLibrary: visuals};
}

/** 一个原版敌人能单独改的部位：跟着它外观库里的骨架（人形或别的形状）。 */
export function enemyPartIdsFor(sources: EnemySources, prototype: ProfilePrototype): EnemyPartId[] {
    const base = sources.visualLibrary.entries.find(entry => entry.actorId === prototype.rig.actorId);
    return enemyPartIds(prototype.id, base?.anatomy ?? 'humanoid');
}

/** 这台设备上的一件敌人作品：存储键与读出来的草稿。 */
export interface EnemyWorkRow {
    key: string;
    draft: EnemyDraft;
}
/** 读不出来的作品：留住存储键，作者才能把它删掉。 */
export interface EnemyStorageProblem {
    key: string;
    id: string;
    name: string;
    detail: string;
    diagnostic: string;
}

// 作品卡只显示作者认识的对象和修复方向；原始拒绝码与路径留在诊断字段，整库备份仍保留原记录。
const problemKinds = [
    ['source', ['DRAFT_UNKNOWN_PROTOTYPE', 'DRAFT_PROFILE_MISMATCH', 'DRAFT_VARIANT_SOURCE']],
    ['baseline', ['DRAFT_MISSING_BASE', 'DRAFT_BASE_SOURCE', 'DRAFT_UNKNOWN_BASE', 'DRAFT_UNKNOWN_OVERRIDE', 'DRAFT_READONLY_FIELD']],
    ['parts', ['DRAFT_PARTS', 'DRAFT_PART_VALUE', 'DRAFT_COMBAT', 'DRAFT_COMBAT_VALUE', 'DRAFT_WEAPON_PRESET']],
    ['spawn', ['DRAFT_SPAWN_REQUIREMENTS', 'DRAFT_SPAWNING_ATTACK']],
    ['appearance', ['DRAFT_APPEARANCE']],
    ['behavior', ['DRAFT_BEHAVIOR']]
] as const;
export const problemText = (diagnostic: string) =>
    t('enemy.savedWorkProblem.' + (problemKinds.find(([, codes]) => codes.some(code => diagnostic.includes(code)))?.[0] ?? 'invalid'));
const errorProblem = (error: unknown) => {
    const diagnostic = errorMessage(error);
    const detail =
        error instanceof EnemyDraftReadError || error instanceof StoredRowError || (isRecord(error) && error.code === DRAFT_CORRUPT)
            ? diagnostic
            : problemText(diagnostic);
    return {detail, diagnostic};
};

export class EnemyWorkspace {
    rows: EnemyWorkRow[] = [];
    problems: EnemyStorageProblem[] = [];
    private version = 0;
    private readonly listeners = createListeners();

    private constructor(
        readonly sources: EnemySources,
        readonly store: EnemyEditorStore
    ) {}

    static async open(sources: EnemySources): Promise<EnemyWorkspace> {
        const store = await openEnemyEditorStore(sources.profile, {
            catalog: sources.visualLibrary.catalog,
            partIds: prototype => enemyPartIdsFor(sources, prototype)
        });
        const workspace = new EnemyWorkspace(sources, store);
        try {
            await workspace.refresh();
        } catch (error) {
            store.close();
            throw error;
        }
        return workspace;
    }

    readonly subscribe = this.listeners.subscribe;
    readonly snapshot = () => this.version;
    private emit() {
        this.version++;
        this.listeners.emit();
    }

    /** 重读整个作品库：每份都校验一遍，读不出来的记进 problems。 */
    async refresh() {
        const rows: EnemyWorkRow[] = [],
            problems: EnemyStorageProblem[] = [];
        for (const row of await this.store.rows())
            try {
                const draft = await this.store.load(row.key);
                if (!draft) throw Error(t('documents.missing'));
                const validation = validateDraft(draft, this.sources.profile);
                if (validation.valid) rows.push({key: row.key, draft});
                else {
                    const diagnostic = validation.issues.map(issue => [issue.code, issue.parameterId, issue.detail].filter(Boolean).join(': ')).join('; ');
                    problems.push({key: row.key, id: row.id, name: row.name, detail: problemText(diagnostic), diagnostic});
                }
            } catch (error) {
                problems.push({key: row.key, id: row.id, name: row.name || row.id, ...errorProblem(error)});
            }
        this.rows = rows.sort((a, b) => b.draft.updatedAt - a.draft.updatedAt);
        this.problems = problems;
        this.emit();
    }

    byKey(key: string) {
        return this.rows.find(row => row.key === key) ?? null;
    }

    /** 以一只原版敌人为底新建一件作品，名字先叫它的官方名（白皮、菜花……）。`variant` 是它的某个原版版本（巡逻、波次、Boss……）
     *  的块号，不给就从它自己的主块开始。`name` 给了就用它起名。返回存储键。 */
    async create(prototypeId: string, variant?: string, name?: string): Promise<string> {
        const prototype = prototypeById(this.sources.profile, prototypeId);
        if (!prototype) throw Error(t('projects.invalid'));
        const row = variant === undefined ? null : prototype.variants.find(entry => entry.enemyIdText === variant);
        if (variant !== undefined && !row) throw Error(t('projects.invalid'));
        const draft = createDraft({
            profile: this.sources.profile,
            prototypeId,
            variant: row,
            now: Date.now(),
            name: name || (row && !row.isPrimary ? variantName(prototype, row) : prototypeName(prototype))
        });
        return this.save(draft);
    }

    /** 社区作品、改底或复制：校验后存成这台设备上的新副本。返回存储键。备份文件走设置与工坊共用的恢复。 */
    async import(value: unknown, origin?: EnemyDraft['origin'], signal?: AbortSignal): Promise<string> {
        const {profile, visualLibrary: visuals} = this.sources;
        const validated = await validateAuthoringProject('enemy', value, {enemySources: async () => ({profile, visuals})});
        const now = Date.now(),
            draft = structuredClone(validated),
            id = crypto.randomUUID();
        const behaviors = rebindEnemyBehaviors(draft.behaviors, draft.id, id);
        const project = {...draft, ...(origin ? {origin} : {}), id, createdAt: now, updatedAt: now};
        if (behaviors !== undefined) project.behaviors = behaviors;
        else delete project.behaviors;
        if (!origin) delete project.origin;
        const key = await addContentProjectCopy('enemy', project, signal);
        // Open through the existing coordinator so its normal save also projects the workshop preset.
        await this.store.load(key);
        await this.store.flush(key);
        await this.refresh();
        return key;
    }

    async rename(row: EnemyWorkRow, name: string): Promise<void> {
        const draft = {...row.draft, name, updatedAt: Date.now()};
        this.store.edit(row.key, draft);
        await this.store.flush(row.key);
        const saved = this.store.status(row.key);
        if (saved.status !== 'saved' || !saved.valid) throw saved.error || Error(t('enemy.storeUnavailable'));
        await this.refresh();
    }

    async copy(row: EnemyWorkRow, name: string): Promise<string> {
        return this.import({...row.draft, name});
    }

    private async save(draft: EnemyDraft): Promise<string> {
        const key = await this.store.create(draft);
        await this.store.flush(key);
        const saved = this.store.status(key);
        if (saved.status !== 'saved' || !saved.valid) throw saved.error || Error(t('enemy.storeUnavailable'));
        await this.refresh();
        return key;
    }

    close() {
        this.listeners.clear();
        this.store.close();
    }
}
