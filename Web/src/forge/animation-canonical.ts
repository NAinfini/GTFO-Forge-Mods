// One extracted action on the shared human rig: source world deltas applied to the canonical joints, root drift removed. The Blender
// tools (`Tools/Pixel/source-clips.ts`) and the site's browser converter (`Web/src/features/animation/animation-source.ts`) both call this.
import * as T from 'three';
import type {Object3D, Quaternion as Q, Vector3 as V} from 'three';

type Transform = {position: number[]; rotation: number[]};
/** One clip as extract_clips.py samples it (world rotations, hip / upper-leg / hand positions, bind pose; Y up, forward +Z). */
export interface ExtractedAction {
    key: string;
    sourceFile: string;
    sourceSha256: string;
    sourceFps: number;
    sourceDuration: number;
    outputFps: number;
    rest: Record<string, Transform>;
    frames: {hipPosition: number[]; legs: [number[], number[]]; hands: [number[], number[]]; rotations: Record<string, number[]>}[];
}
interface Reference {
    HumanJoints: readonly string[];
    HumanFingerJoints: readonly string[];
    construct(driver: {joints: Record<string, Object3D>}, fingers?: unknown): void;
}
type Vec = {x: number; y: number; z: number};
export interface CanonicalClip {
    rate: number;
    duration: number;
    frames: {joints: Record<string, {pos: Vec; rot: Vec & {w: number}}>}[];
}
/** Where the clip's body is in source world space, for placing a partner: per frame the source point that the sprite's fixed
 * ground anchor (the mean in-place hip) corresponds to and the hands; `turn` = the yaw (radians about +Y) that takes source space
 * into the sprite's direction-0 frame (the `faceAt` turn, 0 without one); `scale` = canonical metres per source unit. */
export interface Placement {
    scale: number;
    turn: number;
    anchor: V[];
    hands: [V, V][];
}

const armChildren = [
    ['leftUpperArm', 'leftLowerArm'],
    ['leftLowerArm', 'leftHand'],
    ['rightUpperArm', 'rightLowerArm'],
    ['rightLowerArm', 'rightHand']
] as const;
const up = new T.Vector3(0, 1, 0);
const v3 = (a: number[]) => new T.Vector3().fromArray(a);
/** Facing yaw (radians about +Y, 0 = +Z) from the upper legs: forward = (left - right) x up. */
const facing = (legs: [number[], number[]]) => {
    const f = v3(legs[0]).sub(v3(legs[1])).cross(up);
    return Math.atan2(f.x, f.z);
};

/** The joint each bone points at, the same as ForgeVisual `JointRetarget.Toward`; an end bone (foot, hand, head) takes its parent's line-up. */
const pointsAt: Record<string, string> = {
    hip: 'spine0',
    spine0: 'spine1',
    spine1: 'spine2',
    spine2: 'neck',
    neck: 'head',
    leftUpperLeg: 'leftLowerLeg',
    leftLowerLeg: 'leftFoot',
    rightUpperLeg: 'rightLowerLeg',
    rightLowerLeg: 'rightFoot',
    leftShoulder: 'leftUpperArm',
    leftUpperArm: 'leftLowerArm',
    leftLowerArm: 'leftHand',
    rightShoulder: 'rightUpperArm',
    rightUpperArm: 'rightLowerArm',
    rightLowerArm: 'rightHand'
};
/** The canonical palm at rest: wrist to middle knuckle and pinky to index knuckle (the right hand is the left mirrored), from the `rig` of `player-actions.json`.
 *  Here so a converter that has no finger joints still knows where the palm faces. */
const canonicalPalm = {
    left: {aim: [0.28011, -0.88607, 0.36934], row: [-0.23717, 0.17802, 0.95502]},
    right: {aim: [-0.28011, -0.88607, 0.36934], row: [0.23717, 0.17802, 0.95502]}
};
/** How much of a hand's turn about its forearm the forearm's own bone takes: its skin twists along its length, the wrist joint alone would pinch. */
const forearmTwistShare = 0.5;
const palmFrame = (aim: V, row: V) => {
    const x = row.clone().addScaledVector(aim, -row.dot(aim)).normalize();
    return new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(x, aim, x.clone().cross(aim)));
};

/** A skeleton stands in its file facing any way, even lying down when the file's up axis is not Y. This turns the whole action so that its rest pose stands
 * with +Y up and faces +Z (left leg on +X), which is what `toCanonical` measures from. */
export function standUp(source: ExtractedAction): ExtractedAction {
    const hip = v3(source.rest.hip.position),
        toHead = v3(source.rest.head.position).sub(hip);
    const axes = [
        [1, 0, 0],
        [-1, 0, 0],
        [0, 1, 0],
        [0, -1, 0],
        [0, 0, 1],
        [0, 0, -1]
    ].map(a => v3(a));
    const fileUp = axes.reduce((best, axis) => (axis.dot(toHead) > best.dot(toHead) ? axis : best));
    const upright = new T.Quaternion().setFromUnitVectors(fileUp, up);
    const legs = [source.rest.leftUpperLeg.position, source.rest.rightUpperLeg.position].map(p => v3(p).applyQuaternion(upright).toArray() as number[]) as [
        number[],
        number[]
    ];
    const turn = new T.Quaternion().setFromAxisAngle(up, -facing(legs)).multiply(upright);
    if (Math.abs(turn.w) > 1 - 1e-12) return source;
    const at = (p: number[]) => v3(p).applyQuaternion(turn).toArray() as number[];
    const spin = (q: number[]) => turn.clone().multiply(new T.Quaternion().fromArray(q)).toArray() as number[];
    return {
        ...source,
        rest: Object.fromEntries(Object.entries(source.rest).map(([joint, r]) => [joint, {position: at(r.position), rotation: spin(r.rotation)}])),
        frames: source.frames.map(frame => ({
            hipPosition: at(frame.hipPosition),
            legs: [at(frame.legs[0]), at(frame.legs[1])],
            hands: [at(frame.hands[0]), at(frame.hands[1])],
            rotations: Object.fromEntries(Object.entries(frame.rotations).map(([joint, q]) => [joint, spin(q)]))
        }))
    };
}

/** One extracted action -> canonical joint samples on the shared rig, root drift removed (in place). `faceAt` (seconds) turns the
 * whole clip so the body faces +Z at that moment. Without `lineUp` a joint's world turn from the source's rest is laid straight on the canonical rest, so a
 * limb that rests differently is off by that difference on every frame (the caller lines the arms up itself, `retargetExternalAction`). With `lineUp` each
 * bone first swings from the canonical rest direction onto the source's and each hand onto the source's palm, so every bone points where the source's points,
 * whatever pose the source rests in (T, A or anything between). */
export function toCanonical(
    source: ExtractedAction,
    reference: Reference,
    rig: Record<string, unknown>,
    faceAt?: number,
    lineUp = false
): {clip: CanonicalClip; armRest: Record<(typeof armChildren)[number][0], Vec>; placement: Placement} {
    const joints = [...reference.HumanJoints, ...reference.HumanFingerJoints];
    const driver = {
        joints: Object.fromEntries(
            joints.map(name => {
                const node = new T.Object3D();
                node.name = name;
                return [name, node];
            })
        )
    };
    reference.construct(driver, {...rig, joints: reference.HumanFingerJoints});
    driver.joints.hip.updateMatrixWorld(true);
    const keyByNode = new Map(Object.entries(driver.joints).map(([key, node]) => [node, key]));
    const ref = new Map(
        joints.map(key => {
            const node = driver.joints[key];
            return [
                key,
                {position: node.position.clone(), world: node.getWorldQuaternion(new T.Quaternion()), parent: keyByNode.get(node.parent as Object3D) ?? null}
            ];
        })
    );
    const targetHip = driver.joints.hip.position.clone();
    const targetLeg =
        targetHip.y - (driver.joints.leftFoot.getWorldPosition(new T.Vector3()).y + driver.joints.rightFoot.getWorldPosition(new T.Vector3()).y) / 2;
    const body = reference.HumanJoints;
    if (source.frames.length < 2 || body.some(j => !source.rest[j] || source.frames.some(f => !f.rotations[j])))
        throw new Error(`${source.key}: incomplete body joint set`);
    const sourceHip = v3(source.rest.hip.position);
    const sourceLeg = sourceHip.y - (source.rest.leftFoot.position[1] + source.rest.rightFoot.position[1]) / 2;
    if (!(sourceLeg > 1e-3)) throw new Error(`${source.key}: invalid source scale`);
    const scale = targetLeg / sourceLeg,
        n = source.frames.length;
    const turnYaw = faceAt === undefined ? 0 : -facing(source.frames[Math.min(n - 1, Math.max(0, Math.round(faceAt * source.outputFps)))].legs);
    const turn = new T.Quaternion().setFromAxisAngle(up, turnYaw);
    const moves = source.frames.map(f => v3(f.hipPosition).sub(sourceHip).applyQuaternion(turn));
    const first = moves[0],
        last = moves[n - 1];
    const drift = (i: number) => {
        const p = i / (n - 1);
        return new T.Vector3(first.x + (last.x - first.x) * p, 0, first.z + (last.z - first.z) * p);
    };
    const inPlace = moves.map((m, i) => m.clone().sub(drift(i)));
    const mean = inPlace.reduce((s, m) => s.add(m), new T.Vector3()).multiplyScalar(1 / n);
    const unturn = turn.clone().invert();
    const placement: Placement = {
        scale,
        turn: turnYaw,
        anchor: source.frames.map((f, i) => {
            const o = inPlace[i].clone().sub(mean).applyQuaternion(unturn);
            return v3(f.hipPosition).sub(o).setY(0);
        }),
        hands: source.frames.map(f => [v3(f.hands[0]), v3(f.hands[1])])
    };
    // What each joint's rest swings by to stand where the source's rests. Joints are parent first, so a parent's is there for an end bone.
    const lineUps = new Map<string, Q>();
    const handOf = (joint: string) => (joint === 'leftHand' ? 'left' : joint === 'rightHand' ? 'right' : undefined);
    if (lineUp)
        for (const joint of joints) {
            const to = pointsAt[joint],
                parent = ref.get(joint)!.parent,
                side = handOf(joint);
            if (side) {
                const fore = side + 'LowerArm',
                    r = source.rest,
                    palm = canonicalPalm[side];
                // A source without finger bones stands palm down in its T-pose, so its knuckle row runs forward: true of the arm's own rest too when it rests lower.
                const aim = r[side + 'Middle1'] ? v3(r[side + 'Middle1'].position).sub(v3(r[joint].position)) : v3(r[joint].position).sub(v3(r[fore].position));
                const row =
                    r[side + 'Index1'] && r[side + 'Pinky1'] ? v3(r[side + 'Index1'].position).sub(v3(r[side + 'Pinky1'].position)) : new T.Vector3(0, 0, 1);
                lineUps.set(joint, palmFrame(aim.normalize(), row).multiply(palmFrame(v3(palm.aim).normalize(), v3(palm.row)).invert()));
                continue;
            }
            const own = to && source.rest[joint] && source.rest[to] ? v3(source.rest[to].position).sub(v3(source.rest[joint].position)) : undefined;
            // Two joints on one source bone (a source with fewer spine bones) have no direction between them: the joint goes with its parent.
            if (own && own.lengthSq() > 1e-10) {
                const canonical = driver.joints[to].getWorldPosition(new T.Vector3()).sub(driver.joints[joint].getWorldPosition(new T.Vector3())).normalize();
                lineUps.set(joint, new T.Quaternion().setFromUnitVectors(canonical, own.normalize()));
            } else lineUps.set(joint, parent ? lineUps.get(parent)!.clone() : new T.Quaternion());
        }
    const prior = new Map<string, Q>();
    const q = (v: Q) => ({x: v.x, y: v.y, z: v.z, w: v.w});
    const frames = source.frames.map((sample, index) => {
        const world = new Map<string, Q>(),
            out: CanonicalClip['frames'][number]['joints'] = {};
        for (const joint of joints) {
            const parent = ref.get(joint)!.parent;
            let desired: Q;
            if (sample.rotations[joint] && source.rest[joint]) {
                const rest = new T.Quaternion().fromArray(source.rest[joint].rotation),
                    animated = turn.clone().multiply(new T.Quaternion().fromArray(sample.rotations[joint]));
                desired = animated.multiply(rest.invert());
                const swing = lineUps.get(joint);
                if (swing) desired.multiply(swing);
                desired.multiply(ref.get(joint)!.world).normalize();
            } else {
                // joint the source lacks: keep its reference rotation relative to its parent
                const refLocal = parent ? ref.get(parent)!.world.clone().invert().multiply(ref.get(joint)!.world) : ref.get(joint)!.world.clone();
                desired = parent ? world.get(parent)!.clone().multiply(refLocal) : refLocal;
            }
            // The hand's turn about the forearm: part of it goes into the forearm's own bone, whose skin twists along its length.
            const side = lineUp ? handOf(joint) : undefined;
            if (side) {
                const fore = side + 'LowerArm',
                    foreRest = ref.get(fore)!.world,
                    handRest = ref.get(joint)!.world;
                const axis = driver.joints[joint].getWorldPosition(new T.Vector3()).sub(driver.joints[fore].getWorldPosition(new T.Vector3())).normalize();
                const foreTurn = world.get(fore)!.clone().multiply(foreRest.clone().invert());
                const relative = foreTurn.clone().invert().multiply(desired.clone().multiply(handRest.clone().invert()));
                const along = axis.x * relative.x + axis.y * relative.y + axis.z * relative.z;
                const twist = new T.Quaternion(axis.x * along, axis.y * along, axis.z * along, relative.w).normalize();
                const twisted = foreTurn.multiply(new T.Quaternion().slerp(twist, forearmTwistShare)).multiply(foreRest).normalize();
                world.set(fore, twisted);
                const above = world.get(ref.get(fore)!.parent!)!.clone().invert().multiply(twisted);
                const last = prior.get(fore);
                if (last && last.dot(above) < 0) above.set(-above.x, -above.y, -above.z, -above.w);
                prior.set(fore, above.clone());
                out[fore] = {pos: out[fore].pos, rot: q(above)};
            }
            world.set(joint, desired);
            const local = parent ? world.get(parent)!.clone().invert().multiply(desired) : desired.clone();
            const previous = prior.get(joint);
            if (previous && previous.dot(local) < 0) local.set(-local.x, -local.y, -local.z, -local.w);
            prior.set(joint, local.clone());
            const p = joint === 'hip' ? targetHip.clone().add(inPlace[index].clone().multiplyScalar(scale)) : ref.get(joint)!.position;
            out[joint] = {pos: {x: p.x, y: p.y, z: p.z}, rot: q(local)};
        }
        return {joints: out};
    });
    const armRest = Object.fromEntries(
        armChildren.map(([joint, child]) => {
            const d = v3(source.rest[child].position).sub(v3(source.rest[joint].position)).normalize();
            return [joint, {x: d.x, y: d.y, z: d.z}];
        })
    ) as Record<(typeof armChildren)[number][0], Vec>;
    return {clip: {rate: 1 / source.outputFps, duration: (n - 1) / source.outputFps, frames}, armRest, placement};
}
