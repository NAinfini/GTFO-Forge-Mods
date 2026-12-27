import {EXPORTED_NATIVE_TYPES, nativeFieldsOf, nativePathSegments, nativeReferenceTarget} from './native-schema.ts';
import {isRecord} from '../json.ts';
import {isNativeBlock, nativeNumber, nativeObject, nativeObjects} from './map-native-values.ts';
import {blockFor, nativeDataBlock} from './map-native-lookup.ts';
import type {NativeBlock} from './map-types.ts';
import type {JsonValue} from '../contracts.ts';
import {nativeEnemyGroupKey, isNativeEnemySelector} from './map-native-population-buckets.ts';
import type {NativeDependency, NativeGameData, NativeGameDocument, NativeReferenceVisitor} from './map-native-types.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {nativeFieldLabel, nativeTypeLabel} from './map-native-labels.ts';

// Item 是可被原生物资分布 SpawnData.ItemID 引用的同一张原生表；引用声明（见 native-schema.ts）
// 纳入类型集合后才会进入依赖闭包，并在被修改重编号时同步，否则克隆后随机供给会指向不同的新旧 Item。
// 这张表就是 schema 的导出类型清单（同一个数组对象），不再各处各写一份。
export const gameTypes = EXPORTED_NATIVE_TYPES as readonly string[];

/**
 * 一个字段是不是原生引用、指向哪张表，只由导入的 schema 回答（`native-schema.ts`）。
 * `path` 是从 owner 块根到该字段的完整路径，段可以是键、数组下标或 `[]`；指向我们不导出的类型
 * 时返回 null，引用保持原版 ID（见 `nativeReferenceTarget`）。手写按键名匹配的表与各处特例
 * （文本字段、DialogueID、DimensionData、PuzzleType、分布 ItemID）都已由 schema 覆盖并删除。
 */
export function referenceType(owner: string, path: string | readonly (string | number)[] = []) {
    return nativeReferenceTarget(owner, path);
}

export function walkReferences(value: JsonValue, owner: string, visit: NativeReferenceVisitor, path: (string | number)[] = []): void {
    const target = [...path];
    let schemaChecked = false;
    const child = (parent: NativeBlock | JsonValue[], key: string | number, value: JsonValue) => {
        // Even a non-reference field must retain the unloaded-schema refusal. Classification
        // itself is needed only for nonzero numbers; all object children are walked regardless.
        target.push(key);
        if (!schemaChecked && nativePathSegments(target).length) {
            nativeFieldsOf(owner);
            schemaChecked = true;
        }
        const type = typeof value === 'number' && value !== 0 ? referenceType(owner, target) : null;
        if (type && typeof value === 'number') visit(type, value, parent, key, [...target]);
        else if (value !== null && typeof value === 'object') walk(value);
        target.pop();
    };
    const walk = (value: JsonValue): void => {
        if (Array.isArray(value)) {
            value.forEach((item, index) => child(value, index, item));
            return;
        }
        if (!isNativeBlock(value)) return;
        for (const [key, item] of Object.entries(value)) {
            if (owner === 'Rundown' && value.SecondaryLayerEnabled === false && ['SecondaryLayout', 'SecondaryLayerData'].includes(key)) continue;
            if (owner === 'Rundown' && value.ThirdLayerEnabled === false && ['ThirdLayout', 'ThirdLayerData'].includes(key)) continue;
            if (key === 'DimensionData' && isRecord(value.DimensionData) && value.DimensionData.Enabled === false) continue;
            child(value, key, item);
        }
    };
    walk(value);
}

/** Resolve an owner's vanilla ancestor, including private clones of another authored variant.
 * Unknown or cyclic provenance never supplies a vanilla exemption. */
export function nativeReferenceSources(game: Pick<NativeGameDocument, 'bindings'>, data: NativeGameData) {
    const origins: Record<string, {type: string; id: number; sourceId?: number}> = game.bindings?.blocks ?? {};
    const sources = new Map(Object.values(origins).map(block => [`${block.type}:${block.id}`, block.sourceId ?? block.id]));
    return (type: string, id: number) => {
        let sourceId = sources.get(`${type}:${id}`) ?? id;
        const seen = new Set<number>();
        while (!seen.has(sourceId)) {
            seen.add(sourceId);
            const original = nativeDataBlock(data, type, sourceId);
            if (original) return original;
            const next = sources.get(`${type}:${sourceId}`);
            if (next === undefined) return;
            sourceId = next;
        }
    };
}

/** Index the vanilla owner's active reference edges once, using the same walker as the author copy.
 * Equal raw values in a previously disabled branch are newly introduced edges, not inherited misses.
 * The concrete path (including array indices), target type and value must all match. */
export function inheritedNativeReferences(source: NativeBlock | undefined, owner: string) {
    const edges = new Set<string>();
    const key = (type: string, id: number, path: readonly (string | number)[]) => JSON.stringify([type, id, path]);
    if (source) walkReferences(source, owner, (type, id, _parent, _field, path) => edges.add(key(type, id, path)));
    return (type: string, id: number, path: readonly (string | number)[]) => edges.has(key(type, id, path));
}

/** 一处指向不存在的数据块的引用：`path` 是从引用方块根到字段的路径。它是检查的身份，文案由 `nativeMissingReferenceText` 给出。 */
interface NativeMissingReference {
    path: (string | number)[];
    type: string;
    id: number;
}
export function nativeMissingReferenceText(row: NativeMissingReference, language?: string): string {
    const kind = nativeTypeLabel(row.type, language) ?? t('mapNativeChecks.validation.gameData', {}, language),
        field = nativeFieldLabel(row.path, language);
    return field
        ? t('mapNativeChecks.validation.referenceMissing', {field, kind}, language)
        : t('mapNativeChecks.validation.referenceMissingUnnamed', {kind}, language);
}
/** 一关的作者块，加上（有游戏数据时）作者块引用到的原版块，每个块只访问一次（关卡块不在内）。 */
export function visitGameBlocks(game: NativeGameDocument, data: NativeGameData | undefined, visit: (type: string, block: NativeBlock) => void): void {
    const seen = new Set<string>();
    const once = (type: string, id: number, block: NativeBlock): void => {
        const token = `${type}:${id}`;
        if (seen.has(token)) return;
        seen.add(token);
        visit(type, block);
    };
    for (const [type, blocks] of Object.entries(game.blocks)) for (const block of blocks) once(type, block.persistentID, block);
    if (data) for (const {type, id, block} of nativeDependencies(game, data).blocks) once(type, id, block);
}
export function nativeDependencies(game: NativeGameDocument, data: NativeGameData): {blocks: NativeDependency[]; missing: NativeMissingReference[]} {
    const found = new Map<string, NativeDependency>(),
        missing: NativeMissingReference[] = [],
        sourceOf = nativeReferenceSources(game, data);
    const profiles = new Map(
        Object.values(game.bindings?.blocks ?? {})
            .filter(block => block.profileReferences?.length)
            .map(block => [`${block.type}:${block.id}`, block.profileReferences!])
    );
    const walk = (value: NativeBlock, owner: string, source: NativeBlock | undefined) => {
        const inherited = inheritedNativeReferences(source, owner);
        walkReferences(value, owner, (type, id, parent, key, path) => add(type, id, parent, key, path, inherited(type, id, path)));
    };
    const add = (
        type: string,
        id: number,
        _parent: NativeBlock | JsonValue[] | null,
        _key: string | number | null,
        path: (string | number)[],
        inherited = false
    ) => {
        const token = `${type}:${id}`;
        if (found.has(token)) return;
        const block = blockFor(game, data, type, id);
        if (!block) {
            if (!inherited) missing.push({path: [...path], type, id});
            return;
        }
        found.set(token, {type, id, block});
        walk(block, type, sourceOf(type, id));
        for (const ref of profiles.get(token) ?? []) add(ref.type, ref.id, null, null, ['EnemyProfile']);
    };
    const preset = /^(\d+):([A-E]):(\d+)$/.exec(game.presetId);
    const tier = preset ? nativeDataBlock(data, 'Rundown', Number(preset[1]))?.['Tier' + preset[2]] : undefined;
    walk(game.level, 'Rundown', Array.isArray(tier) && preset ? nativeObject(tier[Number(preset[3])]) : undefined);
    // The generation plan consumes layouts even for static dimensions. Seed only its indexed
    // layouts, then follow their ordinary reference closure, never every authored layout.
    for (const input of game.rules?.generation?.plan.nativeInputs ?? [])
        for (const block of input.blocks) if (block.kind === 'LevelLayout') add(block.kind, block.id, null, null, ['GenerationPlan']);
    for (const id of game.fixedEnemyTypes ?? []) add('Enemy', id, null, null, ['FixedEnemies']);
    // Fog actions accept a runtime number, so every authored preset remains available to that same lookup.
    for (const block of game.blocks.FogSettings ?? []) add('FogSettings', block.persistentID, null, null, ['AuthoredFogSettings']);
    // Loot rows are global: the game caches every row per category and no block points at one, so an authored row rides with the level itself.
    for (const block of game.blocks.Loot ?? []) add('Loot', block.persistentID, null, null, ['AuthoredLoot']);
    // Presentation plans reference authored Text blocks directly, including numeric counter templates.
    for (const block of game.blocks.Text ?? []) add('Text', block.persistentID, null, null, ['AuthoredText']);
    const groups = [...new Map([...(data.EnemyGroup?.Blocks || []), ...(game.blocks.EnemyGroup || [])].map(g => [g.persistentID, g])).values()];
    for (const {type, block} of [...found.values()])
        if (type === 'LevelLayout')
            for (const zone of nativeObjects(block.Zones))
                for (const spawn of nativeObjects(zone.EnemySpawningInZone)) {
                    if (!((nativeNumber(spawn.DistributionValue) ?? 0) > 0)) continue;
                    for (const group of groups)
                        if (
                            isNativeEnemySelector(group.Type) &&
                            isNativeEnemySelector(group.Difficulty) &&
                            isNativeEnemySelector(spawn.GroupType) &&
                            isNativeEnemySelector(spawn.Difficulty) &&
                            nativeEnemyGroupKey(group.Type, group.Difficulty) === nativeEnemyGroupKey(spawn.GroupType, spawn.Difficulty) &&
                            group.internalEnabled !== false &&
                            (nativeNumber(group.RelativeWeight) ?? 0) > 0
                        )
                            add('EnemyGroup', group.persistentID, null, null, ['EnemySpawningInZone']);
                }
    // Enemy groups are looked up by Type + Difficulty, not by a DataBlock ID.
    for (const id of game.privateEnemyGroups || []) add('EnemyGroup', id, null, null, ['PrivateEnemyGroup']);
    return {blocks: [...found.values()], missing};
}
