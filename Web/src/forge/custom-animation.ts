import type {ResourceReference} from './resource-contracts.ts';
import {validateResourceReference} from './resource-schema.ts';
import {runtimeFields} from './runtime-fields.ts';
import {base64Bytes, base64ToBytes, bytesToBase64} from './base64.ts';
import {
    AnimationGlbError,
    animationBodyJoints,
    decodeAnimationGlb,
    encodeAnimationGlb,
    humanoidTracks,
    uniformRate,
    type HumanoidTracks
} from './animation-glb.ts';
import {rightsNote, type ExportResources} from './resource-snapshot.ts';
import {readResourceRights, type ResourceRights} from './resource-rights.ts';
import {base64Sha256, sha256Bytes} from './lib/hash.ts';
import {t as englishErrorText} from '../shared/i18n/i18n.ts';
import {isFiniteNumber} from './json.ts';

/** 作者的一段人形动作（M23 第三方动作套用）：网站把第三方人形动作转到 Forge 规范人形（20 个身体关节），存成 Forge 的动作文件
 *  （`animation-glb.ts` 的 glb），作品选用时带一条记录，和自定义音频一样：本机动作的 `data` 是动作文件字节的 base64，所以本机作品
 *  自己就能导出；社区动作和发布存下的作品 `data` 是空串，只留引用和快照，字节导出时按 ID 取。`revision` 是动作文件字节的 SHA-256，
 *  包里的文件就是 `forge/resources/<revision>.glb`（游戏端 ForgeVisual `JointClip.Read` 读它），没有描述文档。名字与声明是作者侧事实，不进包。 */
export const customAnimationIdPattern = /^animation:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** 一段动作最长 60 秒、最多 3600 个关键帧、动作文件最多 4 MiB：ForgeVisual 加载时整段放进内存。帧间隔在 1/120 到 1/10 秒之间。 */
export const customAnimationLimits = {seconds: 60, frames: 3600, bytes: 4 * 1024 * 1024, minRate: 1 / 120, maxRate: 1 / 10} as const;

export interface CustomAnimation {
    reference: ResourceReference;
    /** 作者起的名字，1–80 字。 */
    name: string;
    /** 关键帧数与帧间隔（秒，动作文件第二个关键帧的时刻），由 `data` 读出。 */
    frames: number;
    rate: number;
    /** 动作文件的字节数，等于 `data` 解出的字节数。 */
    bytes: number;
    /** 公开到社区时的权利声明（`resource-rights.ts`）；只在本机用的动作没有。 */
    rights?: ResourceRights;
    /** 动作文件（glb）字节的 base64。 */
    data: string;
}
type Quat = {x: number; y: number; z: number; w: number};
type Vec = {x: number; y: number; z: number};
type AnimationClip = {tracks: HumanoidTracks; frames: number; rate: number};

type CustomAnimationRefusalCode = 'animation-data' | 'animation-name' | 'animation-too-long' | 'animation-revision-mismatch';
export class CustomAnimationError extends Error {
    readonly code: CustomAnimationRefusalCode;
    constructor(code: CustomAnimationRefusalCode, detail = '') {
        // 版本号对不上要在读入时告诉作者是哪一段、怎么处理：这一条的消息就是给作者的话。
        super(
            code === 'animation-revision-mismatch'
                ? englishErrorText('authoringMessages.englisherrors.animationRevisionMismatch', {name: detail})
                : detail
                  ? code + ': ' + detail
                  : code
        );
        this.name = 'CustomAnimationError';
        this.code = code;
    }
}
function requireAnimation(ok: unknown, code: CustomAnimationRefusalCode, detail = ''): asserts ok {
    if (!ok) throw new CustomAnimationError(code, detail);
}

/** 动作文件读写的拒绝统一成 `animation-data`，细节留在消息里。 */
function animationFile<T>(run: () => T): T {
    try {
        return run();
    } catch (error) {
        if (error instanceof AnimationGlbError) throw new CustomAnimationError('animation-data', error.message);
        throw error;
    }
}

/** 社区动作文件的唯一读法（上传、本机库、作品、服务器准入、导出都经它）：先过 `decodeAnimationGlb`，再要求只有 20 个身体关节
 *  （没有手指、没有敌人自己的节点），至少 2 个关键帧且等间隔，帧间隔、时长、关键帧数与字节数在 `customAnimationLimits` 内。 */
export function readCustomAnimationFile(bytes: Uint8Array): AnimationClip {
    requireAnimation(bytes.byteLength > 0 && bytes.byteLength <= customAnimationLimits.bytes, 'animation-data', 'size');
    const file = animationFile(() => decodeAnimationGlb(bytes)),
        {humanoid} = file;
    requireAnimation(
        !file.actor && !humanoid.fingers && humanoid.hip && Object.keys(humanoid.rotations).length === animationBodyJoints.length,
        'animation-data',
        'body joints only'
    );
    const times = humanoid.times;
    requireAnimation(times.length >= 2 && times.length <= customAnimationLimits.frames, 'animation-data', 'frames');
    // 文件里的时刻是 float32：帧间隔的上下限按同样的精度比。
    const rate = uniformRate(times);
    requireAnimation(
        rate !== undefined && rate >= Math.fround(customAnimationLimits.minRate) && rate <= Math.fround(customAnimationLimits.maxRate),
        'animation-data',
        'rate'
    );
    const seconds = times[times.length - 1]!;
    requireAnimation(seconds <= customAnimationLimits.seconds, 'animation-too-long', String(Math.round(seconds)));
    return {tracks: humanoid, frames: times.length, rate};
}

/** 动作文件的字节（先按唯一读法读过）和它的 revision：字节的 SHA-256。 */
async function animationFileRevision(data: string): Promise<{bytes: Uint8Array; revision: string}> {
    const bytes = base64ToBytes(data);
    readCustomAnimationFile(bytes);
    return {bytes, revision: await sha256Bytes(bytes)};
}

/** 从转换结果（`convertAnimation`：逐帧规范关节、固定帧间隔）建一段动作：写成动作文件（同样的动作得到同样的字节；文件里的
 *  动画名固定，作者起的名字只在记录里），按同一份读法读回，revision 是文件字节的 SHA-256。id 与 revision 是资源自己的身份，改名
 *  不动它们；`id` 只在按同一个 id 重建同一段动作时给。权利只在公开到社区时声明。 */
export async function createCustomAnimation(input: {
    name: string;
    clip: {rate: number; frames: readonly {joints: Record<string, {pos?: Vec; rot: Quat}>}[]};
    id?: string;
}): Promise<CustomAnimation> {
    const name = input.name.trim();
    requireAnimation(name.length > 0 && name.length <= 80, 'animation-name');
    const id = input.id ?? 'animation:' + crypto.randomUUID();
    requireAnimation(customAnimationIdPattern.test(id), 'animation-data', 'animation id');
    const bytes = animationFile(() => encodeAnimationGlb({name: 'clip', humanoid: humanoidTracks(input.clip.frames, input.clip.rate, animationBodyJoints)})),
        clip = readCustomAnimationFile(bytes);
    return {
        reference: {id, revision: await sha256Bytes(bytes)},
        name,
        frames: clip.frames,
        rate: clip.rate,
        bytes: bytes.byteLength,
        data: bytesToBase64(bytes)
    };
}

/** 一段动作记录的同步结构校验。 */
export function readCustomAnimation(value: unknown): CustomAnimation {
    runtimeFields(value, ['reference', 'name', 'frames', 'rate', 'bytes', 'data'], 'custom animation', ['rights']);
    const reference = value.reference;
    validateResourceReference(reference);
    requireAnimation(customAnimationIdPattern.test(reference.id), 'animation-data', 'animation id');
    const name = value.name;
    requireAnimation(typeof name === 'string' && name.trim().length > 0 && name.length <= 80, 'animation-name');
    const stored = readResourceRights(value.rights),
        rights = stored ? {rights: stored} : {},
        data = value.data;
    requireAnimation(typeof data === 'string', 'animation-data');
    if (data === '') {
        requireAnimation(
            Number.isSafeInteger(value.bytes) &&
                Number(value.bytes) > 0 &&
                Number.isSafeInteger(value.frames) &&
                Number(value.frames) > 0 &&
                isFiniteNumber(value.rate),
            'animation-data',
            'header'
        );
        return {
            reference: {id: reference.id, revision: reference.revision},
            name,
            frames: value.frames as number,
            rate: value.rate as number,
            bytes: value.bytes as number,
            ...rights,
            data
        };
    }
    requireAnimation(base64Bytes(data) === value.bytes, 'animation-data', 'bytes');
    const bytes = base64ToBytes(data),
        clip = readCustomAnimationFile(bytes);
    requireAnimation(value.frames === clip.frames && value.rate === clip.rate, 'animation-data', 'header');
    // 带字节的记录在每个入口（作品与备份读入、本机库、地图收敌人块、服务器准入）都经这里：字节必须就是 revision 声称的那一份。
    requireAnimation(base64Sha256(data, bytes) === reference.revision, 'animation-revision-mismatch', name);
    return {
        reference: {id: reference.id, revision: reference.revision},
        name,
        frames: clip.frames,
        rate: clip.rate,
        bytes: value.bytes as number,
        ...rights,
        data
    };
}
/** 作品里的动作列表：每段只能出现一次。 */
export function readCustomAnimations(value: unknown): CustomAnimation[] {
    requireAnimation(Array.isArray(value), 'animation-data');
    const animations = value.map(readCustomAnimation);
    requireAnimation(new Set(animations.map(item => item.reference.id)).size === animations.length, 'animation-data', 'duplicate animation');
    return animations;
}
/** 包里要带的每段动作写成 `pluginFolder/forge/resources/<revision>.glb`，文件就是动作文件本身，与自定义音频同一个目录与同一条
 *  按哈希命名、几份作品选用同一段只写一份的规则。只留引用的记录按 ID 取字节（`resources`）；已被删除的不进包，记进账。 */
export async function customAnimationResourceFiles(
    animations: Iterable<CustomAnimation>,
    pluginFolder: string,
    resources?: ExportResources
): Promise<Record<string, Uint8Array>> {
    const files: Record<string, Uint8Array> = {};
    for (const row of animations) {
        const data = row.data || (await resources?.animation(row.reference)) || '';
        if (!data) {
            resources?.ledger.gone({kind: 'animation', id: row.reference.id, name: row.name});
            continue;
        }
        resources?.ledger.ship({kind: 'animation', id: row.reference.id, name: row.name, ...(row.rights ? {rights: rightsNote(row.rights)!} : {})});
        const {bytes, revision} = await animationFileRevision(data);
        requireAnimation(revision === row.reference.revision, 'animation-revision-mismatch', row.name);
        // The path is the bytes' hash, so a second record of the same file writes the same bytes again.
        files[pluginFolder + '/forge/resources/' + revision + '.glb'] = bytes;
    }
    return files;
}
