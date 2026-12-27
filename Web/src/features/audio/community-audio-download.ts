import {ApiError} from '../../shared/api/api.ts';
import {apiPath} from '../../forge/api-contract.ts';
import {t} from '../../shared/i18n/i18n.ts';
import type {CommunityAudioResource} from '../../forge/api-contract.ts';
import {bytesToBase64} from '../../forge/base64.ts';
import {readCustomSound, readOggVorbis, type CustomSound} from '../../forge/custom-sound.ts';

/** One community sound's published bytes. */
export async function fetchCommunityAudioBytes(id: string, signal?: AbortSignal): Promise<Uint8Array> {
    const response = await fetch(apiPath('community/audio/' + encodeURIComponent(id) + '/download'), {
        credentials: 'same-origin',
        cache: 'no-store',
        signal
    });
    if (!response.ok) throw new ApiError(response, 'REQUEST_FAILED');
    return new Uint8Array(await response.arrayBuffer());
}

/** The sound's bytes for auditioning and its facts for the reference. The work keeps only the reference: see `communitySoundReference`. */
export async function downloadCommunityAudio(resource: CommunityAudioResource, signal?: AbortSignal): Promise<CustomSound> {
    if (resource.status !== 'published') throw Error(t('customAudio.communityUnavailable'));
    const bytes = await fetchCommunityAudioBytes(resource.id, signal);
    signal?.throwIfAborted();
    const sound = readCustomSound({
        reference: {id: resource.id, revision: resource.revision},
        name: resource.name,
        bytes: resource.bytes,
        rights: resource.rights,
        ...readOggVorbis(bytes),
        data: bytesToBase64(bytes)
    });
    return sound;
}

/** What a work stores for a chosen community sound: the reference and its snapshot, no bytes. */
export const communitySoundReference = (sound: CustomSound, resource: CommunityAudioResource): CustomSound => ({
    ...sound,
    ...(resource.author ? {author: resource.author} : {}),
    data: ''
});
