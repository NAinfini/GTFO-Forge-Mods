import {Color, UnsignedByteType, Vector2, WebGLRenderTarget, type Camera, type Scene, type WebGLRenderer} from 'three';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import type {ModelPartAppearance} from '../../forge/composed-model.ts';

export const modelLookGlows = (look: ModelPartAppearance | undefined): boolean =>
    !!look?.glow && look.glow.brightness > 0 && look.glow.color.some(channel => channel > 0);

/** One Bloom chain shared by every model-authoring view; it is allocated only when a part glows. */
export function createModelGlowRenderer(renderer: WebGLRenderer, scene: Scene) {
    let composer: EffectComposer | undefined,
        renderPass: RenderPass | undefined,
        outputPass: OutputPass | undefined,
        size = '';
    const install = (camera: Camera) => {
        if (composer) return;
        composer = new EffectComposer(renderer);
        renderPass = new RenderPass(scene, camera);
        outputPass = new OutputPass();
        composer.addPass(renderPass);
        composer.addPass(new UnrealBloomPass(new Vector2(1, 1), 0.85, 0.45, 0.85));
        composer.addPass(outputPass);
    };
    const resize = (width: number, height: number, pixelRatio: number) => {
        const next = `${width}x${height}@${pixelRatio}`;
        if (next === size) return;
        size = next;
        composer!.setPixelRatio(pixelRatio);
        composer!.setSize(width, height);
    };
    return {
        render(camera: Camera, enabled: boolean) {
            if (!enabled) {
                renderer.render(scene, camera);
                return;
            }
            install(camera);
            renderPass!.camera = camera;
            resize(Math.max(1, renderer.domElement.clientWidth), Math.max(1, renderer.domElement.clientHeight), renderer.getPixelRatio());
            composer!.render();
        },
        /** Keep HDR through Bloom, then convert once into a byte target for the work-picture readback. */
        capture(camera: Camera, width: number, height: number, pixels: Uint8Array) {
            install(camera);
            const priorCamera = renderPass!.camera,
                live = composer!.renderToScreen,
                enabled = outputPass!.enabled,
                toScreen = outputPass!.renderToScreen;
            const target = renderer.getRenderTarget(),
                cube = renderer.getActiveCubeFace(),
                mipmap = renderer.getActiveMipmapLevel();
            const autoClear = renderer.autoClear,
                clearColor = renderer.getClearColor(new Color()),
                clearAlpha = renderer.getClearAlpha();
            const output = new WebGLRenderTarget(width, height, {type: UnsignedByteType, depthBuffer: false});
            renderPass!.camera = camera;
            try {
                composer!.renderToScreen = false;
                outputPass!.enabled = false;
                resize(width, height, 1);
                composer!.render();
                outputPass!.renderToScreen = false;
                outputPass!.render(renderer, output, composer!.readBuffer, 0, false);
                renderer.readRenderTargetPixels(output, 0, 0, width, height, pixels);
            } finally {
                renderer.setRenderTarget(target, cube, mipmap);
                renderer.setClearColor(clearColor, clearAlpha);
                renderer.autoClear = autoClear;
                renderPass!.camera = priorCamera;
                composer!.renderToScreen = live;
                outputPass!.enabled = enabled;
                outputPass!.renderToScreen = toScreen;
                output.dispose();
                size = '';
            }
        },
        dispose() {
            if (!composer) return;
            for (const pass of composer.passes) pass.dispose();
            composer.dispose();
            composer = undefined;
            renderPass = undefined;
            outputPass = undefined;
            size = '';
        }
    };
}
