import {notify} from './toast.tsx';
import {hasMessage, t} from '../i18n/i18n.ts';

/** 发布或上传回执的 warnings：作品照常发出，每条提示以黄色提示条告诉作者。 */
export function notifyPublishWarnings(codes: readonly string[]): void {
    for (const code of codes) {
        const key = 'community.warning.' + code;
        // 本页还没有文字的提醒码不露给玩家：给通用的一句，码记进控制台。
        if (!hasMessage(key)) console.warn('Unknown publish warning:', code);
        notify(t(hasMessage(key) ? key : 'community.warning.other'), {type: 'warning', id: 'publish-warning-' + code});
    }
}
