import {communityResourceState, publishCommunityResource} from '../api/community-resources.ts';
import {writeCommunityModelPackage} from '../../forge/community-model.ts';
import {
    embeddedAnimationSites,
    embeddedAnimationUses,
    embeddedAudioSites,
    embeddedAudioUses,
    embeddedImageSites,
    embeddedModelUses
} from '../../forge/published-content.ts';
import {readResourceRights, type ResourceRights} from '../../forge/resource-rights.ts';
import {workResourceUses, type SingleResourceKind} from '../../forge/resource-snapshot.ts';
import {t} from '../i18n/i18n.ts';
import {isLocalImage, prepareCommunityImages, publicationStopped, workImages, type CommunityImageReceipts} from './community-image.ts';
import {importedModelRights, readStoredImportedModel} from './imported-models.ts';
import {readGeomorphRoomSource} from '../../forge/room/geomorph-room-source.ts';
import {isRecord} from '../../forge/json.ts';
import {workStorage} from '../host-ports.ts';

// 作品的依赖清单（合同 §3.2「公开到社区」）：作品引用的单件资源分成已公开、本机未公开（与作品一起公开）、已删除或下架。
// 四种资源在这里一起处理；图片多一步转成 PNG，沿用 community-image.ts。

/** public：已公开，只引用；local：本机未公开，与作品一起公开；gone：已删除或下架，照常显示已被移除；missing：没公开过，这台电脑上也没有字节。 */
export type WorkResourceState = 'public' | 'local' | 'gone' | 'missing';
export interface WorkResource {
    kind: SingleResourceKind;
    id: string;
    name: string;
    locations: string[];
    state: WorkResourceState;
    /** 本机记录里存的权利，当默认值。 */
    stored?: ResourceRights;
    /** 上传前已声明、不能改选（转换出的模型带签名来源记录）。 */
    locked?: true;
}

/** 列出作品引用的单件资源与各自的状态；原版内容不在其中。 */
export async function workResources(project: unknown, signal?: AbortSignal): Promise<WorkResource[]> {
    const rows: WorkResource[] = (await workImages(project, signal)).map(item => ({
        kind: 'image',
        id: item.image.reference.id,
        name: item.image.name,
        locations: item.locations,
        state: item.removed ? 'gone' : isLocalImage(item) ? 'local' : 'public',
        ...(item.image.rights ? {stored: item.image.rights} : {})
    }));
    const state = async (kind: SingleResourceKind, id: string, local: () => Promise<boolean> | boolean): Promise<WorkResourceState> =>
        (await communityResourceState(kind, id, signal)) ?? ((await local()) ? 'local' : 'missing');
    const audio = new Map(embeddedAudioSites(project).map(site => [site.clip.reference.id, site.clip]));
    for (const [id, use] of embeddedAudioUses(project)) {
        const clip = audio.get(id)!,
            stored = readResourceRights(clip.rights) ?? (await libraryRights('audio', id));
        rows.push({
            kind: 'audio',
            id,
            name: String(clip.name ?? ''),
            locations: use.locations,
            state: await state('audio', id, () => clip.data !== ''),
            ...(stored ? {stored} : {})
        });
    }
    const animations = new Map(embeddedAnimationSites(project).map(site => [site.animation.reference.id, site.animation]));
    for (const [id, use] of embeddedAnimationUses(project)) {
        const animation = animations.get(id)!,
            stored = readResourceRights(animation.rights) ?? (await libraryRights('animation', id));
        rows.push({
            kind: 'animation',
            id,
            name: String(animation.name ?? ''),
            locations: use.locations,
            state: await state('animation', id, () => animation.data !== ''),
            ...(stored ? {stored} : {})
        });
    }
    const names = new Map(workResourceUses(project).map(use => [use.id, use.name]));
    for (const [id, use] of embeddedModelUses(project)) {
        const stored = await readStoredImportedModel(id),
            own = stored ? importedModelRights(stored) : undefined;
        rows.push({
            kind: 'model',
            id,
            name: names.get(id) || id,
            locations: use.locations,
            state: await state('model', id, () => !!stored),
            ...(own?.rights ? {stored: own.rights} : {}),
            ...(own?.locked ? {locked: true as const} : {})
        });
    }
    return rows;
}

/** 同一份本机资源清单才算作者确认过的那一份。 */
export const workResourcesKey = (rows: readonly WorkResource[]) =>
    JSON.stringify(
        rows
            .filter(row => row.state === 'local')
            .map(row => row.kind + ':' + row.id)
            .sort()
    );

/** 上传收据：重试时不再传已经公开的资源。 */
export interface PublishReceipts {
    images: CommunityImageReceipts;
    done: Set<string>;
}
export const newPublishReceipts = (): PublishReceipts => ({images: new Map(), done: new Set()});

/** 先把作品引用的本机资源逐件公开（权利按每件的选择，默认用作品那份），再返回要提交的作品：图片引用改成公开出的 PNG，
 *  声音与动作记录写上公开时的权利。中途失败时写明已经公开了哪些。 */
export async function publishWorkResources<T>(
    project: T,
    rightsFor: (id: string) => ResourceRights,
    csrf: string,
    signal?: AbortSignal,
    receipts: PublishReceipts = newPublishReceipts()
): Promise<{project: T; completed: string[]; rights: Map<string, ResourceRights>; warnings: string[]}> {
    const warnings: string[] = [],
        rows = await workResources(project, signal),
        missing = rows.filter(row => row.state === 'missing');
    if (missing.length) throw Error(t('community.publishConsent.missing', {names: missing.map(row => row.name).join('、')}));
    const images = await prepareCommunityImages(project, rightsFor, csrf, signal, receipts.images),
        completed = [...images.completed];
    const work = images.hydratedProject;
    for (const row of rows) {
        if (row.kind === 'image' || row.state !== 'local' || receipts.done.has(row.id)) continue;
        try {
            signal?.throwIfAborted();
            const record =
                row.kind === 'audio'
                    ? embeddedAudioSites(work).find(site => site.clip.reference.id === row.id)!.clip
                    : row.kind === 'animation'
                      ? embeddedAnimationSites(work).find(site => site.animation.reference.id === row.id)!.animation
                      : row.id;
            warnings.push(...(await publishLocalResource(row.kind, record, rightsFor(row.id), csrf, signal)).warnings);
            receipts.done.add(row.id);
            completed.push(row.name);
        } catch (error) {
            throw publicationStopped(row.name, completed, error);
        }
    }
    // 作品里的声音与动作记录带上公开时的权利，署名与导出包读它。
    for (const site of embeddedAudioSites(work))
        if (rows.some(row => row.id === site.clip.reference.id && row.state === 'local')) site.clip.rights = rightsFor(site.clip.reference.id);
    for (const site of embeddedAnimationSites(work))
        if (rows.some(row => row.id === site.animation.reference.id && row.state === 'local')) site.animation.rights = rightsFor(site.animation.reference.id);
    // 每件本机资源公开时选的来源，调用方据此写回作品里的那一份（图片只存在作品里）。
    return {
        project: work,
        completed,
        warnings: [...new Set(warnings)],
        rights: new Map(rows.filter(row => row.state === 'local').map(row => [row.id, rightsFor(row.id)]))
    };
}

/** 一件资源单独公开（「我的声音」、动作选择器、「我的模型」）用同一个入口。 */
export async function publishLocalResource(
    kind: 'audio' | 'animation' | 'model',
    record: Record<string, unknown> | string,
    rights: ResourceRights,
    csrf: string,
    signal?: AbortSignal
): Promise<{existing: boolean; warnings: string[]}> {
    if (kind === 'model') {
        const stored = await readStoredImportedModel(record as string);
        if (!stored) throw Error(t('community.publishConsent.missing', {names: record as string}));
        // 转换出的模型按签名来源记录里上传前声明的权利公开，来源记录原样带回；其余写回作者这次选的。
        const own = importedModelRights(stored),
            stated = own.locked ? own.rights! : rights;
        const published = await publishCommunityResource(
            'model',
            (await writeCommunityModelPackage(stored.package, stored.source.bytes, stated, stored.origin)) as Uint8Array<ArrayBuffer>,
            csrf,
            signal
        );
        if (!own.locked) await rememberResourceRights('model', record as string, rights);
        return published;
    }
    const published =
        kind === 'audio'
            ? await publishCommunityResource('audio', {clip: {...(record as object), rights}}, csrf, signal)
            : await publishCommunityResource('animation', {animation: {...(record as object), rights}}, csrf, signal);
    await rememberResourceRights(kind, String((record as {reference: {id: string}}).reference.id), rights);
    return published;
}

/** 本机库里那一行存的来源；没有这一行或没存过时为空。 */
async function libraryRights(kind: 'audio' | 'animation', id: string): Promise<ResourceRights | undefined> {
    const records = await workStorage().records(kind);
    try {
        const row = await records.get(id);
        return row && typeof row.data === 'object' && row.data ? readResourceRights((row.data as {rights?: unknown}).rights) : undefined;
    } finally {
        records.close();
    }
}

/** 公开时选的来源写回这台电脑上那件资源的本机记录：它是来源证据，下次公开或作品引用时直接带出。没有本机记录的不写。 */
export async function rememberResourceRights(kind: 'audio' | 'animation' | 'model', id: string, rights: ResourceRights): Promise<void> {
    const records = await workStorage().records(kind === 'model' ? 'imported-model' : kind);
    try {
        const row = await records.get(id);
        if (row && typeof row.data === 'object' && row.data) await records.put({...row, data: {...row.data, rights}});
    } finally {
        records.close();
    }
}

/** 作品里的图片、声音与动作记录写上公开时的来源；返回是否改了。 */
export function rememberWorkRights(project: unknown, rights: ReadonlyMap<string, ResourceRights>): boolean {
    let changed = false;
    const write = (record: Record<string, unknown>, id: string) => {
        const next = rights.get(id);
        if (next && JSON.stringify(record.rights) !== JSON.stringify(next)) {
            record.rights = structuredClone(next);
            changed = true;
        }
    };
    for (const site of embeddedImageSites(project)) write(site.image as unknown as Record<string, unknown>, site.image.reference.id);
    for (const site of embeddedAudioSites(project)) write(site.clip, site.clip.reference.id);
    for (const site of embeddedAnimationSites(project)) write(site.animation, site.animation.reference.id);
    return changed;
}

/** 上传前已声明、公开时不再改选的权利：转换出的房间（房间库作品里的 geomorph 来源）带的那一份。 */
export function statedRights(project: unknown): ResourceRights | undefined {
    if (!isRecord(project) || !Array.isArray(project.rooms)) return undefined;
    for (const record of project.rooms) {
        const source = isRecord(record) && isRecord(record.document) ? record.document.geomorphSource : undefined;
        if (source === undefined) continue;
        try {
            const rights = readGeomorphRoomSource(source).rights;
            if (rights) return rights;
        } catch {
            /* 读不出的来源由服务器拒绝 */
        }
    }
    return undefined;
}
