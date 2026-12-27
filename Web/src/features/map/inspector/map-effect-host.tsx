/** 效果编辑所在的宿主：门、区域、终端的「当…时做…」都经这里保存。
 *
 *  保存是一笔工程改动：先把选中的「我的敌人」作品整组装进工程（`installAuthoredEnemy`，保留作品的来源标记），
 *  再在装好之后的原生视图上写事件，最后整份提交（`submitNativeEdit`）。作品还没装进关卡时，效果里暂存一个负数占位编号，
 *  只活在编辑器里；保存时换成装好之后那一块敌人的编号，占位编号不会进工程。
 *  作品被删、读不出来，或保存前换了关卡，都报出明确原因，不改工程。 */
import {createContext, useContext, useMemo, useRef, useState} from 'react';
import type {AuthoredEnemyVariant} from '../../../forge/enemy/enemy-native-blocks.ts';
import type {NativeMutate} from './map-native-editor-model.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {prototypeById} from '../../../forge/enemy/enemy-editor-model.ts';
import {installAuthoredEnemy} from '../../../forge/map/map-enemy-candidates.ts';
import {createNativeEditingView, submitNativeEdit} from '../../../forge/map/map-native-authoring.ts';
import {runnableEnemies} from '../../../forge/map/map-enemy-runtime-requirements.ts';
import type {ControlEventOptions} from '../../../forge/map/map-native-commands.ts';
import type {NativeEditingDocument, NativeGameData} from '../../../forge/map/map-native-types.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import {loadEnemyMapVariant} from '../../enemy-editor/enemy-map-variant.ts';
import {useEnemyMapLibrary} from '../../enemy-editor/enemy-map-library.ts';
import type {MapState} from '../state/map-state.ts';
import type {Choice} from './map-fields.tsx';
import {errorMessage} from '../../../forge/json.ts';

/** 写一组效果：`effects` 里的作品占位编号已经换成真实编号。 */
export type EffectEdit = (draft: NativeEditingDocument, project: MapProject, effects: ControlEventOptions[]) => void;

export interface MapEffectHost {
    store: MapState;
    /** 「我的敌人」作品：选项值是占位编号。 */
    works: {choices: Choice[]; loading: boolean; error: boolean};
    /** 保存一组效果；失败时抛出原因。 */
    commit: (effects: ControlEventOptions[], edit: EffectEdit) => Promise<boolean>;
    /** 不改工程，只看这一组效果写不写得进去：返回阻断原因，写得进去时为 null。 */
    check: (effects: ControlEventOptions[], edit: EffectEdit) => string | null;
    /** 作者在名单里选了一件作品：先在后台读好它，保存时（`mutate`）才能同步装进关卡。 */
    prepare: (enemyId: number) => void;
    /** 名单里这件作品读好了没有：读取中、读好（null）、读不出来的原因；不是作品时为 undefined。 */
    prepared: (enemyId: number) => 'loading' | string | null | undefined;
    /** 给别处的编辑（新建波次对话框）用的同一笔保存：名单里还没装进关卡的作品在这一笔里装好，占位编号换成真实编号。 */
    mutate: NativeMutate;
    /** 离开当前弹窗（例如去波次清单新建一条波次）。 */
    leave?: () => void;
}
export const MapEffectHostContext = createContext<MapEffectHost | null>(null);
export const useMapEffectHost = () => useContext(MapEffectHostContext);

/** 作品 → 占位编号。原版敌人编号是 32 位整数，2^40 起的编号不会和任何真实敌人撞上，又仍是名单校验认的正整数。 */
const PLACEHOLDER = 2 ** 40;
const placeholders = new Map<number, {workId: string; name: string}>();
function workEnemyId(workId: string, name: string): number {
    for (const [id, row] of placeholders)
        if (row.workId === workId) {
            row.name = name;
            return id;
        }
    const id = PLACEHOLDER + placeholders.size;
    placeholders.set(id, {workId, name});
    return id;
}
export const enemyWork = (enemyId: number | undefined) => (enemyId !== undefined && enemyId >= PLACEHOLDER ? placeholders.get(enemyId) : undefined);

const effectWorkIds = (effect: ControlEventOptions): string[] =>
    [...(effect.waveEnemies ?? []), effect.enemyId].flatMap(id => {
        const work = enemyWork(id);
        return work ? [work.workId] : [];
    });
function withEnemyIds(effect: ControlEventOptions, resolve: (enemyId: number) => number): ControlEventOptions {
    return {
        ...effect,
        ...(effect.waveEnemies ? {waveEnemies: effect.waveEnemies.map(resolve)} : {}),
        ...(effect.enemyId !== undefined ? {enemyId: resolve(effect.enemyId)} : {})
    };
}
const runnable = (view: NativeEditingDocument, data: NativeGameData, id: number) => runnableEnemies(view, data).some(row => row.persistentID === id);

/** 一个宿主的保存与检查。`change` 是那一笔工程改动（门、区域、终端都是 `store.change`）。 */
export function useMapEffectHostValue(store: MapState, data: NativeGameData | null, leave?: () => void): MapEffectHost {
    const library = useEnemyMapLibrary();
    const ready = useRef(new Map<string, {loading: Promise<AuthoredEnemyVariant>; variant?: AuthoredEnemyVariant; error?: string}>()).current;
    // 作品在后台读好或读失败时刷新一次，名单上的「读取中」随之消失。
    const [, refresh] = useState(0);
    const works = useMemo(() => {
        const loaded = library.library;
        const choices: Choice[] = (loaded?.works ?? []).map(work => {
            const ready = !!prototypeById(loaded!.sources.profile, work.draft.prototypeId) && !loaded!.problems.some(row => row.id === work.draft.id);
            return {
                value: String(workEnemyId(work.draft.id, work.draft.name)),
                label: work.draft.name + (ready ? '' : ' · ' + t('enemy.mapWorkUnavailable')),
                disabled: !ready,
                group: t('enemy.library.mine')
            };
        });
        return {choices, loading: library.loading, error: !!library.error};
    }, [library.library, library.loading, library.error]);
    const check = (effects: ControlEventOptions[], edit: EffectEdit): string | null => {
        const project = store.doc.project;
        if (!project || !data) return t('map.changedProject');
        try {
            const copy = structuredClone(project),
                before = createNativeEditingView(copy, data),
                draft = structuredClone(before);
            // 作品要到保存时才装进关卡：检查时借一块能刷出来的敌人占位，只看其余参数写不写得进去。
            const stand = runnableEnemies(before, data)[0]?.persistentID ?? 0;
            edit(
                draft,
                copy,
                effects.map(effect => withEnemyIds(effect, id => (enemyWork(id) ? stand : id)))
            );
            submitNativeEdit(copy, before, draft, data);
            return null;
        } catch (error) {
            return errorMessage(error);
        }
    };
    const commit = async (effects: ControlEventOptions[], edit: EffectEdit): Promise<boolean> => {
        if (!data || !store.doc.project) throw Error(t('map.changedProject'));
        const ids = [...new Set(effects.flatMap(effectWorkIds))],
            documentId = store.doc.documentId,
            expeditionId = store.doc.expeditionId;
        const variants = new Map<string, AuthoredEnemyVariant>();
        if (ids.length) {
            const fresh = await library.refresh();
            for (const id of ids) {
                const matches = fresh.works.filter(row => row.draft.id === id),
                    prototype = matches.length === 1 ? prototypeById(fresh.sources.profile, matches[0].draft.prototypeId) : undefined;
                if (!prototype || fresh.problems.some(row => row.id === id)) throw Error(t('enemy.mapWorkUnavailable'));
                variants.set(id, await loadEnemyMapVariant(matches[0].draft, prototype, store.signal));
            }
            if (documentId !== store.doc.documentId || expeditionId !== store.doc.expeditionId) throw Error(t('enemy.mapPlacementChanged'));
        }
        let failure: unknown;
        const ok = store.change(project => {
            try {
                for (const variant of variants.values()) installAuthoredEnemy(project, variant);
                const before = createNativeEditingView(project, data),
                    draft = structuredClone(before);
                const resolve = (enemyId: number) => {
                    const work = enemyWork(enemyId);
                    if (!work) return enemyId;
                    const variant = variants.get(work.workId),
                        id = variant ? before.bindings.blocks?.[variant.blockId]?.id : undefined;
                    if (id === undefined || !runnable(before, data, id)) throw Error(t('enemy.mapWorkUnavailable'));
                    return id;
                };
                edit(
                    draft,
                    project,
                    effects.map(effect => withEnemyIds(effect, resolve))
                );
                Object.assign(project, submitNativeEdit(project, before, draft, data));
            } catch (error) {
                failure = error;
                throw error;
            }
        });
        if (!ok && failure) throw failure instanceof Error ? failure : Error(String(failure));
        return ok;
    };
    const prepare = (enemyId: number) => {
        const work = enemyWork(enemyId);
        if (!work) return;
        const loading = (async () => {
            const fresh = await library.refresh(),
                matches = fresh.works.filter(row => row.draft.id === work.workId);
            const prototype = matches.length === 1 ? prototypeById(fresh.sources.profile, matches[0].draft.prototypeId) : undefined;
            if (!prototype || fresh.problems.some(row => row.id === work.workId)) throw Error(t('enemy.mapWorkUnavailable'));
            return loadEnemyMapVariant(matches[0].draft, prototype, store.signal);
        })();
        ready.set(work.workId, {loading});
        loading
            .then(
                variant => ready.set(work.workId, {loading, variant}),
                error => ready.set(work.workId, {loading, error: errorMessage(error)})
            )
            .finally(() => refresh(count => count + 1));
        refresh(count => count + 1);
    };
    const prepared = (enemyId: number) => {
        const work = enemyWork(enemyId);
        if (!work) return undefined;
        const entry = ready.get(work.workId);
        return !entry ? 'loading' : (entry.error ?? (entry.variant ? null : 'loading'));
    };
    const mutate: NativeMutate = edit => {
        if (!data || !store.doc.project) return false;
        return store.change(project => {
            const before = createNativeEditingView(project, data),
                draft = structuredClone(before);
            edit(draft, project);
            Object.assign(project, submitNativeEdit(project, before, draft, data));
            const rows = (project.waves ?? []).flatMap(wave => wave.roster ?? []).filter(row => enemyWork(row.enemy));
            if (!rows.length) return;
            const variants = new Map(
                rows.map(row => {
                    const work = enemyWork(row.enemy)!,
                        entry = ready.get(work.workId);
                    if (entry?.error) throw Error(entry.error);
                    if (!entry?.variant) throw Error(t('enemy.mapLibraryLoading'));
                    return [work.workId, entry.variant] as const;
                })
            );
            for (const variant of variants.values()) installAuthoredEnemy(project, variant);
            const view = createNativeEditingView(project, data);
            for (const row of rows) {
                const variant = variants.get(enemyWork(row.enemy)!.workId)!,
                    id = view.bindings.blocks?.[variant.blockId]?.id;
                if (id === undefined || !runnable(view, data, id)) throw Error(t('enemy.mapWorkUnavailable'));
                row.enemy = id;
            }
        });
    };
    return {store, works, commit, check, prepare, prepared, mutate, leave};
}
