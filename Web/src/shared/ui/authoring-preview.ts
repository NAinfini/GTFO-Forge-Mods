import {t} from '../i18n/i18n.ts';
import {notify} from './toast.tsx';
import './authoring-project-preview.css';
import {errorMessage} from '../../forge/json.ts';

/** 自建条目（行为、房间、敌人）只读预览的公共外壳：加载提示、取消与出错提示都在这里。
 *  画法由条目所属的功能提供（`show`），它把自己要释放的东西交给 `own`，出错时一并释放。 */
export type AuthoringPreviewShow = (host: HTMLElement, signal: AbortSignal, own: (dispose: () => void) => void) => Promise<void>;
export function mountAuthoringPreview(host: HTMLElement, show: AuthoringPreviewShow) {
    const controller = new AbortController();
    let dispose = () => {};
    host.classList.add('authoring-project-preview');
    host.textContent = t('community.loading');
    show(host, controller.signal, release => {
        dispose = release;
    }).catch(error => {
        if (!controller.signal.aborted) {
            dispose();
            dispose = () => {};
            host.replaceChildren();
            notify(errorMessage(error), {id: 'authoring-preview-error'});
        }
    });
    return () => {
        controller.abort();
        dispose();
        host.classList.remove('authoring-project-preview');
        host.replaceChildren();
    };
}
