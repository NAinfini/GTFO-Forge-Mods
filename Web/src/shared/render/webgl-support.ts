import * as THREE from 'three';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {WebGLUnavailableError} from './webgl-error.ts';
// Every scene a renderer draws is picked through bounding volume hierarchies.
import './scene-pick.ts';

/** Every WebGLRenderer in the site is built through this. Three.js throws a plain Error (or, on
 * some browsers, silently hands back a renderer with no usable context) when WebGL is disabled —
 * Chrome disables it for the rest of the session once too many contexts have been created. This
 * wraps construction so either failure becomes one typed, localized error instead of an uncaught
 * throw during page mount.
 *
 * Only import this module (rather than webgl-error.ts) from a call site that actually constructs
 * a renderer: it pulls in the 3D engine ('three') at module scope, which a lazily-loaded page must
 * not do from its own top-level imports (see Tests/Viewer/review-loading.test.ts). */
export function createWebGLRenderer(parameters?: THREE.WebGLRendererParameters, offscreen = false): THREE.WebGLRenderer {
    try {
        const renderer = new THREE.WebGLRenderer(parameters),
            context = renderer.getContext();
        if (!context) throw new Error('WebGL context unavailable');
        // The context is already lost before its `webglcontextlost` event reaches three, which until then
        // keeps drawing and throws on the first program it compiles. A frame on screen in that gap is skipped
        // (the next one draws once the context is back); a render whose pixels are read back (thumbnails,
        // screenshots, exports) throws instead, so a blank image is never taken for a result.
        const render = renderer.render.bind(renderer);
        renderer.render = (scene, camera) => {
            if (!context.isContextLost()) render(scene, camera);
            else if (offscreen) throw new WebGLUnavailableError();
        };
        return renderer;
    } catch (error) {
        throw new WebGLUnavailableError(error);
    }
}

/** The tone mapping every viewport shares: ACES with a per-view exposure. */
export function configureRenderer(renderer: THREE.WebGLRenderer, {exposure}: {exposure: number}): void {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = exposure;
}

/** The room look's environment map, baked on this renderer: vanilla materials are mostly dark metal, which lamps alone draw black.
 *  Bake again after a context loss; the caller owns the texture. */
export function bakeRoomEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
    const generator = new THREE.PMREMGenerator(renderer),
        texture = generator.fromScene(new RoomEnvironment(), 0.04).texture;
    generator.dispose();
    return texture;
}

/** For a read-back from a renderer that also draws on screen: throws when its context is lost, since the pixels would be blank. */
export function assertWebGLLive(renderer: THREE.WebGLRenderer): void {
    if (renderer.getContext().isContextLost()) throw new WebGLUnavailableError();
}
