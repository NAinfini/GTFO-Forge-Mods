import {authoredEnemyVariant, editedLinkedKinds, ENEMY_LINKED_BLOCKS, type AuthoredEnemyVariant} from '../../forge/enemy/enemy-native-blocks.ts';
import {
    enemyProfileResource,
    prototypeById,
    readEnemyDraft,
    validateDraft,
    type EnemyDraft,
    type EnemyProfile,
    type ProfilePrototype
} from '../../forge/enemy/enemy-editor-model.ts';
import {compileEnemySpawningMapVariant, enemySpawningDraftClosure} from '../../forge/enemy/enemy-spawning-export.ts';
import {loadEditorGameData, loadGameCatalog, loadNativeTable} from '../../forge/map/editor-game-data.ts';
import {type NativeDataBlock, type NativeDataFile, type NativeGameData} from '../../forge/map/map-native-types.ts';
import {nativeDataBlock} from '../../forge/map/map-native-lookup.ts';
import {loadNativeSchema} from '../../forge/map/native-schema.ts';
import {t} from '../../shared/i18n/i18n.ts';
import type {NativeModelBindingResolver} from '../../forge/model-assembly.ts';
import {problemText} from './enemy-workspace.ts';
import {workStorage} from '../../shared/host-ports.ts';

/** 波次沿关卡的原生引用发现；读取同一份经过 hash 校验的原版快照。 */
async function loadEnemyWaveData(signal?: AbortSignal): Promise<NativeGameData> {
    const [{data}] = await Promise.all([loadEditorGameData(signal), loadNativeSchema()]);
    return data;
}

interface LoadedEnemyMapVariant {
    variant: AuthoredEnemyVariant;
    enemyBlock: NativeDataBlock;
    linkedBlocks: Partial<Record<keyof typeof ENEMY_LINKED_BLOCKS, NativeDataBlock>>;
}

/** 内容导出同时保留生成变体所用的精确原版行，用于自动测试声明的字段 provenance。 */
export async function loadEnemyMapVariantWithSources(
    draft: EnemyDraft,
    prototype: ProfilePrototype,
    signal?: AbortSignal,
    modelBindingResolver?: NativeModelBindingResolver
): Promise<LoadedEnemyMapVariant> {
    const catalog = await loadGameCatalog(signal);
    // The Enemy table and every linked table are read together: which tables are needed does not depend on the enemy row.
    const kinds = [...editedLinkedKinds(draft)];
    const [enemyFile, ...linkedFiles] = await Promise.all(
        ['Enemy', ...kinds.map(kind => ENEMY_LINKED_BLOCKS[kind].type)].map(type =>
            loadNativeTable(catalog, type, {
                signal,
                // The enemy editor's own wording: a table the catalog lacks is a missing source, a hash or count mismatch a changed file.
                fail: (problem, cause) =>
                    problem === 'missing'
                        ? Error(t('enemy.placeInLevelNoSource', {type, id: '—'}))
                        : problem === 'hash' || problem === 'count'
                          ? Error(t('mapGameUi.dataHashMismatch', {file: type}))
                          : cause instanceof Error
                            ? cause
                            : Error(String(cause))
            })
        )
    );
    const read = (file: NativeDataFile, type: string, id: string): NativeDataBlock => {
        const block = file.Blocks.find(row => String(row.persistentID) === id);
        if (!block) throw Error(t('enemy.placeInLevelNoSource', {type, id}));
        return block;
    };
    const sourceId = draft.sourceVariant?.enemyIdText ?? String(prototype.native.primaryEnemyIdText);
    const enemyBlock = read(enemyFile!, 'Enemy', sourceId),
        linkedBlocks: Partial<Record<keyof typeof ENEMY_LINKED_BLOCKS, NativeDataBlock>> = {};
    kinds.forEach((kind, index) => {
        const {type, field} = ENEMY_LINKED_BLOCKS[kind];
        linkedBlocks[kind] = read(linkedFiles[index]!, type, String(enemyBlock[field]));
    });
    return {variant: await authoredEnemyVariant({draft, prototype, enemyBlock, linkedBlocks, modelBindingResolver}), enemyBlock, linkedBlocks};
}

async function loadProfile(signal?: AbortSignal): Promise<EnemyProfile> {
    return enemyProfileResource.load(signal);
}

/** Resolve exact same-pack ids; names only survive so a disappeared target can be named in the refusal. */
export async function storedEnemySpawningDrafts(root: EnemyDraft, profile: EnemyProfile): Promise<EnemyDraft[]> {
    if (!root.spawningAttacks?.some(row => row.choice.kind === 'enemy' && row.choice.enemy.kind === 'draft')) return [];
    const store = await workStorage().enemies.open();
    try {
        const result: EnemyDraft[] = [],
            seen = new Set<string>(),
            queue = root.spawningAttacks.flatMap(row => (row.choice.kind === 'enemy' && row.choice.enemy.kind === 'draft' ? [row.choice.enemy] : []));
        while (queue.length) {
            const target = queue.shift()!;
            if (seen.has(target.draftId) || target.draftId === root.id) continue;
            seen.add(target.draftId);
            let raw = await store.get(target.draftId);
            if (!raw)
                for (const row of await store.list()) {
                    const candidate = await store.get(row.id);
                    if (!candidate) continue;
                    try {
                        if (readEnemyDraft(candidate, profile).id === target.draftId) {
                            raw = candidate;
                            break;
                        }
                    } catch {
                        /* 逐份探测：读不出的草稿不是目标，找不到目标时下面报缺失 */
                    }
                }
            if (!raw) throw Error(t('enemy.spawning.missing', {name: target.name}));
            const child = readEnemyDraft(raw, profile);
            result.push(child);
            queue.push(
                ...(child.spawningAttacks ?? []).flatMap(row => (row.choice.kind === 'enemy' && row.choice.enemy.kind === 'draft' ? [row.choice.enemy] : []))
            );
        }
        return result;
    } finally {
        store.close?.();
    }
}

/** 工坊放入、地图候选与版本更新共用这一条经过原版快照 hash 校验的转换路径。 */
export async function loadEnemyMapVariant(draft: EnemyDraft, prototype: ProfilePrototype, signal?: AbortSignal): Promise<AuthoredEnemyVariant> {
    if (!draft.spawningAttacks?.length) return (await loadEnemyMapVariantWithSources(draft, prototype, signal)).variant;
    const [data, profile] = await Promise.all([loadEnemyWaveData(signal), loadProfile(signal)]),
        candidates = await storedEnemySpawningDrafts(draft, profile);
    const drafts = enemySpawningDraftClosure(draft, candidates),
        prepared = [];
    for (const row of drafts) {
        const validation = validateDraft(row, profile);
        if (!validation.valid) throw Error(validation.issues.map(issue => issue.detail || problemText(issue.code)).join('\n'));
        const rowPrototype = row.id === draft.id ? prototype : prototypeById(profile, row.prototypeId);
        if (!rowPrototype) throw Error(t('enemy.spawning.missing', {name: row.name}));
        const sourceId = row.sourceVariant?.enemyIdText ?? String(rowPrototype.native.primaryEnemyIdText),
            enemyBlock = data.Enemy?.Blocks.find(block => String(block.persistentID) === sourceId);
        if (!enemyBlock) throw Error(t('enemy.placeInLevelNoSource', {type: 'Enemy', id: sourceId}));
        const linkedBlocks: LoadedEnemyMapVariant['linkedBlocks'] = {};
        for (const kind of editedLinkedKinds(row)) {
            const {type, field} = ENEMY_LINKED_BLOCKS[kind],
                id = Number(enemyBlock[field]),
                block = nativeDataBlock(data, type, id);
            if (!block) throw Error(t('enemy.placeInLevelNoSource', {type, id: String(id)}));
            linkedBlocks[kind] = block;
        }
        prepared.push({draft: row, variant: await authoredEnemyVariant({draft: row, prototype: rowPrototype, enemyBlock, linkedBlocks})});
    }
    return compileEnemySpawningMapVariant(draft.id, prepared, data);
}
