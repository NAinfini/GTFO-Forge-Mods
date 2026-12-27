import type {MapView} from '../../../shared/render/map-view.ts';
import type {SceneLoadProgress} from '../../../shared/render/load-progress.ts';

/**
 * 3D 第一次打开、没有选中对象时，镜头斜俯视整关。还有房间模型在加载时，等这个视图的载入进度报告装完再框一次；
 * 作者在这之间已经动过镜头就不再管。
 */
export function frameWholeLevel(view: MapView, progress: SceneLoadProgress): void {
    view.frame();
    if (view.stats.loading <= 0) return;
    const at = view.camera.position.clone();
    const stop = progress.subscribe(() => {
        if (!view.renderer.domElement.isConnected || view.camera.position.distanceToSquared(at) > 1e-8) return stop();
        if (view.stats.loading > 0) return;
        stop();
        view.frame();
    });
}
