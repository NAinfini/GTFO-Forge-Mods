import {apiPath, communityAudioResourceSchema} from '../../forge/api-contract.ts';
import {createCustomSound, type CustomSound} from '../../forge/custom-sound.ts';
import {requestJson} from '../../shared/api/api.ts';
import {communityParams, readPage} from '../../shared/api/community-resources.ts';
import {listAudioLibrary, saveToAudioLibrary} from '../../shared/storage/audio-library.ts';
import {transcodeToOgg} from './audio-transcode.ts';
import {communitySoundReference, downloadCommunityAudio} from './community-audio-download.ts';

// 上传弹窗、选声音弹窗与页面命令共用：把一段声音放进本机音频库，以及按编号取社区里的一段。

/** Puts a sound in the author's audio library; the same bytes are kept once, and then the sound already there is returned. */
export async function keepSound(sound: CustomSound): Promise<{sound: CustomSound; existing: boolean}> {
    const existing = (await listAudioLibrary()).clips.find(row => row.data === sound.data);
    if (existing) return {sound: existing, existing: true};
    await saveToAudioLibrary(sound);
    return {sound, existing: false};
}
/** An audio file of any format the browser reads, converted and kept in the library as the upload dialog does. */
export const addSoundFile = async (name: string, file: ArrayBuffer) => keepSound(await createCustomSound({name, bytes: await transcodeToOgg(file)}));

/** One page of the community's sounds, newest first. */
export const listCommunitySounds = (query: string, signal?: AbortSignal, before = '') =>
    requestJson(apiPath('community/audio?' + communityParams({q: query, sort: 'newest', before})), {signal}, value =>
        readPage(value, communityAudioResourceSchema.parse)
    );
/** A published sound as a work keeps it: the reference and its facts, no bytes. */
export async function communitySound(id: string, signal?: AbortSignal): Promise<CustomSound> {
    const resource = await requestJson(apiPath('community/audio/' + encodeURIComponent(id)), {signal}, communityAudioResourceSchema.parse);
    return communitySoundReference(await downloadCommunityAudio(resource, signal), resource);
}
