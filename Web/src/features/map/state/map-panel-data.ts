import {useEffect, useState} from 'react';
import {reclaimUnchangedCopies} from '../../../forge/map/map-block-copy.ts';
import {createNativeEditingView, submitNativeEdit} from '../../../forge/map/map-native-authoring.ts';
import type {NativeEditingDocument, NativeGameData} from '../../../forge/map/map-native-types.ts';
import {loadGameText} from '../../../forge/map/map-native-text.ts';
import type {NativeMutate} from '../inspector/map-native-editor-model.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import type {MapState} from './map-state.ts';
import {errorMessage} from '../../../forge/json.ts';

/** Shared panel data and edit transactions. Concrete Outline and Inspector views consume this state. An editing panel (`copies`)
 *  may copy a vanilla text into the work, so it also waits for the full text table (loadGameText). */
export async function loadSpawnData(store: MapState, copies = false): Promise<NativeGameData> {
    const [context] = await Promise.all([store.doc.native!.context(), store.doc.loadItemCatalog(), copies ? loadGameText() : undefined]);
    return context.data;
}
export function useMapSpawnData(store: MapState, copies = false) {
    const [data, setData] = useState<NativeGameData | null>(null),
        [error, setError] = useState('');
    useEffect(() => {
        let live = true;
        void loadSpawnData(store, copies)
            .then(value => {
                if (live) setData(value);
            })
            .catch(error => {
                if (live) setError(errorMessage(error));
            });
        return () => {
            live = false;
        };
    }, [store, copies]);
    return {data, error};
}
/** 面板只读的原生视图：每份工程快照（不可变）与数据各建一次，换面板、重新渲染都复用；视图含整份工程的指纹序列化，重建要几十毫秒。 */
const panelViews = new WeakMap<MapProject, {data: NativeGameData; view: NativeEditingDocument}>();
export function panelNativeView(project: MapProject, data: NativeGameData): NativeEditingDocument {
    const cached = panelViews.get(project);
    if (cached?.data === data) return cached.view;
    const view = createNativeEditingView(project, data);
    panelViews.set(project, {data, view});
    return view;
}
export function useNativePanel(store: MapState) {
    const {data, error: loadError} = useMapSpawnData(store, true),
        [error, setError] = useState('');
    let view: NativeEditingDocument | null = null,
        viewError = '';
    try {
        if (data && store.doc.project) view = panelNativeView(store.doc.project, data);
    } catch (failure) {
        viewError = String(failure);
    }
    const mutate: NativeMutate = edit => {
        if (!data || !store.doc.project) return false;
        try {
            setError('');
            return applyNativeEdit(store, data, edit);
        } catch (failure) {
            setError(errorMessage(failure));
            return false;
        }
    };
    return {data, view, error: error || loadError || viewError, mutate};
}

/** 一次原生编辑：在当前工程的原生视图上改一份草稿，再整份提交成一笔工程改动（一条撤销）。 */
function applyNativeEdit(
    store: MapState,
    data: NativeGameData,
    edit: (draft: NativeEditingDocument, project: MapProject, data: NativeGameData) => void
): boolean {
    return store.change(project => {
        const before = createNativeEditingView(project, data),
            draft = structuredClone(before);
        edit(draft, project, data);
        reclaimUnchangedCopies(draft, data, before, project);
        Object.assign(project, submitNativeEdit(project, before, draft, data));
    });
}
/** 组件外的原生编辑（右栏「⋯」菜单里的动作）：先读游戏数据，再走同一条提交；失败时抛出。 */
export async function mutateNative(store: MapState, edit: (draft: NativeEditingDocument, project: MapProject, data: NativeGameData) => void): Promise<boolean> {
    const data = await loadSpawnData(store, true);
    return !!store.doc.project && applyNativeEdit(store, data, edit);
}
