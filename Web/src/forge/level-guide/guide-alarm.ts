import english from '../../../locales/en/levelGuide.json' with {type: 'json'};
import chinese from '../../../locales/zh/levelGuide.json' with {type: 'json'};
import type {PublicText} from './guide-public.ts';

/** A translated generated name, never a classifier for the game's decorative display text. */
export function guideAlarmNameText(name: string): PublicText {
    return name === english['alarm.name.error'] ? {zh: chinese['alarm.name.error'], en: english['alarm.name.error']} : {zh: name, en: name};
}
