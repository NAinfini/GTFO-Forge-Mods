import * as THREE from 'three';

/** Editor overlays (frames, markers, name plates) are drawn without depth so they stay readable, which let every room's overlays show through every wall.
 *  This is the one place that fixes it for a scene, whoever created the overlay:
 *  - lines, meshes and points that ignore depth get a normal depth test, so a wall hides what is behind it;
 *  - sprites (name plates, marks) keep ignoring depth but are hidden while a ray from the camera to them hits an occluder, tested a few at a time
 *    and only when the camera, the scene or the keep-set moved, never per frame for the whole set.
 *  `userData.keepOnTop` on an object leaves it and its children alone (gizmo, selection frame); `keep(sprite)` names the sprites that stay visible
 *  behind walls (the selected and the hovered). */
export interface OverlayOcclusionOptions {
    scene: THREE.Object3D;
    camera: THREE.Camera;
    /** Nearest-first hits of the ray against the objects that hide overlays (room geometry). Only whether anything was hit is used. */
    blocked(ray: THREE.Raycaster): boolean;
    keep(sprite: THREE.Sprite): boolean;
}

const SCAN_INTERVAL = 250,
    TEST_INTERVAL = 80,
    TEST_BUDGET = 3,
    /** Sprites sit on or just above the thing they label; stop the ray short so that thing's own surface does not hide it. */
    MARGIN = 0.4;

export function createOverlayOcclusion({scene, camera, blocked, keep}: OverlayOcclusionOptions) {
    let sprites: THREE.Sprite[] = [],
        dirty = true,
        scannedAt = -Infinity,
        testedAt = -Infinity,
        cursor = 0,
        remaining = 0;
    const hidden = new WeakSet<THREE.Sprite>(),
        ray = new THREE.Raycaster(),
        position = new THREE.Vector3(),
        direction = new THREE.Vector3(),
        lastPosition = new THREE.Vector3(Infinity, 0, 0),
        lastRotation = new THREE.Quaternion();
    ray.firstHitOnly = true;

    function scan() {
        const found: THREE.Sprite[] = [],
            stack: THREE.Object3D[] = [scene];
        for (let node = stack.pop(); node; node = stack.pop()) {
            if (node.userData.keepOnTop) continue;
            if ((node as THREE.Sprite).isSprite) found.push(node as THREE.Sprite);
            else {
                const material = (node as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
                if (material) for (const each of Array.isArray(material) ? material : [material]) if (each.depthTest === false) each.depthTest = true;
            }
            for (const child of node.children) stack.push(child);
        }
        sprites = found;
        cursor = 0;
    }

    function test(sprite: THREE.Sprite) {
        if (!sprite.visible || keep(sprite)) {
            hidden.delete(sprite);
            return;
        }
        sprite.getWorldPosition(position);
        direction.subVectors(position, camera.position);
        const distance = direction.length();
        ray.set(camera.position, direction.divideScalar(distance || 1));
        ray.near = 0;
        ray.far = distance - MARGIN;
        if (ray.far > 0 && blocked(ray)) hidden.add(sprite);
        else hidden.delete(sprite);
    }

    return {
        /** The scene gained or lost objects. */
        markDirty() {
            dirty = true;
        },
        /** True while sprites still wait for a test, so the caller keeps drawing. */
        get busy() {
            return remaining > 0 || dirty;
        },
        /** Called once per drawn frame, after the camera and the selection are settled. */
        update(now: number) {
            if (dirty && now - scannedAt >= SCAN_INTERVAL) {
                scan();
                dirty = false;
                scannedAt = now;
                remaining = sprites.length;
            }
            if (!lastPosition.equals(camera.position) || !lastRotation.equals(camera.quaternion)) {
                lastPosition.copy(camera.position);
                lastRotation.copy(camera.quaternion);
                remaining = sprites.length;
            }
            if (remaining > 0 && now - testedAt >= TEST_INTERVAL) {
                testedAt = now;
                const started = performance.now();
                while (remaining > 0 && performance.now() - started < TEST_BUDGET) {
                    if (cursor >= sprites.length) cursor = 0;
                    test(sprites[cursor++]!);
                    remaining--;
                }
            }
            // Selection and hover change without a camera move; applying the keep-set is one flag per sprite.
            for (const sprite of sprites) {
                const shown = !hidden.has(sprite) || keep(sprite);
                if (shown !== sprite.layers.isEnabled(0)) sprite.layers.set(shown ? 0 : 1);
            }
        }
    };
}
