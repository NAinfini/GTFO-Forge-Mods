import {getPreferences, onPreferencesChange, previewFPS, previewPixelRatio} from '../lib/preferences.ts';
import {WebGLUnavailableError} from './webgl-error.ts';

// Render on demand, with a frame cap while moving. No timers remain when idle.
// `visible` lets a viewport that is mounted but hidden stop asking for frames.
export function createPreviewLoop(render: (now: number) => boolean, {visible = () => !document.hidden}: {visible?: () => boolean} = {}) {
    let pending: number | null = null,
        last = -Infinity,
        disposed = false;
    function invalidate() {
        if (!disposed && pending === null && visible()) pending = requestAnimationFrame(tick);
    }
    function tick(now: number) {
        pending = null;
        if (disposed || !visible()) {
            last = -Infinity;
            return;
        }
        if (now - last < 1000 / previewFPS() - 0.5) {
            invalidate();
            return;
        }
        last = now;
        // A frame that lands while the GPU context is lost is skipped; the viewport's `watchWebGLContext` restored
        // callback invalidates again once the context is back.
        try {
            if (render(now)) invalidate();
        } catch (error) {
            if (!(error instanceof WebGLUnavailableError)) throw error;
        }
    }
    return {
        invalidate,
        dispose() {
            disposed = true;
            if (pending !== null) cancelAnimationFrame(pending);
            pending = null;
        }
    };
}
export function bindPreviewPreferences(
    view: {renderer: {setPixelRatio(ratio: number): void}},
    controls: {rotateSpeed: number; zoomSpeed: number},
    draw: () => void
) {
    function apply() {
        const preferences = getPreferences();
        controls.rotateSpeed = preferences.rotateSpeed;
        controls.zoomSpeed = preferences.zoomSpeed;
        view.renderer.setPixelRatio(previewPixelRatio(devicePixelRatio, preferences));
        draw();
    }
    apply();
    return onPreferencesChange(apply);
}
