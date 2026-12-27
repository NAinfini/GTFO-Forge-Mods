// 第三方人形动作（FBX、GLB、BVH）在浏览器里转成规范人形：three.js 的加载器读文件，混合器逐帧采样世界转动，再走和 Blender 工具同一份
// `toCanonical`（站姿不同的文件先把静止姿势对齐到规范人形）。认骨架先查同一张表（`animation-skeletons.json`），表外的命名按词和父子链认。
// 只存结果，不存原文件，也不做编辑。
import {AnimationMixer, Group, LoopOnce, Object3D, Quaternion, Vector3, type AnimationClip} from 'three';
import {BVHLoader} from 'three/addons/loaders/BVHLoader.js';
import {FBXLoader} from 'three/addons/loaders/FBXLoader.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {matchHumanBones} from '../../forge/animation-bone-match.ts';
import {standUp, toCanonical, type ExtractedAction} from '../../forge/animation-canonical.ts';
import skeletons from '../../forge/animation-skeletons.json';
import {HumanJoints, construct} from '../../generated/rig/animation-reference.js';
import {errorMessage} from '../../forge/json.ts';

export type AnimationSourceFailure = 'format' | 'unreadable' | 'no-clip' | 'skeleton';
export class AnimationSourceError extends Error {
    readonly code: AnimationSourceFailure;
    /** 骨架认不出时，离得最近的那种骨架缺的骨头。 */
    readonly missing: readonly string[];
    constructor(code: AnimationSourceFailure, missing: readonly string[] = [], detail = '') {
        super(detail || code);
        this.name = 'AnimationSourceError';
        this.code = code;
        this.missing = missing;
    }
}

export interface AnimationSource {
    root: Object3D;
    clips: AnimationClip[];
    bones: Map<string, Object3D>;
}

/** 转成规范人形后要的帧率：够看清动作，文件也小。 */
const outputFps = 30;
const fold = (name: string) =>
    name
        .replace(/[\s[\].:/]/g, '')
        .replace(/^mixamorig\d*/i, '')
        .toLowerCase();

function findBones(root: Object3D): Map<string, Object3D> {
    const nodes = new Map<string, Object3D>();
    root.traverse(node => {
        const key = fold(node.name);
        if (key && !nodes.has(key)) nodes.set(key, node);
    });
    // 手掌朝向要用的三根手指，表里有、文件里也有就带上。
    const palm = ['Index1', 'Middle1', 'Pinky1'].flatMap(finger => ['left' + finger, 'right' + finger]);
    for (const map of Object.values(skeletons) as Record<string, string>[]) {
        const body = HumanJoints.map(joint => [joint, map[joint]!] as const);
        if (body.some(([, bone]) => !nodes.has(fold(bone)))) continue;
        return new Map(
            [...body, ...palm.flatMap(joint => (map[joint] && nodes.has(fold(map[joint])) ? [[joint, map[joint]] as const] : []))].map(([joint, bone]) => [
                joint,
                nodes.get(fold(bone))!
            ])
        );
    }
    // 不在表里的命名：按词和父子链认。表里那些也都认得出，表只是省一次猜。
    const known = new Set(nodes.values()),
        hips = [...known].filter(node => node.children.length > 0 && !(node.parent && known.has(node.parent)));
    let closest: readonly string[] | null = null;
    for (const root of hips) {
        const {bones, missing} = matchHumanBones(root);
        if (!missing.length) return bones;
        if (!closest || missing.length < closest.length) closest = missing;
    }
    throw new AnimationSourceError('skeleton', closest ?? []);
}

async function load(fileName: string, buffer: ArrayBuffer): Promise<{root: Object3D; clips: AnimationClip[]}> {
    const extension = fileName.slice(fileName.lastIndexOf('.') + 1).toLowerCase();
    try {
        if (extension === 'fbx') {
            const root = new FBXLoader().parse(buffer, '');
            return {root, clips: root.animations};
        }
        if (extension === 'glb' || extension === 'gltf') {
            const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(buffer, '');
            return {root: gltf.scene, clips: gltf.animations};
        }
        if (extension === 'bvh') {
            // BVH 的轨道按 `.bones[名字]` 找骨头，混合器的根要带 `skeleton`。
            const parsed = new BVHLoader().parse(new TextDecoder().decode(buffer)),
                root = new Group();
            root.add(parsed.skeleton.bones[0]!);
            (root as unknown as {skeleton: unknown}).skeleton = parsed.skeleton;
            return {root, clips: [parsed.clip]};
        }
    } catch (error) {
        throw new AnimationSourceError('unreadable', [], errorMessage(error));
    }
    throw new AnimationSourceError('format');
}

/** 读文件：格式不对、读不开、里面没有动作、骨架认不出都在这里拒绝。 */
export async function readAnimationSource(fileName: string, buffer: ArrayBuffer): Promise<AnimationSource> {
    const {root, clips} = await load(fileName, buffer),
        usable = clips.filter(clip => clip.duration > 0 && clip.tracks.length > 0);
    if (!usable.length) throw new AnimationSourceError('no-clip');
    return {root, clips: usable, bones: findBones(root)};
}

const quaternion = (node: Object3D) => node.getWorldQuaternion(new Quaternion()).toArray() as number[];
const position = (node: Object3D) => node.getWorldPosition(new Vector3()).toArray() as number[];

function sample(source: AnimationSource, clip: AnimationClip): ExtractedAction {
    source.root.updateMatrixWorld(true);
    const joints = [...source.bones],
        bone = (joint: string) => source.bones.get(joint)!;
    // 还没播放时的姿势就是绑定姿势：`toCanonical` 用的是相对它的转动。
    const rest = Object.fromEntries(joints.map(([joint, node]) => [joint, {position: position(node), rotation: quaternion(node)}]));
    const mixer = new AnimationMixer(source.root),
        action = mixer.clipAction(clip);
    action.setLoop(LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();
    const count = Math.max(2, Math.ceil(clip.duration * outputFps) + 1),
        frames: ExtractedAction['frames'] = [];
    for (let frame = 0; frame < count; frame++) {
        mixer.setTime(Math.min(frame / outputFps, clip.duration));
        source.root.updateMatrixWorld(true);
        frames.push({
            hipPosition: position(bone('hip')),
            legs: [position(bone('leftUpperLeg')), position(bone('rightUpperLeg'))],
            hands: [position(bone('leftHand')), position(bone('rightHand'))],
            rotations: Object.fromEntries(joints.map(([joint, node]) => [joint, quaternion(node)]))
        });
    }
    action.stop();
    mixer.uncacheRoot(source.root);
    // 动捕转出来的文件常在最前面加一帧站姿，第二帧才是动作（一帧之内转过 1 弧度以上，人做不到）：这一帧不要，否则一开播就闪一下。
    if (
        frames.length > 2 &&
        joints.some(([joint]) => new Quaternion().fromArray(frames[0]!.rotations[joint]!).angleTo(new Quaternion().fromArray(frames[1]!.rotations[joint]!)) > 1)
    )
        frames.shift();
    return {key: clip.name, sourceFile: '', sourceSha256: '', sourceFps: outputFps, sourceDuration: clip.duration, outputFps, rest, frames};
}

/** 选中的片段转成规范关节（`createCustomAnimation` 再写成动作文件）。髋的水平位移去掉：动作原地播，位置归敌人自己的移动管。 */
export function convertAnimation(source: AnimationSource, clip: AnimationClip) {
    // 运行资源只要身体的 20 个关节，手指不算。
    const {clip: canonical} = toCanonical(
        standUp(sample(source, clip)),
        {HumanJoints, HumanFingerJoints: [], construct} as never,
        {positions: {}, rotations: {}},
        undefined,
        true
    );
    for (const frame of canonical.frames) {
        const hip = frame.joints.hip!;
        hip.pos = {x: 0, y: hip.pos.y, z: 0};
    }
    return canonical;
}
