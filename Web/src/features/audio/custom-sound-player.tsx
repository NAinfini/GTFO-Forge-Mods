import {Play, Square} from 'lucide-react';
import {t} from '../../shared/i18n/i18n.ts';
import {IconButton} from '../../shared/ui/button.tsx';
import {useCustomSoundPreview, type CustomSoundSource} from './custom-sound-preview.ts';

const text = (key: string) => t('customAudio.' + key);

/** 一段自定义声音的试听键：播放时变停止。 */
export function CustomSoundPlayer({sound, disabled}: {sound: CustomSoundSource; disabled?: boolean}) {
    const preview = useCustomSoundPreview(),
        playing = preview.playing(sound);
    return (
        <IconButton
            size="icon-sm"
            variant={playing ? 'outline' : 'ghost'}
            data-custom-sound-play=""
            data-playing={playing}
            disabled={disabled}
            label={playing ? text('stop') : text('play')}
            icon={playing ? <Square className="fill-current" /> : <Play />}
            onClick={() => preview.toggle(sound)}
        />
    );
}
