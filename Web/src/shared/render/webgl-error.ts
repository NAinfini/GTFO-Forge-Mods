import {t} from '../i18n/i18n.ts';
import type {WebGLRenderer} from 'three';

/** Thrown in place of whatever three.js (or the browser) reports when a WebGL context cannot be
 * created. One typed error lets every call site tell this apart from an unrelated failure (bad
 * asset, network, validation) without string-matching, and carries an already-localized message
 * so callers that just display `error.message` show the right copy for free.
 *
 * This lives apart from webgl-support.ts (which actually constructs a THREE.WebGLRenderer) so
 * pages that only need to catch/report the error, or listen for context loss, do not statically
 * pull the 3D engine into their own module graph the way `import "three"` would. */
export class WebGLUnavailableError extends Error {
    constructor(cause?: unknown) {
        super(t('webgl.unavailable'));
        this.name = 'WebGLUnavailableError';
        if (cause !== undefined) this.cause = cause;
    }
}

/** How long a dropped context may stay lost before the canvas gives up on it. */
const CONTEXT_RESTORE_GRACE_MS = 3000;

/** Every canvas follows its renderer through a GPU context loss (driver reset, the browser
 * reclaiming GPU memory, `WEBGL_lose_context`). Three.js asks the browser to restore the context
 * and, once it is back, rebuilds its own state and re-uploads every geometry, texture and render
 * target on the next draw; `restored` runs after that, so the caller only rebuilds GPU content it
 * baked itself (an environment map) and draws again. A context that stays lost longer than the
 * grace period is gone for good: `lost` runs once and the caller treats it like a failed creation.
 * Returns an unsubscribe function. */
export function watchWebGLContext(renderer: WebGLRenderer, {restored, lost}: {restored: () => void; lost: () => void}): () => void {
    const canvas = renderer.domElement;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
        clearTimeout(timer);
        timer = undefined;
        canvas.removeEventListener('webglcontextlost', handleLoss);
        canvas.removeEventListener('webglcontextrestored', handleRestore);
    };
    const handleLoss = (event: Event) => {
        event.preventDefault();
        clearTimeout(timer);
        timer = setTimeout(() => {
            stop();
            lost();
        }, CONTEXT_RESTORE_GRACE_MS);
    };
    const handleRestore = () => {
        if (timer === undefined) return;
        clearTimeout(timer);
        timer = undefined;
        restored();
    };
    canvas.addEventListener('webglcontextlost', handleLoss);
    canvas.addEventListener('webglcontextrestored', handleRestore);
    return stop;
}

/** Vanilla (non-React) pages share this to put the same localized, non-retrying notice inside a
 * viewport container in place of a broken canvas. */
export function showWebglNotice(container: HTMLElement, message = t('webgl.unavailable')): void {
    container.replaceChildren();
    const notice = document.createElement('p');
    notice.className = 'webgl-unavailable-notice';
    notice.setAttribute('role', 'status');
    notice.textContent = message;
    container.append(notice);
}
