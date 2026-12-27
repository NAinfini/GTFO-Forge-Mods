import * as React from 'react';
import {ArrowLeft} from 'lucide-react';
import {t} from '../i18n/i18n.ts';
import {Button} from '../ui/button.tsx';

// 行为覆盖层容器（FORGE-FRAMEWORK §3.6、§4.5 W1）：从对象的「触发」页打开挂在它身上的行为时，行为画布
// 铺满编辑区，顶上一条「← 回到〈宿主名〉」与保存状态。它不是路由跳转：宿主作品、选中和撤销历史都还在，
// 覆盖层里的每一笔改动走宿主的同一条历史，回到宿主后一次撤销就能退回。里面的画布由宿主的编辑器定义给出。

export interface BehaviorHost<D, C> {
    /** 覆盖层顶上「回到〈宿主名〉」里的名字，例如「这扇门」「卡莎」。 */
    hostName: (document: D, target: string) => string;
    /** 覆盖层的内容：宿主作品里那一份行为，读写都经 context.edit。 */
    render: (target: string, context: C) => React.ReactNode;
}

export interface BehaviorOverlayProps {
    hostName: string;
    /** 顶栏那一份保存状态，原样放在这里，读者不用离开覆盖层也看得到。 */
    saveState: React.ReactNode;
    /** 撤销与重做，同宿主一条历史。 */
    history: React.ReactNode;
    onBack: () => void;
    children: React.ReactNode;
}

export function BehaviorOverlay({hostName, saveState, history, onBack, children}: BehaviorOverlayProps) {
    const back = React.useRef<HTMLButtonElement>(null);
    // 打开时把焦点交给「回到…」，读者按 Tab 就进画布；关闭时外壳把焦点还给打开它的那一行。
    React.useEffect(() => {
        // The template picker and the property drawer restore focus as their closing
        // popups unmount. Hand it over after those owners have left the DOM.
        const handoff = () => {
            if (document.querySelector('[data-slot=dialog-content],[data-slot=alert-dialog-content]')) return;
            back.current?.focus();
            observer.disconnect();
        };
        const observer = new MutationObserver(handoff);
        observer.observe(document.body, {childList: true, subtree: true});
        handoff();
        return () => observer.disconnect();
    }, []);
    return (
        <section
            data-slot="editor-behavior-overlay"
            role="region"
            aria-label={t('editorShell.behaviorOf', {host: hostName})}
            className="absolute inset-0 z-(--ui-z-sticky) flex min-h-0 flex-col bg-page"
        >
            <header className="flex h-topbar shrink-0 items-center gap-2 border-b border-line bg-chrome px-2">
                <Button ref={back} variant="ghost" onClick={onBack}>
                    <ArrowLeft />
                    {t('editorShell.backTo', {host: hostName})}
                </Button>
                <span className="min-w-0 flex-1" />
                {history}
                {saveState}
            </header>
            <div data-slot="editor-behavior-overlay-body" className="relative min-h-0 flex-1">
                {children}
            </div>
        </section>
    );
}
