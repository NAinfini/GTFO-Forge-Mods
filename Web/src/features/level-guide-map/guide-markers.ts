import * as THREE from 'three';

// 攻略 3D 的标记批量绘制：门口亮框与物件小球不再一个对象一次绘制。
// 门：按「层 × 亮度状态」各一个 InstancedMesh（颜色在每个实例上），步骤切换只重排实例；小球：每个任务层一个 InstancedMesh。

export type DoorMode = 'active' | 'normal' | 'dim';
type Role = 'solid' | 'ghost' | 'halo' | 'fill';
/** 原版门框有厚度：亮框贴在门框两面外侧（±FACE），不被门框自身的模型吃掉。 */
const FACE = 0.34;
/** 每层的基准亮度、绘制顺序和构成：实心框在看得见时是四边亮框，透出层被墙挡住时淡淡透出，光晕是外圈柔光，填充是门洞里一层薄光。 */
const roles: {role: Role; base: number; order: number; thick: number; faces: readonly number[]; additive: boolean}[] = [
    {role: 'solid', base: 1, order: 21, thick: 0.26, faces: [-FACE, FACE], additive: false},
    {role: 'ghost', base: 0.7, order: 20, thick: 0.2, faces: [0], additive: false},
    {role: 'halo', base: 0.32, order: 19, thick: 0.7, faces: [-FACE, FACE], additive: true},
    {role: 'fill', base: 0.14, order: 19, thick: 0, faces: [0], additive: true}
];
/** 当前步骤讲到的门加亮；这一步讲门时，其余门压暗，一眼看到要过的是哪扇。 */
const lit: Record<DoorMode, Record<Role, number>> = {
    active: {solid: 1, ghost: 2, halo: 2.6, fill: 2.2},
    normal: {solid: 1, ghost: 1, halo: 1, fill: 1},
    dim: {solid: 0.4, ghost: 0.5, halo: 0, fill: 0}
};
const modes = ['active', 'normal', 'dim'] as const;
const barsPerDoor = (role: Role) => (role === 'fill' ? 1 : role === 'ghost' ? 4 : 8);

export interface DoorMarkerSpec {
    id: string;
    address: string | undefined;
    matrix: THREE.Matrix4;
    width: number;
    height: number;
    color: THREE.Color;
    label: THREE.Sprite;
}
interface DoorEntry extends DoorMarkerSpec {
    mode: DoorMode;
}

/** 一扇门口的亮框：一圈四根条，局部坐标里门洞宽沿 x、高沿 y；整体跟随门的位姿与缩放。 */
function doorBars(spec: DoorMarkerSpec, role: (typeof roles)[number], each: (local: THREE.Matrix4) => void) {
    const {width, height} = spec,
        local = new THREE.Matrix4(),
        position = new THREE.Vector3(),
        scale = new THREE.Vector3();
    if (role.role === 'fill') {
        each(local.compose(position.set(0, height / 2, 0), new THREE.Quaternion(), scale.set(width, height, 1)));
        return;
    }
    for (const z of role.faces)
        for (const [x, y, w, h] of [
            [-width / 2, height / 2, role.thick, height + role.thick],
            [width / 2, height / 2, role.thick, height + role.thick],
            [0, height, width + role.thick, role.thick],
            [0, 0.04, width + role.thick, role.thick]
        ] as const)
            each(local.compose(position.set(x, y, z), new THREE.Quaternion(), scale.set(w, h, 0.05)));
}

export class GuideDoorMarkers {
    readonly group = new THREE.Group();
    private doors: DoorEntry[] = [];
    private meshes = new Map<string, THREE.InstancedMesh>();
    private box = new THREE.BoxGeometry(1, 1, 1);
    private plane = new THREE.PlaneGeometry(1, 1);
    private built = false;
    constructor() {
        this.group.name = 'guide-doors';
    }
    add(spec: DoorMarkerSpec) {
        this.doors.push({...spec, mode: 'normal'});
    }
    get entries(): readonly Readonly<DoorEntry>[] {
        return this.doors;
    }
    /** 每扇门按当前步骤、悬停与选中重新定档；有门换了档才重排实例。 */
    setModes(modeOf: (door: DoorMarkerSpec) => DoorMode): boolean {
        let changed = !this.built;
        for (const door of this.doors) {
            const mode = modeOf(door);
            if (door.mode !== mode) {
                door.mode = mode;
                changed = true;
            }
        }
        if (changed) this.rebuild();
        return changed;
    }
    private rebuild() {
        this.built = true;
        const world = new THREE.Matrix4();
        for (const role of roles)
            for (const mode of modes) {
                const opacity = Math.min(1, role.base * lit[mode][role.role]),
                    key = role.role + ':' + mode;
                let mesh = this.meshes.get(key);
                if (opacity <= 0) {
                    if (mesh) mesh.count = 0;
                    continue;
                }
                const capacity = Math.max(1, this.doors.length * barsPerDoor(role.role));
                if (!mesh) {
                    mesh = new THREE.InstancedMesh(
                        role.role === 'fill' ? this.plane : this.box,
                        new THREE.MeshBasicMaterial({
                            color: 0xffffff,
                            transparent: true,
                            opacity,
                            depthWrite: false,
                            depthTest: role.role !== 'ghost',
                            blending: role.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
                            side: role.role === 'fill' ? THREE.DoubleSide : THREE.FrontSide
                        }),
                        capacity
                    );
                    mesh.renderOrder = role.order;
                    mesh.userData.guideLayer = 'doors';
                    mesh.frustumCulled = false;
                    mesh.name = 'guide-door-' + key;
                    this.meshes.set(key, mesh);
                    this.group.add(mesh);
                }
                const addresses: string[] = [];
                let count = 0;
                for (const door of this.doors) {
                    if (door.mode !== mode) continue;
                    doorBars(door, role, local => {
                        mesh!.setMatrixAt(count, world.multiplyMatrices(door.matrix, local));
                        mesh!.setColorAt(count, door.color);
                        addresses.push(door.id);
                        count++;
                    });
                }
                mesh.count = count;
                mesh.userData.guideAddresses = addresses;
                mesh.instanceMatrix.needsUpdate = true;
                if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
            }
    }
    /** 一扇门的亮框包围盒，选中它时取景用。 */
    bounds(id: string): THREE.Box3 | null {
        const door = this.doors.find(entry => entry.id === id);
        if (!door) return null;
        return new THREE.Box3(
            new THREE.Vector3(-door.width / 2 - 0.35, -0.35, -FACE - 0.35),
            new THREE.Vector3(door.width / 2 + 0.35, door.height + 0.35, FACE + 0.35)
        ).applyMatrix4(door.matrix);
    }
}

export interface BallMarker {
    id: string;
    position: THREE.Vector3;
    radius: number;
    color: number;
}
/** 每个任务层的小球一个 InstancedMesh：单位球按各自半径缩放，颜色在实例上；点选从实例号查地址。 */
export function createBallMarkers(layer: string, balls: readonly BallMarker[]): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshBasicMaterial({color: 0xffffff, depthTest: false}), balls.length),
        matrix = new THREE.Matrix4(),
        color = new THREE.Color();
    balls.forEach((ball, index) => {
        mesh.setMatrixAt(index, matrix.compose(ball.position, new THREE.Quaternion(), new THREE.Vector3(ball.radius, ball.radius, ball.radius)));
        mesh.setColorAt(index, color.setHex(ball.color));
    });
    mesh.renderOrder = 20;
    mesh.frustumCulled = false;
    mesh.name = 'guide-balls-' + layer;
    mesh.userData.guideLayer = layer;
    mesh.userData.guideAddresses = balls.map(ball => ball.id);
    return mesh;
}
