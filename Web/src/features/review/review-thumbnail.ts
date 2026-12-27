import * as THREE from 'three';
import {modelLoader} from '../../shared/render/model-loader.ts';
import {makeView, dispose, inspectionAngle, inspectionElevation, prepareInspectionModel} from '../../shared/render/review-render.ts';
import {frame} from '../../shared/render/review-camera.ts';
import {familyId} from '../../forge/review-catalog.ts';
import {ReviewPosture} from './review-posture.ts';
import {SoftTentacles, cloneModelMaterials} from '../../generated/rig/soft-tentacles.js';
import {colorCharacterClothing} from '../../generated/rig/actor-colors.js';
import {sharedOffscreenRenderer} from '../../shared/render/offscreen-renderer.ts';
import {modelFile} from '../../forge/asset-paths.ts';
import type {ReviewModel} from '../../forge/review-catalog.ts';

// Used only during website preparation. Browsing the gallery never loads GLBs. The renderer (and
// the WebGL context it needs) is only created on the first actual thumbnail request, and it is
// the same offscreen context map-room-thumbnail.ts uses.
let cached: {view: ReturnType<typeof makeView>; loader: ReturnType<typeof modelLoader>} | null = null;
function ensureView() {
    if (!cached) {
        const view = makeView(320, 320, sharedOffscreenRenderer());
        view.renderer.setPixelRatio(1);
        cached = {view, loader: modelLoader(view.renderer)};
    }
    return cached;
}
export async function renderThumbnail(model: ReviewModel) {
    const {view, loader} = ensureView();
    const gltf = await loader.loadAsync('/' + modelFile(model.id) + '?v=' + model.revision);
    const root = gltf.scene;
    try {
        prepareInspectionModel(root, model);
        const {originals, materials} = cloneModelMaterials(root);
        originals.forEach(m => m.dispose());
        colorCharacterClothing(materials, model.actorId || model.id);
        new SoftTentacles(root).update(0);
        const defaultName = model.sourceAnimationDefault,
            clip = gltf.animations.find(clip => clip.name === (defaultName ? model.sourceAnimationPresets?.[defaultName] : undefined));
        if (clip) {
            const mixer = new THREE.AnimationMixer(root);
            mixer.clipAction(clip).play();
            mixer.update(0);
        } else new ReviewPosture(root, familyId(model)).apply();
        view.scene.add(root);
        frame(view, root, null, inspectionAngle(model), inspectionElevation(model));
        view.renderer.render(view.scene, view.camera);
        return view.renderer.domElement.toDataURL('image/webp', 0.86).split(',')[1];
    } finally {
        root.removeFromParent();
        dispose(root);
    }
}
