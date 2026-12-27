import {fogWorldHeight, type FogPreviewStage} from '../../forge/map/map-fog-preview.ts';
import type {DimensionBaselineResolution} from '../../forge/map/dimension-baselines.ts';
import type {MapView} from './map-view.ts';
import type {createMapFogOverlay, FogReferenceBounds} from './map-fog-overlay.ts';

/** Both 3D views use this identity gate and world calculation; only their coordinate frame differs. */
export function renderFogReferenceSurface(
    layer: Pick<ReturnType<typeof createMapFogOverlay>, 'surface'>,
    view: Pick<MapView, 'renderer' | 'requestRender'>,
    projection: {dimension: number; baseline: DimensionBaselineResolution} | null,
    stage: FogPreviewStage | undefined,
    seconds: number,
    bounds: FogReferenceBounds | null,
    enabled: boolean,
    actualStartHeight: number | null = null,
    frame: 'world' | 'dimension' = 'world'
) {
    const baseline = projection?.baseline,
        groundY = baseline?.groundY ?? null;
    const height =
        baseline?.status === 'ready' && stage && stage.dimension === projection?.dimension ? fogWorldHeight(stage, seconds, groundY, actualStartHeight) : null;
    const identity = baseline?.status === 'ready' ? baseline.identity : undefined;
    layer.surface(enabled ? bounds : null, height, stage?.target?.color ?? '#57c7d9', stage, groundY, frame === 'dimension' ? (groundY ?? 0) : 0, identity);
    const dataset = view.renderer.domElement.dataset;
    dataset.fogHeight = enabled && bounds && height !== null ? String(height) : '';
    dataset.fogGroundY = groundY === null ? '' : String(groundY);
    dataset.fogStage = stage?.id ?? '';
    dataset.fogReferenceIdentity = identity ? JSON.stringify(identity) : '';
    dataset.fogVerification = 'unverified';
    view.requestRender();
    return height;
}
