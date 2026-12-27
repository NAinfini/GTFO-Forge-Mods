import {useEffect, useSyncExternalStore} from 'react';
import {Play, Square} from 'lucide-react';
import type {AudioClip} from '../../forge/api-contract.ts';
import type {CustomSound} from '../../forge/custom-sound.ts';
import {audioPlayback} from '../audio/audio-playback.ts';
import {useCustomSoundPreview} from '../audio/custom-sound-preview.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {IconButton} from '../../shared/ui/button.tsx';

/** Audition the selected game sound without changing the behavior or its sound source. */
export function LogicAudioPreview({gameClip, disabled, onError}: {gameClip?: AudioClip; disabled: boolean; onError: (error: unknown) => void}) {
    const playback = audioPlayback(),
        shown = useSyncExternalStore(playback.subscribe, playback.getListSnapshot);
    const id = gameClip?.id;
    const playing = !!gameClip && shown.playing && shown.clip?.id === id;
    // Leaving this sound (another one selected, or the card gone) stops it if it is the one playing.
    useEffect(
        () => () => {
            const now = playback.getListSnapshot();
            if (id && now.playing && now.clip?.id === id) playback.pause();
        },
        [playback, id]
    );
    if (!gameClip) return null;
    const play = async () => {
        if (playing) {
            playback.pause();
            return;
        }
        await playback.playClip(gameClip);
        const state = playback.getSnapshot();
        if (state.error && state.clip?.id === gameClip.id) onError(Error(t('logic.soundPreviewFailed')));
    };
    return (
        <IconButton
            size="icon-sm"
            disabled={disabled}
            label={t(playing ? 'logic.soundPreviewStop' : 'logic.soundPreview')}
            icon={playing ? <Square /> : <Play />}
            data-logic-sound-preview
            data-playing={playing}
            onClick={() => void play()}
        />
    );
}

/** Audition the custom sound a play card takes. */
export function LogicCustomSoundPreview({sound, disabled}: {sound?: CustomSound; disabled: boolean}) {
    const preview = useCustomSoundPreview();
    if (!sound) return null;
    const playing = preview.playing(sound);
    return (
        <IconButton
            size="icon-sm"
            disabled={disabled}
            label={t(playing ? 'logic.soundPreviewStop' : 'logic.soundPreview')}
            icon={playing ? <Square /> : <Play />}
            data-logic-sound-preview
            data-playing={playing}
            onClick={() => preview.toggle(sound)}
        />
    );
}
