import {apiPath, communityAnimationResourceSchema, type CommunityAnimationResource} from '../../forge/api-contract.ts';
import {createCustomAnimation, readCustomAnimation, type CustomAnimation} from '../../forge/custom-animation.ts';
import {requestJson} from '../../shared/api/api.ts';
import {communityParams, readPage} from '../../shared/api/community-resources.ts';
import {saveToAnimationLibrary} from '../../shared/storage/animation-library.ts';
import {convertAnimation, type AnimationSource} from './animation-source.ts';

// 上传弹窗、选动作弹窗与页面命令共用：把文件里的一段动作放进本机动作库，以及按编号取社区里的一段。

/** Converts one clip of a read file and keeps it in the author's animation library. */
export async function keepAnimation(source: AnimationSource, clip: number, name: string): Promise<CustomAnimation> {
    const made = await createCustomAnimation({name, clip: convertAnimation(source, source.clips[clip]!)});
    await saveToAnimationLibrary(made);
    return made;
}
/** A published animation as a work keeps it: the reference and its facts, no bytes. */
export const communityAnimationReference = (row: CommunityAnimationResource): CustomAnimation =>
    readCustomAnimation({
        reference: {id: row.id, revision: row.revision},
        name: row.name,
        frames: row.frames,
        rate: row.rate,
        bytes: row.bytes,
        rights: row.rights,
        data: ''
    });
/** One page of the community's animations, newest first. */
export const listCommunityAnimations = (query: string, signal?: AbortSignal, before = '') =>
    requestJson(apiPath('community/animations?' + communityParams({q: query, sort: 'newest', before})), {signal}, value =>
        readPage(value, communityAnimationResourceSchema.parse)
    );
export const communityAnimation = async (id: string, signal?: AbortSignal) =>
    communityAnimationReference(await requestJson(apiPath('community/animations/' + encodeURIComponent(id)), {signal}, communityAnimationResourceSchema.parse));
