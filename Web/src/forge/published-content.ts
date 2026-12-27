import {t as englishErrorText} from '../shared/i18n/i18n.ts';
import {isRecord} from './json.ts';
import {importedModelIdPattern} from './imported-model.ts';
import {customAnimationIdPattern} from './custom-animation.ts';

/** 发布内容里两类随作品走的引用：作品带着的音频记录，和锁定的其他发布版本。服务端建引用表、删除
 *  后点名缺失位置，客户端发布前列出本机音频，读的都是这一份写法。
 *  The two kinds of references a published work carries: the audio records embedded in it and the
 *  other publications it locks. The server's link tables and repair report, and the client's
 *  pre-publish audio list, all read them through this one module. */
const audioIdPattern = /^audio:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const imageIdPattern = /^image:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const modelIdPattern = importedModelIdPattern;

/** 作品里的一段音频记录（行为文档的 `audio`、地图工程的 `audio` 里的每一项）。 */
type EmbeddedAudioClip = Record<string, unknown> & {reference: {id: string; revision: string}; data: string};
/** 一段音频记录与它在作品里的位置：离它最近、有名字的上层对象。 */
export interface EmbeddedAudioSite {
    clip: EmbeddedAudioClip;
    location: string;
}
type EmbeddedImage = Record<string, unknown> & {
    reference: {id: string; revision: string};
    data: string;
    format: string;
    width: number;
    height: number;
    bytes: number;
};
interface EmbeddedImageSite {
    image: EmbeddedImage;
    location: string;
}
/** 作品里的一段人形动作记录（敌人草稿的动作表、地图工程的 `animations`），字节是动作文件（glb）的 base64。 */
type EmbeddedAnimation = Record<string, unknown> & {reference: {id: string; revision: string}; data: string};
interface EmbeddedAnimationSite {
    animation: EmbeddedAnimation;
    location: string;
}

function isAudioClip(value: Record<string, unknown>): value is EmbeddedAudioClip {
    const reference = value.reference;
    return (
        isRecord(reference) &&
        typeof reference.id === 'string' &&
        audioIdPattern.test(reference.id) &&
        typeof reference.revision === 'string' &&
        typeof value.data === 'string'
    );
}
function isImage(value: Record<string, unknown>): value is EmbeddedImage {
    const reference = value.reference;
    return (
        isRecord(reference) &&
        typeof reference.id === 'string' &&
        imageIdPattern.test(reference.id) &&
        typeof reference.revision === 'string' &&
        typeof value.data === 'string' &&
        typeof value.format === 'string' &&
        typeof value.width === 'number' &&
        typeof value.height === 'number' &&
        typeof value.bytes === 'number'
    );
}
function isAnimation(value: Record<string, unknown>): value is EmbeddedAnimation {
    const reference = value.reference;
    return (
        isRecord(reference) &&
        typeof reference.id === 'string' &&
        customAnimationIdPattern.test(reference.id) &&
        typeof reference.revision === 'string' &&
        typeof value.data === 'string'
    );
}
const ownName = (value: Record<string, unknown>) =>
    typeof value.name === 'string' && value.name.trim() ? value.name.trim() : typeof value.title === 'string' && value.title.trim() ? value.title.trim() : '';

/** 这里最多走 64 层嵌套；更深的输入直接拒绝，不在递归里撑爆调用栈。 */
const maxDepth = 64;
/** 深度优先走一遍 JSON：`visit` 拿到每个对象和离它最近的上层名字（不含它自己）。 */
function walk(value: unknown, visit: (record: Record<string, unknown>, location: string) => boolean | void, location = '', depth = 0) {
    if (depth > maxDepth) throw Error(englishErrorText('authoringMessages.englisherrors.publishedDepth'));
    if (Array.isArray(value)) {
        for (const item of value) walk(item, visit, location, depth + 1);
        return;
    }
    if (!isRecord(value)) return;
    if (visit(value, location) === false) return;
    const inner = ownName(value) || location;
    for (const child of Object.values(value)) walk(child, visit, inner, depth + 1);
}

/** 作品里的每一段音频记录。同一段出现多次时每处都列出，调用方按 id 汇总位置。 */
export function embeddedAudioSites(value: unknown): EmbeddedAudioSite[] {
    const sites: EmbeddedAudioSite[] = [];
    walk(value, (record, location) => {
        if (!isAudioClip(record)) return;
        sites.push({clip: record, location});
        return false;
    });
    return sites;
}
/** 作品引用的每段音频（按 id）与它被用到的位置名。 */
export function embeddedAudioUses(value: unknown): Map<string, {reference: {id: string; revision: string}; locations: string[]}> {
    const uses = new Map<string, {reference: {id: string; revision: string}; locations: string[]}>();
    for (const site of embeddedAudioSites(value)) {
        const use = uses.get(site.clip.reference.id) ?? {reference: {id: site.clip.reference.id, revision: site.clip.reference.revision}, locations: []};
        if (site.location && !use.locations.includes(site.location)) use.locations.push(site.location);
        uses.set(site.clip.reference.id, use);
    }
    return uses;
}
/** Every carried image snapshot. Boards keep only `{id, revision}` and resolve through these rows. */
export function embeddedImageSites(value: unknown): EmbeddedImageSite[] {
    const sites: EmbeddedImageSite[] = [];
    walk(value, (record, location) => {
        if (!isImage(record)) return;
        sites.push({image: record, location});
        return false;
    });
    return sites;
}
/** Images retained by a publication, with board names rather than the enclosing map name. */
export function embeddedImageUses(value: unknown): Map<string, {reference: {id: string; revision: string}; locations: string[]}> {
    const snapshots = new Map(embeddedImageSites(value).map(({image}) => [image.reference.id, {...image.reference}]));
    const uses = new Map<string, {reference: {id: string; revision: string}; locations: string[]}>();
    walk(value, (record, location) => {
        if (isImage(record)) return false;
        const image = record.image,
            reference = isRecord(image) && isRecord(image.reference) ? image.reference : null;
        if (!reference || typeof reference.id !== 'string' || !imageIdPattern.test(reference.id) || typeof reference.revision !== 'string') return;
        const snapshot = snapshots.get(reference.id);
        if (!snapshot || snapshot.revision !== reference.revision) return;
        const use = uses.get(reference.id) ?? {reference: snapshot, locations: []};
        const place = ownName(record) || location;
        if (place && !use.locations.includes(place)) use.locations.push(place);
        uses.set(reference.id, use);
    });
    return uses;
}
/** 作品引用的每个社区导入模型（按 id）与用到它的位置名。模型字节不随作品走，作品只存 {id, revision}。 */
export function embeddedModelUses(value: unknown): Map<string, {reference: {id: string; revision: string}; locations: string[]}> {
    const uses = new Map<string, {reference: {id: string; revision: string}; locations: string[]}>();
    walk(value, (record, location) => {
        const reference = record.reference;
        if (!isRecord(reference) || typeof reference.id !== 'string' || !modelIdPattern.test(reference.id) || typeof reference.revision !== 'string') return;
        const use = uses.get(reference.id) ?? {reference: {id: reference.id, revision: reference.revision}, locations: []};
        const place = ownName(record) || location;
        if (place && !use.locations.includes(place)) use.locations.push(place);
        uses.set(reference.id, use);
    });
    return uses;
}
/** 去掉每段音频的字节：社区作品只按 `{id, revision}` 引用社区音频资源，字节存在资源那边。 */
const clearAudioData = (value: unknown) => {
    for (const site of embeddedAudioSites(value)) site.clip.data = '';
};
/** 作品带着的每段动作记录。 */
export function embeddedAnimationSites(value: unknown): EmbeddedAnimationSite[] {
    const sites: EmbeddedAnimationSite[] = [];
    walk(value, (record, location) => {
        if (!isAnimation(record)) return;
        sites.push({animation: record, location});
        return false;
    });
    return sites;
}
/** 作品引用的每段动作（按 id）与它所在的位置名。 */
export function embeddedAnimationUses(value: unknown): Map<string, {reference: {id: string; revision: string}; locations: string[]}> {
    const uses = new Map<string, {reference: {id: string; revision: string}; locations: string[]}>();
    for (const {animation, location} of embeddedAnimationSites(value)) {
        const use = uses.get(animation.reference.id) ?? {reference: {id: animation.reference.id, revision: animation.reference.revision}, locations: []};
        if (location && !use.locations.includes(location)) use.locations.push(location);
        uses.set(animation.reference.id, use);
    }
    return uses;
}
/** 社区作品只按 `{id, revision}` 引用社区动作资源，动作文件存在资源那边。 */
const clearAnimationData = (value: unknown) => {
    for (const site of embeddedAnimationSites(value)) site.animation.data = '';
};
/** Community works store image identity and metadata; immutable PNG bytes live in the image resource. */
export function withoutImageData<T>(value: T): T {
    const copy = structuredClone(value);
    clearImageData(copy);
    return copy;
}
const clearImageData = (value: unknown) => {
    for (const site of embeddedImageSites(value)) site.image.data = '';
};
/** All three of the above on one copy (a large work is cloned once, not once per kind); `pruneImages` also drops the image snapshots no board uses, as withoutUnusedImages does. */
export function withoutEmbeddedData<T>(value: T, pruneImages = false): T {
    const used = pruneImages ? embeddedImageUses(value) : undefined,
        copy = structuredClone(value);
    if (used) pruneUnusedImages(copy, used);
    clearAudioData(copy);
    clearImageData(copy);
    clearAnimationData(copy);
    return copy;
}
/** Publication dependency closure carries only snapshots referenced by an image board. */
export function withoutUnusedImages<T>(value: T): T {
    const copy = structuredClone(value);
    pruneUnusedImages(copy, embeddedImageUses(value));
    return copy;
}
function pruneUnusedImages(copy: unknown, used: ReturnType<typeof embeddedImageUses>): void {
    const prune = (node: unknown): void => {
        if (Array.isArray(node)) {
            for (let index = node.length - 1; index >= 0; index--) {
                const item = node[index];
                if (isRecord(item) && isImage(item)) {
                    const reference = used.get(item.reference.id)?.reference;
                    if (!reference || reference.revision !== item.reference.revision) {
                        node.splice(index, 1);
                        continue;
                    }
                }
                prune(item);
            }
            return;
        }
        if (!isRecord(node) || isImage(node)) return;
        for (const child of Object.values(node)) prune(child);
    };
    prune(copy);
}
