// Loaded only after selecting a model; the catalogue needs no 3D runtime.
export * as THREE from 'three';
export {modelLoader} from '../../shared/render/model-loader.ts';
export {ViewportCamera} from '../../shared/render/viewport-camera.ts';
export {frame, frameBox, updateClipping} from '../../shared/render/review-camera.ts';
export {ReviewPosture} from './review-posture.ts';
export {SoftTentacles, cloneModelMaterials} from '../../generated/rig/soft-tentacles.js';
export {colorCharacterClothing} from '../../generated/rig/actor-colors.js';
export {
    makeView,
    dispose,
    loadedTextureStats,
    inspectionAngle,
    inspectionElevation,
    modelFacingAngle,
    prepareInspectionModel
} from '../../shared/render/review-render.ts';
export {SourceAnimationPlayer, parseSourceAnimation} from '../../shared/render/source-animation-player.ts';
