import {useEffect, useMemo, useRef} from 'react';
import {createMapFogOverlay, fogReferenceBounds} from '../../../shared/render/map-fog-overlay.ts';
import type {MapView} from '../../../shared/render/map-view.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import {fogRepellerReferences, loadFogRepellerRanges} from '../../../forge/map/map-fog-preview.ts';
import {authoringFields, useMapStore, type MapState} from '../state/map-state.ts';

/** 3D 里的雾面：「灯光与环境」里选了一个雾阶段，就在它的雾高画一张盖住整关的半透明面（高度相对本维度地面，近似），
 *  同时画出摆放的驱雾器的参考范围（基础或启用后半径，不是实时状态）；范围数据第一次要画时才取。 */
export function MapFogSurface({store, project, view}: {store: MapState; project: MapProject; view: MapView | null}) {
    useMapStore(store, s => [...authoringFields(s), s.view.fogStage] as const);
    const stage = store.view.fogStage;
    const placements = useMemo(
        () => store.viewPlacements(project),
        [store, project, store.doc.revision, store.dimensionId, store.sel.scope, store.sel.roomId, store.sel.zoneId]
    );
    const bounds = useMemo(() => fogReferenceBounds(project.rooms, placements), [project.rooms, placements]);
    const overlay = useRef<ReturnType<typeof createMapFogOverlay> | null>(null);
    useEffect(() => {
        if (!view) return;
        const current = createMapFogOverlay(view.scene);
        overlay.current = current;
        return () => {
            current.dispose();
            overlay.current = null;
        };
    }, [view]);
    useEffect(() => {
        overlay.current?.surface(bounds, stage?.height ?? null, stage?.color ?? '#57c7d9');
    }, [view, bounds, stage?.height, stage?.color]);
    const shown = stage !== null;
    useEffect(() => {
        const current = overlay.current;
        if (!current) return;
        if (!shown) return void current.repellers([], placements, false);
        let cancelled = false;
        // MapEditorScreens attaches doc.native while rendering, before any viewport under it runs an effect.
        void Promise.all([loadFogRepellerRanges(), store.doc.native!.context()])
            .then(([, {data}]) => {
                if (!cancelled) current.repellers(fogRepellerReferences(project, data), placements, true);
            })
            .catch(store.report);
        return () => {
            cancelled = true;
        };
    }, [view, project, placements, shown]);
    return null;
}
