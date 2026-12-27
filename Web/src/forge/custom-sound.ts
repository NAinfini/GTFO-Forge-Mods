import {t as englishErrorText} from '../shared/i18n/i18n.ts';
import type {ResourceReference, AuthorAudioReference} from './resource-contracts.ts';
import type {GraphDocument} from './graph-document.ts';
import type {ForgeEnginePlan} from './runtime-contracts.ts';
import {validateResourceReference, validateAuthorAudioReference} from './resource-schema.ts';
import {runtimeFields} from './runtime-fields.ts';
import {base64Bytes, base64ToBytes, bytesToBase64} from './base64.ts';
import {isRecord} from './json.ts';
import {rightsNote, type ExportResources} from './resource-snapshot.ts';
import {readResourceRights, type ResourceRights} from './resource-rights.ts';
import {base64Sha256, sha256Bytes} from './lib/hash.ts';

/** 作者的一段自定义声音（I-PACK「自定义音频」）：普通音频，在作者浏览器里转成 Ogg Vorbis 后保存，由 ForgeAudio
 *  播放。作品里带一条记录（行为文档的 `audio`、地图工程的 `audio`）：本机音频的记录里 `data` 是 Ogg 字节的 base64，
 *  所以本机作品自己就能导出；社区音频和发布存下的作品 `data` 是空串，只留引用和快照，字节导出时按 ID 取。卡片与地图
 *  效果只以 `{id, revision}` 引用，所以改名不改 revision，也不改计划内容。`revision` 是 Ogg 字节的 SHA-256，包里的
 *  文件就是 `forge/resources/<revision>.ogg`，没有描述文档；名字、作者与声明是作者侧事实，不进包。 */
export interface CustomSound {
    reference: ResourceReference;
    /** 作者起的名字，1–80 字。 */
    name: string;
    /** 社区音频的作者显示名（写进引用时的快照）；本机音频没有这一项。 */
    author?: string;
    /** Ogg 字节数，等于 `data` 解出的字节数。 */
    bytes: number;
    /** 声道数（1 或 2）。 */
    channels: 1 | 2;
    sampleRate: number;
    /** 时长（秒），由 Ogg 末页的采样位置算出。 */
    seconds: number;
    /** 公开到社区时的权利声明（`resource-rights.ts`）；只在本机用的声音没有。 */
    rights?: ResourceRights;
    /** Ogg Vorbis 字节的 base64。 */
    data: string;
}
/** 一段声音的最长时长：ForgeAudio 加载时整段解成 PCM 放进内存，所以有上限。 */
export const customSoundMaxSeconds = 600;
const customSoundIdPattern = /^audio:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** 拒绝码就是作者读到的那条理由的身份：界面按码给玩家语言，契约层按码判定。 */
type CustomSoundRefusalCode = 'audio-not-ogg' | 'audio-empty' | 'audio-name' | 'audio-revision-mismatch' | 'audio-data' | 'audio-too-long' | 'audio-decode';
export class CustomSoundError extends Error {
    readonly code: CustomSoundRefusalCode;
    constructor(code: CustomSoundRefusalCode, detail = '') {
        // 同 `CustomAnimationError`：版本号对不上这一条的消息就是给作者的话。
        super(
            code === 'audio-revision-mismatch'
                ? englishErrorText('authoringMessages.englisherrors.audioRevisionMismatch', {name: detail})
                : detail
                  ? code + ': ' + detail
                  : code
        );
        this.name = 'CustomSoundError';
        this.code = code;
    }
}
function requireSound(ok: unknown, code: CustomSoundRefusalCode, detail = ''): asserts ok {
    if (!ok) throw new CustomSoundError(code, detail);
}

const tag = (bytes: Uint8Array, offset: number) => String.fromCharCode(bytes[offset]!, bytes[offset + 1]!, bytes[offset + 2]!, bytes[offset + 3]!);
function uint32LE(bytes: Uint8Array, offset: number): number {
    return (bytes[offset]! | (bytes[offset + 1]! << 8) | (bytes[offset + 2]! << 16) | (bytes[offset + 3]! << 24)) >>> 0;
}
export interface OggVorbisInfo {
    channels: 1 | 2;
    sampleRate: number;
    seconds: number;
}
/** 上传的身份检查与读头：文件以 Ogg 页开头，第一包是 Vorbis 标识头（版本 0、1 或 2 个声道、采样率大于 0），最后一页
 *  的采样位置给出时长。其余结构由 ForgeAudio 加载时完整解码并核对，这里不看。 */
export function readOggVorbis(bytes: Uint8Array): OggVorbisInfo {
    requireSound(bytes.length > 0, 'audio-empty');
    requireSound(bytes.length >= 58 && tag(bytes, 0) === 'OggS' && bytes[4] === 0, 'audio-not-ogg');
    const segments = bytes[26]!,
        start = 27 + segments;
    requireSound(
        start + 30 <= bytes.length && bytes[start] === 1 && tag(bytes, start + 1) === 'vorb' && bytes[start + 5] === 0x69 && bytes[start + 6] === 0x73,
        'audio-not-ogg'
    );
    requireSound(uint32LE(bytes, start + 7) === 0, 'audio-not-ogg', 'vorbis version');
    const channels = bytes[start + 11]!,
        sampleRate = uint32LE(bytes, start + 12);
    requireSound((channels === 1 || channels === 2) && sampleRate > 0 && sampleRate <= 192000, 'audio-not-ogg', 'channels or sample rate');
    // 最后一页：从尾部向前找 OggS，采样位置是页头偏移 6 的 64 位小端整数（全 1 表示没有包在这一页结束）。
    let last = -1;
    for (let at = bytes.length - 27; at >= 0; at--)
        if (bytes[at] === 0x4f && tag(bytes, at) === 'OggS') {
            last = at;
            break;
        }
    requireSound(last >= 0 && last + 14 <= bytes.length, 'audio-not-ogg', 'last page');
    const low = uint32LE(bytes, last + 6),
        high = uint32LE(bytes, last + 10);
    requireSound(!(low === 0xffffffff && high === 0xffffffff) && high < 0x200000, 'audio-not-ogg', 'granule');
    const seconds = (high * 4294967296 + low) / sampleRate;
    requireSound(seconds > 0, 'audio-empty');
    requireSound(seconds <= customSoundMaxSeconds, 'audio-too-long', String(Math.round(seconds)));
    return {channels: channels as 1 | 2, sampleRate, seconds};
}

/** 从 Ogg 字节建一段自定义声音：先读文件头与时长，再算 revision（字节的 SHA-256）。id 与 revision 是资源
 *  自己的身份，作者改名不动它们；`id` 只在按同一个 id 重建同一段声音时给。权利只在公开到社区时声明。 */
export async function createCustomSound(input: {name: string; bytes: Uint8Array; id?: string}): Promise<CustomSound> {
    const name = input.name.trim();
    requireSound(name.length > 0 && name.length <= 80, 'audio-name');
    const info = readOggVorbis(input.bytes);
    const id = input.id ?? 'audio:' + crypto.randomUUID();
    requireSound(customSoundIdPattern.test(id), 'audio-data', 'sound id');
    return {reference: {id, revision: await sha256Bytes(input.bytes)}, name, bytes: input.bytes.length, ...info, data: bytesToBase64(input.bytes)};
}
/** 作品读取时的同步校验：形状、字节头、revision 与声明缺一不可，所以没有声明的作品读都读不进来。同一份作品里
 *  同一段声音只能出现一次。 */
export function readCustomSounds(value: unknown): CustomSound[] {
    requireSound(Array.isArray(value), 'audio-data');
    const sounds = value.map(readCustomSound);
    requireSound(new Set(sounds.map(sound => sound.reference.id)).size === sounds.length, 'audio-data', 'duplicate sound');
    return sounds;
}
/** 一段声音记录的结构校验；音频库读每一行也用它。 */
export function readCustomSound(value: unknown): CustomSound {
    runtimeFields(value, ['reference', 'name', 'bytes', 'channels', 'sampleRate', 'seconds', 'data'], 'custom sound', ['author', 'rights']);
    const reference = value.reference;
    validateResourceReference(reference);
    requireSound(customSoundIdPattern.test(reference.id), 'audio-data', 'sound id');
    const name = value.name;
    requireSound(typeof name === 'string' && name.trim().length > 0 && name.length <= 80, 'audio-name');
    const bytes = value.bytes;
    requireSound(typeof bytes === 'number' && Number.isSafeInteger(bytes) && bytes > 0, 'audio-data', 'bytes');
    const stored = readResourceRights(value.rights),
        rights = stored ? {rights: stored} : {};
    const data = value.data;
    requireSound(value.author === undefined || typeof value.author === 'string', 'audio-data', 'author');
    const author = typeof value.author === 'string' ? {author: value.author} : {};
    // 只留引用的记录：字节归单件资源，这里只看形状。
    if (data === '') {
        const {channels, sampleRate, seconds} = value;
        requireSound((channels === 1 || channels === 2) && typeof sampleRate === 'number' && typeof seconds === 'number', 'audio-data', 'header');
        return {
            reference: {id: reference.id, revision: reference.revision},
            name,
            ...author,
            bytes: Number(bytes),
            channels,
            sampleRate,
            seconds,
            ...rights,
            data
        };
    }
    requireSound(typeof data === 'string' && base64Bytes(data) === bytes, 'audio-data');
    const ogg = base64ToBytes(data),
        info = readOggVorbis(ogg);
    requireSound(value.channels === info.channels && value.sampleRate === info.sampleRate && value.seconds === info.seconds, 'audio-data', 'header');
    // 与动作同一条入口规则（`readCustomAnimation`）：字节必须就是 revision 声称的那一份。
    requireSound(base64Sha256(data, ogg) === reference.revision, 'audio-revision-mismatch', name);
    return {reference: {id: reference.id, revision: reference.revision}, name, ...author, bytes: Number(bytes), ...info, ...rights, data};
}
export function customSoundKey(reference: ResourceReference): string {
    return reference.id + '\0' + reference.revision;
}
/** Skip non-audio values when scanning literals; malformed audio references are errors. */
export function customSoundReference(value: unknown, shape?: 'author'): AuthorAudioReference | undefined;
export function customSoundReference(value: unknown, shape: 'runtime'): ResourceReference | undefined;
export function customSoundReference(value: unknown, shape: 'author' | 'runtime' | 'either'): AuthorAudioReference | ResourceReference | undefined;
export function customSoundReference(value: unknown, shape: 'author' | 'runtime' | 'either' = 'author'): AuthorAudioReference | ResourceReference | undefined {
    if (!isRecord(value) || typeof value.id !== 'string' || !value.id.startsWith('audio:')) return undefined;
    requireSound(customSoundIdPattern.test(value.id), 'audio-data', 'sound id');
    if (shape === 'author' || (shape === 'either' && Object.hasOwn(value, 'source'))) {
        validateAuthorAudioReference(value);
        return {...value};
    }
    validateResourceReference(value);
    return {id: value.id, revision: value.revision};
}
/** Author documents and compiled plans have distinct reference shapes; package only used sounds. */
export function referencedCustomSounds(document: Pick<GraphDocument, 'audio' | 'graph'> | {audio?: CustomSound[]; plan: ForgeEnginePlan}): CustomSound[] {
    const sounds = document.audio ?? [];
    const byKey = new Map(sounds.map(sound => [customSoundKey(sound.reference), sound])),
        found = new Map<string, CustomSound>();
    const values =
        'graph' in document
            ? document.graph.nodes.flatMap(node => Object.values(node.inputs ?? {}))
            : document.plan.entrypoints.flatMap(entry => entry.steps.flatMap(step => step.inputs.flatMap(input => ('value' in input ? [input.value] : []))));
    for (const value of values) {
        const reference = customSoundReference(value, 'graph' in document ? 'author' : 'runtime'),
            sound = reference ? byKey.get(customSoundKey(reference)) : undefined;
        if (sound) found.set(customSoundKey(sound.reference), sound);
    }
    return [...found.values()];
}
/** 包里要带的每段声音写成 `pluginFolder/forge/resources/<revision>.ogg`，文件就是 Ogg 字节本身，与图片、网格同一个
 *  目录、同一条按哈希命名的规则。同一路径只可能来自同一段字节：两份来源撞了路径而内容不同，点名拒绝而不是静默覆盖；
 *  几份作品选用同一段只写一份。只留引用的记录按 ID 取字节（`resources`）；已被删除的不进包，记进账。没有 `resources`
 *  的调用方（服务端核对）只看已带字节的记录。 */
export async function customSoundResourceFiles(
    sounds: Iterable<CustomSound>,
    pluginFolder: string,
    resources?: ExportResources
): Promise<Record<string, Uint8Array>> {
    const referenced = new Map<string, CustomSound>();
    for (const sound of sounds) referenced.set(customSoundKey(sound.reference), sound);
    const files: Record<string, Uint8Array> = {};
    for (const row of referenced.values()) {
        const data = row.data || (await resources?.sound(row.reference)) || '';
        if (!data) {
            resources?.ledger.gone({kind: 'audio', id: row.reference.id, name: row.name});
            continue;
        }
        const bytes = base64ToBytes(data);
        readOggVorbis(bytes);
        requireSound((await sha256Bytes(bytes)) === row.reference.revision, 'audio-revision-mismatch', row.name);
        resources?.ledger.ship({
            kind: 'audio',
            id: row.reference.id,
            name: row.name,
            ...(row.author ? {author: row.author} : {}),
            ...(row.rights ? {rights: rightsNote(row.rights)!} : {})
        });
        const path = pluginFolder + '/forge/resources/' + row.reference.revision + '.ogg';
        if (files[path] !== undefined && !bytesEqual(files[path], bytes)) throw new Error(englishErrorText('authoringMessages.englisherrors.audioConflict'));
        files[path] = bytes;
    }
    return files;
}
const bytesEqual = (left: Uint8Array, right: Uint8Array) => left.length === right.length && left.every((byte, index) => byte === right[index]);
