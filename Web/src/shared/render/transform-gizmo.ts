import {
    BoxGeometry,
    BufferGeometry,
    Camera,
    Color,
    CylinderGeometry,
    DoubleSide,
    Euler,
    Matrix4,
    Mesh,
    MeshBasicMaterial,
    type Object3D,
    PlaneGeometry,
    Quaternion,
    SphereGeometry,
    TorusGeometry,
    Vector3
} from 'three';
import {TransformControls} from 'three/addons/controls/TransformControls.js';

// The one move / rotate / scale handle of every 3D workshop. three.js ships a debugging gizmo: an arrow
// at both ends of every axis (the far one floats on its own on the opposite side of the object), three
// big half-transparent plane boxes, a grey diamond in the middle and a pure-yellow hover colour. Here the
// same controls keep their behaviour — picking, dragging, snapping, screen-constant size, drawn over the
// model — and only the handles are rebuilt: one shaft and one head per axis on its positive side, small
// plane squares in the corners between two axes, a dot in the middle for free movement, rings of even
// weight for rotation, and the site's amber for the handle under the pointer.

const AXIS = {X: 0xe5534b, Y: 0x57ab5a, Z: 0x4c8fe0} as const;
const NEUTRAL = 0xe8e6e3,
    HOVER = 0xf0b429,
    THREE_HOVER = 0xffff00;
/** |axis · view direction| above which an axis is hidden, and below which a plane square is. */
const AXIS_HIDE = 0.93,
    PLANE_HIDE = 0.35;

type Part = [geometry: BufferGeometry, material: MeshBasicMaterial, position?: readonly [number, number, number], rotation?: readonly [number, number, number]];

function surface(color: number, opacity = 1): MeshBasicMaterial {
    return new MeshBasicMaterial({color, opacity, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false, side: DoubleSide});
}
const hidden = () => {
    const material = surface(0xffffff, 0.15);
    material.visible = false;
    return material;
};

/** Replaces the handles of one mode with `parts`, baked the way TransformControls expects (name = axis, geometry in gizmo space). */
function rebuild(group: Object3D, parts: Record<string, readonly Part[]>) {
    for (const child of [...group.children]) {
        group.remove(child);
        const mesh = child as Mesh;
        mesh.geometry?.dispose();
    }
    const matrix = new Matrix4(),
        quaternion = new Quaternion(),
        one = new Vector3(1, 1, 1);
    for (const [name, list] of Object.entries(parts)) {
        for (const [geometry, material, position = [0, 0, 0], rotation = [0, 0, 0]] of list) {
            const baked = geometry.clone();
            baked.applyMatrix4(matrix.compose(new Vector3(...position), quaternion.setFromEuler(new Euler(...rotation)), one));
            const mesh = new Mesh(baked, material);
            mesh.name = name;
            mesh.renderOrder = Infinity;
            group.add(mesh);
        }
    }
}

const SHAFT_START = 0.07,
    SHAFT_END = 0.47,
    HEAD = 0.11,
    RADIUS = 0.011;
// Geometry built along +Y; the rotations below turn it onto +X and +Z.
const ON_X = [0, 0, -Math.PI / 2] as const,
    ON_Z = [Math.PI / 2, 0, 0] as const;
const shaft = (() => {
    const geometry = new CylinderGeometry(RADIUS, RADIUS, SHAFT_END - SHAFT_START, 10);
    geometry.translate(0, (SHAFT_START + SHAFT_END) / 2, 0);
    return geometry;
})();
const arrowHead = (() => {
    const geometry = new CylinderGeometry(0, 0.034, HEAD, 20);
    geometry.translate(0, SHAFT_END + HEAD / 2, 0);
    return geometry;
})();
const boxHead = (() => {
    const geometry = new BoxGeometry(0.06, 0.06, 0.06);
    geometry.translate(0, SHAFT_END + 0.03, 0);
    return geometry;
})();
const axisPicker = (() => {
    const geometry = new CylinderGeometry(0.07, 0.07, SHAFT_END + HEAD, 6);
    geometry.translate(0, (SHAFT_END + HEAD) / 2, 0);
    return geometry;
})();
const PLANE = 0.1,
    PLANE_AT = 0.17;
const plane = new PlaneGeometry(PLANE, PLANE),
    planePicker = new PlaneGeometry(PLANE * 1.5, PLANE * 1.5);
// The square between two axes, coloured by the axis it moves along neither of (the convention of every DCC tool).
const planes = (materials: Record<'XY' | 'YZ' | 'XZ', MeshBasicMaterial>): Record<string, Part[]> => ({
    XY: [[plane, materials.XY, [PLANE_AT, PLANE_AT, 0]]],
    YZ: [[plane, materials.YZ, [0, PLANE_AT, PLANE_AT], [0, Math.PI / 2, 0]]],
    XZ: [[plane, materials.XZ, [PLANE_AT, 0, PLANE_AT], [-Math.PI / 2, 0, 0]]]
});
const planePickers = (material: MeshBasicMaterial): Record<string, Part[]> => ({
    XY: [[planePicker, material, [PLANE_AT, PLANE_AT, 0]]],
    YZ: [[planePicker, material, [0, PLANE_AT, PLANE_AT], [0, Math.PI / 2, 0]]],
    XZ: [[planePicker, material, [PLANE_AT, 0, PLANE_AT], [-Math.PI / 2, 0, 0]]]
});
function arc(radius: number, share: number, tube: number) {
    const geometry = new TorusGeometry(radius, tube, 6, 96, share * Math.PI * 2);
    geometry.rotateY(Math.PI / 2);
    geometry.rotateX(Math.PI / 2);
    return geometry;
}

/**
 * TransformControls with the site's handles. `domElement` may be left out and assigned later, as with three's own constructor.
 * `flipX`: the preview draws the document's X negated (model, enemy and room workshops all do), so the X arrow would point
 * at the document's −X and dragging along it would lower the panel value. With `flipX` the X move/scale handles (and the
 * planes touching X) sit on the other side, so the arrow points at the document's +X. Dragging already follows the
 * pointer's projection on the axis, so snapping, undo and the write-back need no change.
 */
export function createTransformGizmo(camera: Camera, domElement?: HTMLElement, {flipX = false}: {flipX?: boolean} = {}): TransformControls {
    const transform = new TransformControls(camera, domElement);
    const gizmo = (
        transform as unknown as {
            _gizmo: {
                gizmo: Record<'translate' | 'rotate' | 'scale', Object3D>;
                picker: Record<'translate' | 'rotate' | 'scale', Object3D>;
                updateMatrixWorld: (force?: boolean) => void;
                mode: string;
            };
        }
    )._gizmo;
    const x = surface(AXIS.X),
        y = surface(AXIS.Y),
        z = surface(AXIS.Z);
    const planeMaterials = () => ({XY: surface(AXIS.Z, 0.45), YZ: surface(AXIS.X, 0.45), XZ: surface(AXIS.Y, 0.45)});
    const pick = hidden();

    rebuild(gizmo.gizmo.translate, {
        X: [
            [shaft, x, undefined, ON_X],
            [arrowHead, x, undefined, ON_X]
        ],
        Y: [
            [shaft, y],
            [arrowHead, y]
        ],
        Z: [
            [shaft, z, undefined, ON_Z],
            [arrowHead, z, undefined, ON_Z]
        ],
        XYZ: [[new SphereGeometry(0.034, 20, 12), surface(NEUTRAL, 0.9)]],
        ...planes(planeMaterials())
    });
    rebuild(gizmo.picker.translate, {
        X: [[axisPicker, pick, undefined, ON_X]],
        Y: [[axisPicker, pick]],
        Z: [[axisPicker, pick, undefined, ON_Z]],
        XYZ: [[new SphereGeometry(0.07, 12, 8), pick]],
        ...planePickers(pick)
    });
    rebuild(gizmo.gizmo.scale, {
        X: [
            [shaft, x, undefined, ON_X],
            [boxHead, x, undefined, ON_X]
        ],
        Y: [
            [shaft, y],
            [boxHead, y]
        ],
        Z: [
            [shaft, z, undefined, ON_Z],
            [boxHead, z, undefined, ON_Z]
        ],
        XYZ: [[new BoxGeometry(0.06, 0.06, 0.06), surface(NEUTRAL, 0.9)]],
        ...planes(planeMaterials())
    });
    rebuild(gizmo.picker.scale, {
        X: [[axisPicker, pick, undefined, ON_X]],
        Y: [[axisPicker, pick]],
        Z: [[axisPicker, pick, undefined, ON_Z]],
        XYZ: [[new BoxGeometry(0.12, 0.12, 0.12), pick]],
        ...planePickers(pick)
    });
    // Rotation keeps three's camera-facing half rings (the back halves would only cross the front ones),
    // at an even, readable weight; the outer ring turns about the view direction.
    rebuild(gizmo.gizmo.rotate, {
        XYZE: [[arc(0.5, 1, 0.004), surface(NEUTRAL, 0.25), undefined, [0, Math.PI / 2, 0]]],
        X: [[arc(0.5, 0.5, 0.012), x]],
        Y: [[arc(0.5, 0.5, 0.012), y, undefined, [0, 0, -Math.PI / 2]]],
        Z: [[arc(0.5, 0.5, 0.012), z, undefined, [0, Math.PI / 2, 0]]],
        E: [[arc(0.68, 1, 0.008), surface(NEUTRAL, 0.55), undefined, [0, Math.PI / 2, 0]]]
    });

    // three paints the handle under the pointer pure yellow; the site's amber reads as the same "this one".
    // It also keeps an axis until it points almost straight at the camera and a plane until it is almost
    // edge-on, which leaves a stub of an arrow under the centre dot and a plane square squashed into a bar;
    // both are hidden earlier here, the picking shapes with them so nothing invisible can be grabbed.
    const update = gizmo.updateMatrixWorld.bind(gizmo),
        hover = new Color(HOVER),
        direction = new Vector3(),
        identity = new Quaternion();
    const normals: Record<string, Vector3> = {
        X: new Vector3(1, 0, 0),
        Y: new Vector3(0, 1, 0),
        Z: new Vector3(0, 0, 1),
        YZ: new Vector3(1, 0, 0),
        XZ: new Vector3(0, 1, 0),
        XY: new Vector3(0, 0, 1)
    };
    gizmo.updateMatrixWorld = (force?: boolean) => {
        update(force);
        const mode = gizmo.mode as 'translate' | 'rotate' | 'scale',
            state = gizmo as unknown as {eye: Vector3; worldQuaternion: Quaternion; space: string; axis: string | null};
        if (mode !== 'rotate' && !state.axis) {
            const quaternion = mode === 'scale' || state.space === 'local' ? state.worldQuaternion : identity;
            for (const handle of [...gizmo.gizmo[mode].children, ...gizmo.picker[mode].children]) {
                const normal = normals[handle.name];
                if (!normal) continue;
                const facing = Math.abs(direction.copy(normal).applyQuaternion(quaternion).dot(state.eye));
                if (handle.name.length === 1 ? facing > AXIS_HIDE : facing < PLANE_HIDE) {
                    handle.visible = false;
                    handle.scale.setScalar(1e-10);
                    handle.updateMatrixWorld(true);
                }
            }
        }
        for (const handle of gizmo.gizmo[mode].children as Mesh[]) {
            const material = handle.material as MeshBasicMaterial;
            if (material.color.getHex() === THREE_HOVER) material.color.copy(hover);
        }
        // three rescales every handle on each update, so the flip is reapplied each time.
        if (flipX && mode !== 'rotate')
            for (const handle of [...gizmo.gizmo[mode].children, ...gizmo.picker[mode].children]) {
                if (handle.name.includes('X')) {
                    handle.scale.x *= -1;
                    handle.updateMatrixWorld(true);
                }
            }
    };
    return transform;
}
