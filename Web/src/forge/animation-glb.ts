// Forge 的人形动作文件：标准 glTF 2.0 二进制（`.glb`），只有规范人形骨架的具名节点和一段 animation，没有网格、蒙皮、材质和任何扩展。
// 网站动作库、社区动作和离线工具都只写、只读这一种文件；写只经 `encodeAnimationGlb`，严格读取（也就是校验）只经 `decodeAnimationGlb`。
// 网站播放直接把文件交给 three 的 GLTFLoader 和 AnimationMixer（`source-animation-player.ts`），这里不依赖 three。
//
// 文件里有什么：
// - 节点：一棵以 `hip` 为根的规范骨架，20 个身体关节必有；带手指轨道的文件再带全部 30 个手指节点。节点的 TRS 是规范静止姿势。
// - 动画：恰好一段。`hip` 带 translation 和 rotation，其余关节只带 rotation；手部层文件只带它驱动的手指的 rotation。
// - 时间：关键帧时刻就是采样器的输入访问器（秒，从 0 起严格递增），时长是最后一个时刻；人形通道共用一个输入访问器。
// - 敌人自己的节点（Snatcher 的鳍）：`asset.extras.forge.actor` 写模型家族，场景里第二棵树按模型里的节点路径逐级同名，
//   被驱动的节点带静止 TRS，可带 translation、rotation、scale 三种通道，共用另一个输入访问器。
// - 数据：全部 float32，线性插值，一个 BIN 块；不用任何压缩扩展（线上传输靠 HTTP 的 Brotli）。
import {HumanFingerJoints, HumanJoints, construct} from '../generated/rig/animation-reference.js';
import {isRecord, isFiniteNumber} from './json.ts';

export const animationBodyJoints: readonly string[] = HumanJoints;
export const animationFingerJoints: readonly string[] = HumanFingerJoints;

type Vec = {x: number; y: number; z: number};
type Quat = Vec & {w: number};
/** 手指的规范静止姿势（`player-actions.json` 的 `rig`）。 */
export interface AnimationFingerRest {
    positions: Readonly<Record<string, Vec>>;
    rotations: Readonly<Record<string, Quat>>;
}
export interface HumanoidTracks {
    /** 关键帧时刻（秒）。 */
    times: Float32Array;
    /** 髋的位置，每个关键帧 3 个数；手部层没有。 */
    hip?: Float32Array;
    /** 关节名到转动（相对父关节），每个关键帧 4 个数（x y z w）。 */
    rotations: Record<string, Float32Array>;
    /** 文件带手指节点时它们的静止姿势。 */
    fingers?: AnimationFingerRest;
}
export interface ActorTrack {
    /** 模型里的节点路径，逐级用 `/` 分开。 */
    path: string;
    rest: {translation: number[]; rotation: number[]; scale: number[]};
    translation?: Float32Array;
    rotation?: Float32Array;
    scale?: Float32Array;
}
export interface ActorTracks {
    actor: string;
    times: Float32Array;
    tracks: ActorTrack[];
}
export interface AnimationFile {
    name: string;
    humanoid: HumanoidTracks;
    actor?: ActorTracks;
}

export class AnimationGlbError extends Error {
    constructor(detail: string) {
        super('Invalid animation file: ' + detail);
        this.name = 'AnimationGlbError';
    }
}
function need(ok: unknown, detail: string): asserts ok {
    if (!ok) throw new AnimationGlbError(detail);
}

interface RestJoint {
    name: string;
    parent: string | null;
    children: string[];
    translation: number[];
    rotation: number[];
}
/** 规范骨架的父子关系和静止姿势，取自生成的 `construct`（不另抄一份表）。 */
export function humanoidRest(fingers?: AnimationFingerRest): RestJoint[] {
    const names = [...HumanJoints, ...(fingers ? HumanFingerJoints : [])];
    interface Stub {
        name: string;
        parent: string | null;
        children: string[];
        position: Vec & {copy(v: Vec): void};
        quaternion: Quat & {copy(q: Quat): void};
        add(...children: Stub[]): void;
    }
    const stub = (name: string) => {
        const node: Stub = {
            name,
            parent: null as string | null,
            children: [] as string[],
            position: {x: 0, y: 0, z: 0, copy: (v: Vec) => void Object.assign(node.position, {x: v.x, y: v.y, z: v.z})},
            quaternion: {x: 0, y: 0, z: 0, w: 1, copy: (q: Quat) => void Object.assign(node.quaternion, {x: q.x, y: q.y, z: q.z, w: q.w})},
            add: (...children: Stub[]) => {
                for (const child of children) {
                    child.parent = name;
                    node.children.push(child.name);
                }
            }
        };
        return node;
    };
    const joints = Object.fromEntries(names.map(name => [name, stub(name)]));
    if (fingers) for (const joint of HumanFingerJoints) need(fingers.positions[joint] && fingers.rotations[joint], 'finger rest lacks ' + joint);
    construct({joints} as never, fingers ? {joints: HumanFingerJoints, ...fingers} : undefined);
    return names.map(name => {
        const {parent, children, position: p, quaternion: q} = joints[name]!;
        return {name, parent, children, translation: [p.x, p.y, p.z], rotation: [q.x, q.y, q.z, q.w]};
    });
}

/** 人形轨道逐关键帧的关节表：工具和转换在内存里用的形状（不是文件格式），时刻另看 `times`。 */
export function humanoidFrames(tracks: HumanoidTracks): {joints: Record<string, {pos?: Vec; rot: Quat}>}[] {
    const {hip, rotations} = tracks;
    return Array.from(tracks.times, (_, key) => ({
        joints: Object.fromEntries(
            Object.entries(rotations).map(([joint, r]) => [
                joint,
                {
                    ...(joint === 'hip' && hip ? {pos: {x: hip[key * 3]!, y: hip[key * 3 + 1]!, z: hip[key * 3 + 2]!}} : {}),
                    rot: {x: r[key * 4]!, y: r[key * 4 + 1]!, z: r[key * 4 + 2]!, w: r[key * 4 + 3]!}
                }
            ])
        )
    }));
}
/** 关键帧等间隔时的帧间隔（秒）；不等间隔或只有一帧时没有。 */
export function uniformRate(times: Float32Array): number | undefined {
    if (times.length < 2) return undefined;
    const rate = times[1]!;
    for (let key = 2; key < times.length; key++) if (Math.abs(times[key]! - key * rate) > 1e-4 * rate * key + 1e-6) return undefined;
    return rate;
}
/** 逐帧关节表写成人形轨道，帧间隔固定：`humanoidFrames` 的反向。只带 `joints` 里列的关节；髋带位置。 */
export function humanoidTracks(
    frames: readonly {joints: Record<string, {pos?: Vec; rot: Quat}>}[],
    rate: number,
    joints: readonly string[],
    fingers?: AnimationFingerRest
): HumanoidTracks {
    const rotations: Record<string, Float32Array> = {};
    for (const joint of joints) {
        const values = new Float32Array(frames.length * 4);
        frames.forEach((frame, key) => {
            const q = frame.joints[joint]?.rot;
            need(q, 'frame ' + key + ' lacks ' + joint);
            values.set([q.x, q.y, q.z, q.w], key * 4);
        });
        rotations[joint] = values;
    }
    const tracks: HumanoidTracks = {times: Float32Array.from(frames, (_, key) => key * rate), rotations};
    if (joints.includes('hip')) {
        tracks.hip = new Float32Array(frames.length * 3);
        frames.forEach((frame, key) => {
            const p = frame.joints.hip?.pos;
            need(p, 'frame ' + key + ' lacks the hip position');
            tracks.hip!.set([p.x, p.y, p.z], key * 3);
        });
    }
    if (fingers && joints.some(joint => HumanFingerJoints.includes(joint))) tracks.fingers = fingers;
    return tracks;
}

const FLOAT = 5126;
const identity = {translation: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1]};
const same = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((value, index) => value === b[index]);

/** 写一个动作文件。同样的输入得到逐字节相同的文件。 */
export function encodeAnimationGlb(animation: AnimationFile): Uint8Array<ArrayBuffer> {
    const {humanoid, actor} = animation;
    const rest = humanoidRest(humanoid.fingers);
    const index = new Map(rest.map((joint, at) => [joint.name, at]));
    const nodes: Record<string, unknown>[] = rest.map(joint => ({
        name: joint.name,
        ...(joint.children.length ? {children: joint.children.map(child => index.get(child)!)} : {}),
        translation: joint.translation,
        rotation: joint.rotation
    }));
    const roots = [0];
    const chunks: Float32Array[] = [];
    const accessors: Record<string, unknown>[] = [];
    let offset = 0;
    const accessor = (values: Float32Array, type: 'SCALAR' | 'VEC3' | 'VEC4', keys: number, bufferView: number, bounds = false) => {
        const size = type === 'SCALAR' ? 1 : type === 'VEC3' ? 3 : 4;
        need(values.length === keys * size && values.every(Number.isFinite), 'track does not fill its keyframes');
        accessors.push({
            bufferView,
            ...(bufferView === 1 ? {byteOffset: offset} : {}),
            componentType: FLOAT,
            count: keys,
            type,
            ...(bounds ? {min: [values[0]], max: [values[values.length - 1]]} : {})
        });
        if (bufferView === 1) {
            chunks.push(values);
            offset += values.byteLength;
        }
        return accessors.length - 1;
    };
    const samplers: {input: number; output: number}[] = [];
    const channels: {sampler: number; target: {node: number; path: string}}[] = [];
    const channel = (input: number, node: number, path: string, values: Float32Array, keys: number) => {
        samplers.push({input, output: accessor(values, path === 'rotation' ? 'VEC4' : 'VEC3', keys, 1)});
        channels.push({sampler: samplers.length - 1, target: {node, path}});
    };
    // bufferView 0 holds the keyframe times (the humanoid's, then the actor's); bufferView 1 every output track.
    const times = [humanoid.times, ...(actor ? [actor.times] : [])];
    const humanoidInput = accessor(humanoid.times, 'SCALAR', humanoid.times.length, 0, true);
    if (humanoid.hip) channel(humanoidInput, 0, 'translation', humanoid.hip, humanoid.times.length);
    for (const joint of rest) {
        const values = humanoid.rotations[joint.name];
        if (values) channel(humanoidInput, index.get(joint.name)!, 'rotation', values, humanoid.times.length);
    }
    need(
        Object.keys(humanoid.rotations).every(joint => index.has(joint)),
        'unknown joint'
    );
    if (actor) {
        const input = accessor(actor.times, 'SCALAR', actor.times.length, 0, true);
        accessors[input]!.byteOffset = humanoid.times.byteLength;
        const byPath = new Map<string, number>();
        const nodeAt = (path: string): number => {
            const known = byPath.get(path);
            if (known !== undefined) return known;
            // A parent is written before its children, so a child's index is always the larger one.
            const split = path.lastIndexOf('/'),
                parent = split < 0 ? undefined : nodes[nodeAt(path.slice(0, split))]!;
            nodes.push({name: path.slice(split + 1)});
            const at = nodes.length - 1;
            byPath.set(path, at);
            if (parent) parent.children = [...((parent.children as number[] | undefined) ?? []), at];
            else roots.push(at);
            return at;
        };
        for (const track of actor.tracks) {
            const at = nodeAt(track.path);
            // glTF defaults are left out, so a node that rests at identity stays a bare name.
            if (!same(track.rest.translation, identity.translation)) nodes[at]!.translation = track.rest.translation;
            if (!same(track.rest.rotation, identity.rotation)) nodes[at]!.rotation = track.rest.rotation;
            if (!same(track.rest.scale, identity.scale)) nodes[at]!.scale = track.rest.scale;
            for (const path of ['translation', 'rotation', 'scale'] as const) {
                const values = track[path];
                if (values) channel(input, at, path, values, actor.times.length);
            }
        }
    }
    need(channels.length > 0, 'no channel');
    const timeBytes = times.reduce((sum, value) => sum + value.byteLength, 0);
    const json = {
        asset: {version: '2.0', generator: 'GTFO-Forge', ...(actor ? {extras: {forge: {actor: actor.actor}}} : {})},
        scene: 0,
        scenes: [{nodes: roots}],
        nodes,
        animations: [{name: animation.name, channels, samplers}],
        accessors,
        bufferViews: [
            {buffer: 0, byteOffset: 0, byteLength: timeBytes},
            {buffer: 0, byteOffset: timeBytes, byteLength: offset}
        ],
        buffers: [{byteLength: timeBytes + offset}]
    };
    const text = new TextEncoder().encode(JSON.stringify(json));
    const jsonLength = (text.byteLength + 3) & ~3,
        binLength = timeBytes + offset;
    const out = new Uint8Array(12 + 8 + jsonLength + 8 + binLength),
        view = new DataView(out.buffer);
    view.setUint32(0, 0x46546c67, true);
    view.setUint32(4, 2, true);
    view.setUint32(8, out.byteLength, true);
    view.setUint32(12, jsonLength, true);
    view.setUint32(16, 0x4e4f534a, true);
    out.fill(0x20, 20, 20 + jsonLength);
    out.set(text, 20);
    view.setUint32(20 + jsonLength, binLength, true);
    view.setUint32(24 + jsonLength, 0x004e4942, true);
    let at = 28 + jsonLength;
    for (const values of [...times, ...chunks]) {
        for (let i = 0; i < values.length; i++) view.setFloat32(at + i * 4, values[i]!, true);
        at += values.byteLength;
    }
    return out;
}

const only = (value: unknown, names: readonly string[], where: string): Record<string, unknown> => {
    need(isRecord(value), where);
    need(
        Object.keys(value).every(key => names.includes(key)),
        'unexpected field in ' + where
    );
    return value;
};
const numbers = (value: unknown, size: number, where: string): number[] => {
    need(Array.isArray(value) && value.length === size && value.every(item => isFiniteNumber(item)), where);
    return value as number[];
};
const unit = (q: ArrayLike<number>, at: number) => Math.abs(Math.hypot(q[at]!, q[at + 1]!, q[at + 2]!, q[at + 3]!) - 1) <= 1e-3;

/** 严格读一个动作文件：不是这一种文件（多出网格、扩展、别的通道，时间不递增，转动不是单位四元数，数据越界等）一律拒绝。 */
export function decodeAnimationGlb(bytes: Uint8Array): AnimationFile {
    need(bytes.byteLength >= 28, 'too short');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    need(view.getUint32(0, true) === 0x46546c67 && view.getUint32(4, true) === 2 && view.getUint32(8, true) === bytes.byteLength, 'not a glTF 2.0 binary');
    const jsonLength = view.getUint32(12, true);
    need(view.getUint32(16, true) === 0x4e4f534a && jsonLength % 4 === 0 && 28 + jsonLength <= bytes.byteLength, 'JSON chunk');
    const binLength = view.getUint32(20 + jsonLength, true),
        binStart = 28 + jsonLength;
    need(view.getUint32(24 + jsonLength, true) === 0x004e4942 && binStart + binLength === bytes.byteLength, 'BIN chunk');
    let parsed: unknown;
    try {
        parsed = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes.subarray(20, 20 + jsonLength)));
    } catch {
        throw new AnimationGlbError('JSON chunk');
    }
    const root = only(parsed, ['asset', 'scene', 'scenes', 'nodes', 'animations', 'accessors', 'bufferViews', 'buffers'], 'root');
    const asset = only(root.asset, ['version', 'generator', 'extras'], 'asset');
    need(asset.version === '2.0', 'asset version');
    let actorId: string | undefined;
    if (asset.extras !== undefined) {
        const forge = only(only(asset.extras, ['forge'], 'asset extras').forge, ['actor'], 'asset extras');
        need(typeof forge.actor === 'string' && forge.actor.length > 0, 'actor');
        actorId = forge.actor;
    }
    need(Array.isArray(root.buffers) && root.buffers.length === 1, 'buffers');
    need(only(root.buffers[0], ['byteLength'], 'buffer').byteLength === binLength, 'buffer length');
    need(Array.isArray(root.bufferViews) && Array.isArray(root.accessors) && Array.isArray(root.nodes), 'tables');
    const accessors: unknown[] = root.accessors,
        nodeRows: unknown[] = root.nodes;
    const views = root.bufferViews.map((value, at) => {
        const row = only(value, ['buffer', 'byteOffset', 'byteLength'], 'bufferView ' + at),
            start = row.byteOffset ?? 0;
        need(row.buffer === 0 && Number.isSafeInteger(start) && Number.isSafeInteger(row.byteLength), 'bufferView ' + at);
        need((start as number) >= 0 && (row.byteLength as number) >= 0 && (start as number) + (row.byteLength as number) <= binLength, 'bufferView ' + at);
        return {start: start as number, length: row.byteLength as number};
    });
    const read = (at: unknown, type: 'SCALAR' | 'VEC3' | 'VEC4', where: string): Float32Array => {
        need(Number.isSafeInteger(at) && accessors[at as number] !== undefined, where);
        const row = only(accessors[at as number], ['bufferView', 'byteOffset', 'componentType', 'count', 'type', 'min', 'max'], where),
            size = type === 'SCALAR' ? 1 : type === 'VEC3' ? 3 : 4,
            start = row.byteOffset ?? 0,
            source = views[row.bufferView as number];
        need(source && row.componentType === FLOAT && row.type === type && Number.isSafeInteger(row.count) && (row.count as number) >= 1, where);
        need(Number.isSafeInteger(start) && (start as number) >= 0 && (start as number) % 4 === 0, where);
        const length = (row.count as number) * size;
        need((start as number) + length * 4 <= source.length, where + ' leaves its buffer');
        const values = new Float32Array(length),
            from = binStart + source.start + (start as number);
        for (let i = 0; i < length; i++) values[i] = view.getFloat32(from + i * 4, true);
        need(values.every(Number.isFinite), where + ' is not finite');
        return values;
    };
    const nodes = nodeRows.map((value, at) => {
        const row = only(value, ['name', 'children', 'translation', 'rotation', 'scale'], 'node ' + at);
        need(typeof row.name === 'string' && row.name.length > 0 && !row.name.includes('/'), 'node name ' + at);
        const children = row.children === undefined ? [] : (row.children as unknown[]);
        need(
            Array.isArray(children) && children.every(child => Number.isSafeInteger(child) && (child as number) > at && (child as number) < nodeRows.length),
            'node children ' + at
        );
        const rotation = row.rotation === undefined ? identity.rotation : numbers(row.rotation, 4, 'node rotation ' + at);
        need(unit(rotation, 0), 'node rotation ' + at);
        return {
            name: row.name,
            children: children as number[],
            translation: row.translation === undefined ? identity.translation : numbers(row.translation, 3, 'node translation ' + at),
            rotation,
            scale: row.scale === undefined ? identity.scale : numbers(row.scale, 3, 'node scale ' + at)
        };
    });
    const parents = new Map<number, number>();
    nodes.forEach((node, at) => {
        for (const child of node.children) {
            need(!parents.has(child), 'node has two parents');
            parents.set(child, at);
        }
    });
    need(Array.isArray(root.scenes) && root.scenes.length === 1 && root.scene === 0, 'scenes');
    const roots = only(root.scenes[0], ['nodes'], 'scene').nodes;
    need(
        Array.isArray(roots) &&
            same(
                roots as number[],
                nodes.flatMap((_, at) => (parents.has(at) ? [] : [at]))
            ),
        'scene roots'
    );

    // The humanoid tree: the first nodes of the file, exactly the canonical joints with the canonical parents.
    const fingered = nodes.length >= HumanJoints.length + HumanFingerJoints.length && nodes[HumanJoints.length]?.name === HumanFingerJoints[0];
    let fingers: AnimationFingerRest | undefined;
    if (fingered) {
        const at = (joint: string) => nodes[HumanJoints.length + HumanFingerJoints.indexOf(joint)]!;
        const tuple = (joint: string, key: 'translation' | 'rotation') => at(joint)[key];
        fingers = {
            positions: Object.fromEntries(
                HumanFingerJoints.map(joint => [
                    joint,
                    {x: tuple(joint, 'translation')[0]!, y: tuple(joint, 'translation')[1]!, z: tuple(joint, 'translation')[2]!}
                ])
            ),
            rotations: Object.fromEntries(
                HumanFingerJoints.map(joint => {
                    const q = tuple(joint, 'rotation');
                    return [joint, {x: q[0]!, y: q[1]!, z: q[2]!, w: q[3]!}];
                })
            )
        };
    }
    const rest = humanoidRest(fingers);
    need(nodes.length >= rest.length, 'humanoid nodes');
    rest.forEach((joint, at) => {
        const node = nodes[at]!;
        need(node.name === joint.name && same(node.scale, identity.scale), 'humanoid joint ' + joint.name);
        need(node.children.map(child => nodes[child]!.name).join('/') === joint.children.join('/'), 'humanoid children of ' + joint.name);
        // The body rests where the generated reference says, to float precision; a file cannot move the canonical skeleton.
        need(
            fingered && at >= HumanJoints.length
                ? true
                : joint.translation.every((value, i) => Math.abs(value - node.translation[i]!) <= 1e-6) &&
                      joint.rotation.every((value, i) => Math.abs(value - node.rotation[i]!) <= 1e-6),
            'humanoid rest of ' + joint.name
        );
    });
    need(actorId !== undefined || nodes.length === rest.length, 'nodes outside the humanoid');
    need(roots[0] === 0, 'humanoid root');
    const pathOf = (at: number): string => (parents.has(at) ? pathOf(parents.get(at)!) + '/' : '') + nodes[at]!.name;

    need(Array.isArray(root.animations) && root.animations.length === 1, 'animations');
    const animation = only(root.animations[0], ['name', 'channels', 'samplers'], 'animation');
    need(typeof animation.name === 'string' && Array.isArray(animation.channels) && Array.isArray(animation.samplers), 'animation');
    const samplers: unknown[] = animation.samplers;
    need(animation.channels.length > 0 && animation.channels.length === animation.samplers.length, 'animation channels');
    const inputs = new Map<number, Float32Array>();
    const input = (at: unknown): Float32Array => {
        const known = inputs.get(at as number);
        if (known) return known;
        const times = read(at, 'SCALAR', 'keyframe times');
        need(times[0] === 0, 'keyframe times start at 0');
        for (let i = 1; i < times.length; i++) need(times[i]! > times[i - 1]!, 'keyframe times increase');
        const row = accessors[at as number] as Record<string, unknown>;
        need(same(numbers(row.min, 1, 'time bounds'), [0]) && same(numbers(row.max, 1, 'time bounds'), [times[times.length - 1]!]), 'time bounds');
        inputs.set(at as number, times);
        return times;
    };
    const humanoid: HumanoidTracks = {times: new Float32Array(0), rotations: {}, ...(fingers ? {fingers} : {})};
    let humanoidInput: number | undefined, actorInput: number | undefined;
    const actorTracks = new Map<number, ActorTrack>();
    const seen = new Set<string>();
    animation.channels.forEach((value, at) => {
        const row = only(value, ['sampler', 'target'], 'channel ' + at),
            target = only(row.target, ['node', 'path'], 'channel target ' + at);
        need(row.sampler === at, 'channel sampler ' + at);
        const sampler = only(samplers[at], ['input', 'output', 'interpolation'], 'sampler ' + at);
        need(sampler.interpolation === undefined || sampler.interpolation === 'LINEAR', 'sampler interpolation ' + at);
        const node = target.node as number,
            path = target.path;
        need(Number.isSafeInteger(node) && nodes[node] !== undefined, 'channel node ' + at);
        need(path === 'translation' || path === 'rotation' || path === 'scale', 'channel path ' + at);
        need(!seen.has(node + path), 'duplicate channel ' + at);
        seen.add(node + path);
        const times = input(sampler.input),
            values = read(sampler.output, path === 'rotation' ? 'VEC4' : 'VEC3', 'channel output ' + at);
        need(values.length === times.length * (path === 'rotation' ? 4 : 3), 'channel output ' + at);
        if (path === 'rotation') for (let i = 0; i < values.length; i += 4) need(unit(values, i), 'rotation is not a unit quaternion: ' + nodes[node]!.name);
        if (node < rest.length) {
            need(humanoidInput === undefined || humanoidInput === sampler.input, 'humanoid channels share one time accessor');
            humanoidInput = sampler.input as number;
            humanoid.times = times;
            if (path === 'rotation') humanoid.rotations[nodes[node]!.name] = values;
            else {
                need(path === 'translation' && node === 0, 'only the hip moves');
                humanoid.hip = values;
            }
        } else {
            need(actorInput === undefined || actorInput === sampler.input, 'actor channels share one time accessor');
            actorInput = sampler.input as number;
            const known = nodes[node]!;
            const track = actorTracks.get(node) ?? {path: pathOf(node), rest: {translation: known.translation, rotation: known.rotation, scale: known.scale}};
            track[path] = values;
            actorTracks.set(node, track);
        }
    });
    // A full clip drives the hip (place and turn) and every body joint, with all the fingers or none; a hand layer drives fingers only.
    const driven = Object.keys(humanoid.rotations),
        body = driven.filter(joint => HumanJoints.includes(joint)),
        hand = driven.length - body.length;
    need(driven.length > 0, 'no humanoid channel');
    if (body.length) {
        need(body.length === HumanJoints.length && humanoid.hip !== undefined, 'a body clip drives every body joint and the hip position');
        need(hand === 0 || hand === HumanFingerJoints.length, 'a body clip drives all the fingers or none');
    } else need(humanoid.hip === undefined, 'a hand layer does not move the hip');
    need(fingered === hand > 0, 'finger nodes without finger channels');
    need((actorId !== undefined) === actorTracks.size > 0, 'actor tracks');
    for (let at = rest.length; at < nodes.length; at++) need(actorTracks.has(at) || nodes[at]!.children.length > 0, 'unused node ' + nodes[at]!.name);
    return {
        name: animation.name,
        humanoid,
        ...(actorId !== undefined ? {actor: {actor: actorId, times: inputs.get(actorInput!)!, tracks: [...actorTracks.values()]}} : {})
    };
}
