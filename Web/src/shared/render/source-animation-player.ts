import {AnimationClip, AnimationMixer, Object3D, Matrix4, Quaternion, Vector3, type AnimationAction, type KeyframeTrack, type Object3DEventMap} from 'three';
import {GLTFLoader, type GLTF} from 'three/addons/loaders/GLTFLoader.js';
import {ActorRig} from '../../generated/rig/actor-rig.js';
import {HumanJoints, HumanFingerJoints, construct, type FingerRig, type RigQuaternion, type RigVector} from '../../generated/rig/animation-reference.js';
import {isRecord} from '../../forge/json.ts';

interface NativeBinding {
    node: Object3D;
    rest: Matrix4;
}

function finiteNumber(value: unknown, label: string): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw Error('Invalid ' + label);
    return value;
}

function rigVector(value: unknown, label: string): RigVector {
    if (!isRecord(value)) throw Error('Invalid ' + label);
    return {
        x: finiteNumber(value.x, label + '.x'),
        y: finiteNumber(value.y, label + '.y'),
        z: finiteNumber(value.z, label + '.z')
    };
}

function rigQuaternion(value: unknown, label: string): RigQuaternion {
    if (!isRecord(value)) throw Error('Invalid ' + label);
    return {
        ...rigVector(value, label),
        w: finiteNumber(value.w, label + '.w')
    };
}

function fingerRig(input: unknown): FingerRig | undefined {
    if (input === null || input === undefined) return undefined;
    if (!isRecord(input) || !isRecord(input.positions) || !isRecord(input.rotations)) {
        throw Error('Invalid player finger rig');
    }
    const positions: Record<string, RigVector> = {};
    const rotations: Record<string, RigQuaternion> = {};
    for (const joint of HumanFingerJoints) {
        positions[joint] = rigVector(input.positions[joint], 'finger position ' + joint);
        rotations[joint] = rigQuaternion(input.rotations[joint], 'finger rotation ' + joint);
    }
    return {joints: HumanFingerJoints, positions, rotations};
}

/** An action file (`animation-glb.ts`) as three reads it: the canonical skeleton's nodes and one clip. */
export const parseSourceAnimation = (bytes: ArrayBuffer): Promise<GLTF> => new GLTFLoader().parseAsync(bytes, '');

const canonicalJoints = new Set<string>([...HumanJoints, ...HumanFingerJoints]);
const trackNode = (track: KeyframeTrack) => track.name.slice(0, track.name.lastIndexOf('.'));
function onlyClip(file: GLTF): AnimationClip {
    if (file.animations.length !== 1) throw Error('An action file holds exactly one clip');
    return file.animations[0]!;
}

/**
 * Plays an action file on an actor. The clip drives a canonical skeleton through an AnimationMixer; every frame the
 * canonical joints' turns from their rest pose are laid over the actor's own bones (`ActorRig`). Tracks of the actor's
 * own nodes (a file that names its actor) play on the model itself through a second mixer.
 */
export class SourceAnimationPlayer {
    readonly root: Object3D<Object3DEventMap>;
    readonly actorId: string;
    readonly nodes: Object3D[] = [];
    readonly rig: ActorRig;
    readonly joints: string[];
    readonly driver: {joints: Record<string, Object3D>};
    readonly reference: Map<string, {position: Vector3; rotation: Quaternion; inverse: Matrix4; delta: Matrix4}>;
    private readonly mixer: AnimationMixer;
    private readonly nodeMixer: AnimationMixer;
    private actions: AnimationAction[] = [];
    private nativeBindings: NativeBinding[] = [];
    private humanoid = false;
    private duration = 0;

    constructor(root: Object3D<Object3DEventMap>, actorId: string, fingerRigInput: unknown = null) {
        this.root = root;
        this.actorId = actorId;
        root.traverse(node => this.nodes.push(node));
        this.rig = new ActorRig(root);
        const fingers = fingerRig(fingerRigInput);
        this.joints = [...HumanJoints, ...(fingers ? HumanFingerJoints : [])];
        this.driver = {
            joints: Object.fromEntries(
                this.joints.map(key => {
                    const node = new Object3D();
                    // The clip's tracks find their joint by this name.
                    node.name = key;
                    return [key, node];
                })
            )
        };
        construct(this.driver, fingers);
        this.driver.joints.hip.updateMatrixWorld(true);
        this.reference = new Map(
            this.joints.map(key => [
                key,
                {
                    position: this.driver.joints[key].position.clone(),
                    rotation: this.driver.joints[key].quaternion.clone(),
                    inverse: this.driver.joints[key].matrixWorld.clone().invert(),
                    delta: new Matrix4()
                }
            ])
        );
        this.mixer = new AnimationMixer(this.driver.joints.hip);
        this.nodeMixer = new AnimationMixer(root);
    }

    /**
     * Plays an action file. `base` is given for a clip the game only uses on some joints (a hand layer's fingers):
     * those joints come from the clip and every other joint holds the base clip's first keyframe.
     */
    setClip(file: GLTF, base?: GLTF): void {
        const clip = onlyClip(file);
        const humanoid = clip.tracks.filter(track => this.driver.joints[trackNode(track)]);
        if (base) {
            const driven = new Set(humanoid.map(trackNode));
            if (!driven.size || humanoid.some(track => !HumanFingerJoints.includes(trackNode(track)))) throw Error('Invalid layered clip');
            const held = onlyClip(base).tracks.filter(track => this.driver.joints[trackNode(track)] && !driven.has(trackNode(track)));
            if (!held.some(track => track.name === 'hip.position')) throw Error('Missing base pose');
            for (const track of held) {
                const first = track.clone();
                first.times = first.times.slice(0, 1);
                first.values = first.values.slice(0, track.getValueSize());
                humanoid.push(first);
            }
        }
        const native = clip.tracks.filter(track => !canonicalJoints.has(trackNode(track)));
        const bindings: NativeBinding[] = [];
        const nativeTracks: KeyframeTrack[] = [];
        if (native.length) {
            const actor = isRecord(file.asset.extras) && isRecord(file.asset.extras.forge) ? file.asset.extras.forge.actor : undefined;
            if (actor !== this.actorId) throw Error('Native transform actor mismatch');
            for (const track of native) {
                const source = file.scene.getObjectByName(trackNode(track));
                if (!source) throw Error('Unknown native transform node: ' + track.name);
                const parts: string[] = [];
                for (let current: Object3D | null = source; current && current !== file.scene; current = current.parent) parts.unshift(current.name);
                const path = parts.join('/');
                const matches = this.nodes.filter(node => {
                    const names: string[] = [];
                    for (let current: Object3D | null = node; current; current = current.parent) names.unshift(current.name);
                    return names.join('/').endsWith('/' + path);
                });
                if (matches.length !== 1) throw Error('Ambiguous native transform path: ' + path);
                const node = matches[0]!;
                const known = bindings.find(binding => binding.node === node) ?? this.nativeBindings.find(binding => binding.node === node);
                const rest = known?.rest ?? node.matrix.clone();
                source.updateMatrix();
                if (rest.elements.some((value, index) => Math.abs(value - source.matrix.elements[index]!) > 1e-5)) {
                    throw Error('Native transform rest basis differs: ' + path);
                }
                if (!bindings.some(binding => binding.node === node)) bindings.push({node, rest});
                const bound = track.clone();
                bound.name = node.uuid + track.name.slice(track.name.lastIndexOf('.'));
                nativeTracks.push(bound);
            }
        }
        this.mixer.stopAllAction();
        this.nodeMixer.stopAllAction();
        for (const action of this.actions) action.getMixer().uncacheClip(action.getClip());
        for (const key of this.joints) {
            const node = this.driver.joints[key]!,
                reference = this.requireReference(key);
            node.position.copy(reference.position);
            node.quaternion.copy(reference.rotation);
        }
        for (const {node, rest} of this.nativeBindings) {
            node.matrix.copy(rest);
            node.matrix.decompose(node.position, node.quaternion, node.scale);
        }
        this.nativeBindings = bindings;
        this.humanoid = humanoid.length > 0;
        this.duration = clip.duration;
        this.actions = [
            ...(humanoid.length ? [this.mixer.clipAction(new AnimationClip(clip.name, clip.duration, humanoid))] : []),
            ...(nativeTracks.length ? [this.nodeMixer.clipAction(new AnimationClip(clip.name, clip.duration, nativeTracks))] : [])
        ];
        for (const action of this.actions) action.play();
    }

    update(time: number, loop = true): void {
        if (!this.actions.length) return;
        const duration = this.duration;
        time = loop && duration > 0 ? ((time % duration) + duration) % duration : Math.max(0, Math.min(time, duration));
        // The stage owns the clock: each action is placed at the moment asked for and the mixers only evaluate it.
        for (const action of this.actions) action.time = time;
        if (this.humanoid) {
            this.mixer.update(0);
            this.driver.joints.hip.updateMatrixWorld(true);
            for (const joint of this.joints) {
                const reference = this.requireReference(joint);
                reference.delta.multiplyMatrices(this.driver.joints[joint].matrixWorld, reference.inverse);
            }
            this.rig.apply(joint => this.reference.get(joint)?.delta);
        }
        if (this.nativeBindings.length) {
            this.nodeMixer.update(0);
            for (const {node} of this.nativeBindings) node.updateMatrix();
        }
    }

    private requireReference(joint: string): {position: Vector3; rotation: Quaternion; inverse: Matrix4; delta: Matrix4} {
        const reference = this.reference.get(joint);
        if (!reference) throw Error('Animation driver is missing joint: ' + joint);
        return reference;
    }
}
