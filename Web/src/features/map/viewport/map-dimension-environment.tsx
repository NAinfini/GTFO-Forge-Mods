import {useEffect} from 'react';
import type {MapView} from '../../../shared/render/map-view.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import {dimensionPreviewEnvironment} from '../../../forge/map/map-dimension-environment.ts';
import {authoringFields, useMapStore, type MapState} from '../state/map-state.ts';

/** 3D 里的维度外景：当前维度的太阳方向与强度、环境亮度、雾，改字段马上跟着变。现实维度保持默认灯光。 */
export function MapDimensionEnvironment({store, project, view}: {store: MapState; project: MapProject; view: MapView | null}) {
    useMapStore(store, s => authoringFields(s));
    const dimensionId = store.dimensionId;
    useEffect(() => {
        if (!view) return;
        let cancelled = false;
        void store.doc.native?.context().then(context => {
            if (!cancelled) view.setEnvironment(dimensionPreviewEnvironment(project, dimensionId, context.data));
        });
        return () => {
            cancelled = true;
        };
    }, [view, store, project, dimensionId, store.doc.revision]);
    useEffect(() => () => view?.setEnvironment(null), [view]);
    return null;
}
