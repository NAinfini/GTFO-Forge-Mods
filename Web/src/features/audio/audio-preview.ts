import {audioPlayback} from './audio-playback.ts';
/** Stops the site's one audition player; the map editor calls it when a level stops or is left. */
export function stopAudioPreview() {
    audioPlayback().pause();
}
