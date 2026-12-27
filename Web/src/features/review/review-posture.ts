import {Group, Matrix4, Object3D, Quaternion, Vector3} from 'three';
import {ActorRig} from '../../generated/rig/actor-rig.js';
import {defaultHumanPose, defaultHumanStructure, idleSamples} from '../../generated/rig/game-idle.js';
import {idleClips} from '../../forge/review-catalog.ts';

const parents = {
    hip: null,
    spine0: 'hip',
    spine1: 'spine0',
    spine2: 'spine1',
    neck: 'spine2',
    head: 'neck',
    leftShoulder: 'spine2',
    leftUpperArm: 'leftShoulder',
    leftLowerArm: 'leftUpperArm',
    leftHand: 'leftLowerArm',
    rightShoulder: 'spine2',
    rightUpperArm: 'rightShoulder',
    rightLowerArm: 'rightUpperArm',
    rightHand: 'rightLowerArm',
    leftUpperLeg: 'hip',
    leftLowerLeg: 'leftUpperLeg',
    leftFoot: 'leftLowerLeg',
    rightUpperLeg: 'hip',
    rightLowerLeg: 'rightUpperLeg',
    rightFoot: 'rightLowerLeg'
} as const;
type JointName = keyof typeof parents;

// Keeps the authored/native source posture used before a sampled action is loaded.
// Selectable inspection poses are data assets from the shared action library.
export class ReviewPosture {
    declare rig: ActorRig;
    private driver = new Group();
    private joints = new Map<string, {node: Object3D; position: Vector3; inverse: Matrix4; delta: Matrix4}>();
    private gameIdle: string | undefined;
    private rootQuaternion: Quaternion;

    constructor(
        private root: Group,
        modelId = ''
    ) {
        this.rootQuaternion = root.quaternion.clone();
        this.gameIdle = idleClips[modelId];
        this.rig = new ActorRig(root);
        const positions = new Map<string, Vector3>();
        for (const {bone, joint, rest} of this.rig.bones)
            if (!positions.has(joint) && !/_Roll/.test(bone.name)) positions.set(joint, new Vector3().setFromMatrixPosition(rest));
        for (const name of Object.keys(parents) as JointName[]) {
            if (!this.gameIdle && !positions.has(name)) continue;
            let ancestor: JointName | null = parents[name];
            while (ancestor && !this.joints.has(ancestor)) ancestor = parents[ancestor];
            const parent = (ancestor ? this.joints.get(ancestor)?.node : undefined) || this.driver,
                node = new Object3D();
            if (this.gameIdle) {
                node.position.copy(defaultHumanStructure[name]);
                node.quaternion.copy(defaultHumanPose[name]);
            } else {
                node.position.copy(positions.get(name)!);
                if (ancestor) node.position.sub(positions.get(ancestor)!);
            }
            parent.add(node);
            this.joints.set(name, {node, position: node.position.clone(), inverse: new Matrix4(), delta: new Matrix4()});
        }
        this.driver.updateMatrixWorld(true);
        for (const joint of this.joints.values()) joint.inverse.copy(joint.node.matrixWorld).invert();
    }

    apply() {
        this.root.quaternion.copy(this.rootQuaternion);
        for (const {node, position} of this.joints.values()) {
            node.position.copy(position);
            node.quaternion.identity();
        }
        if (this.gameIdle)
            for (const [name, {node}] of this.joints) {
                const sample = idleSamples[this.gameIdle]?.[name];
                if (!sample) continue;
                node.quaternion.copy(sample.rot);
                if (sample.pos) node.position.copy(sample.pos);
            }
        this.driver.updateMatrixWorld(true);
        for (const joint of this.joints.values()) joint.delta.multiplyMatrices(joint.node.matrixWorld, joint.inverse);
        this.rig.apply(name => this.joints.get(name)?.delta);
    }
}
