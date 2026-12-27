import * as THREE from 'three';
import {createWebGLRenderer} from './webgl-support.ts';

// One offscreen WebGL context generates every room and review thumbnail: each caller resizes it
// to its own output dimensions before rendering, so batch-rendering hundreds of thumbnails never
// opens a second context (and never runs at import time — only once a thumbnail is requested).
let renderer: THREE.WebGLRenderer | null = null;
export function sharedOffscreenRenderer(): THREE.WebGLRenderer {
    return (renderer ??= createWebGLRenderer({antialias: true, preserveDrawingBuffer: true}, true));
}
