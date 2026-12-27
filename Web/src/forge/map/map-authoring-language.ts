import {getLanguage, t} from '../../shared/i18n/i18n.ts';
import {singleTextResource, textLanguageOf, type TextLanguage} from '../text-resource.ts';

/** 工程没有创作语言字段；玩家默认文字语言不决定作者输入的语言。 */
export function mapAuthoringLanguage(locale = getLanguage()): TextLanguage {
    const language = textLanguageOf(locale);
    if (!language) throw Error('Unsupported map authoring language: ' + locale);
    return language;
}

export function defaultInteractionPrompt() {
    return singleTextResource(t('mapInteractionPoint.defaultPrompt'), mapAuthoringLanguage());
}
