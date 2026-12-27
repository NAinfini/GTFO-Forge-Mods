import {createRoot} from 'react-dom/client';
import {CircleHelp} from 'lucide-react';
import {t} from '../../i18n/i18n.ts';
import {useLanguage} from '../../i18n/use-language.ts';
import {cn} from '../../lib/utils.ts';
import {Popover, PopoverContent, PopoverTitle, PopoverTrigger} from '../popover.tsx';

// 视口的操作说明不再常驻在画布上：画布右下角一个「?」，点开是一张操作卡片（FORGE-FRAMEWORK §3.6 提示与文案）。
// 这张卡片是最简版本，阶段二换成共用的快捷键卡片组件。
// 按钮自己吃掉 pointerdown 与滚轮，按它不会让画布开始拖动、选中或缩放。

/** 画布多半用原生监听，React 的 stopPropagation 到根上才发生、太晚；这里在按钮外层用原生监听拦下。 */
function isolateFromViewport(node: HTMLDivElement | null) {
    if (!node) return;
    const stop = (event: Event) => event.stopPropagation();
    const names = ['pointerdown', 'mousedown', 'wheel', 'dblclick', 'contextmenu'] as const;
    for (const name of names) node.addEventListener(name, stop);
    return () => {
        for (const name of names) node.removeEventListener(name, stop);
    };
}

export function ViewportHelp({mode, inline = false, className = ''}: {mode: 'scene' | 'model'; inline?: boolean; className?: string}) {
    useLanguage();
    return (
        <div
            data-viewport-help={mode}
            ref={isolateFromViewport}
            className={cn(inline ? 'flex' : 'absolute right-3 bottom-3 z-(--ui-z-floating) flex', className)}
        >
            <Popover>
                <PopoverTrigger
                    aria-label={t('controls.viewportHelp')}
                    data-slot="viewport-help-trigger"
                    className="flex size-8 cursor-pointer items-center justify-center rounded-full border border-line bg-popover/90 text-fg-2 shadow-e2 outline-none transition-colors duration-(--ui-dur-fast) hover:bg-hover hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-accent data-popup-open:text-accent-ink [&_svg]:size-4"
                >
                    <CircleHelp aria-hidden="true" />
                </PopoverTrigger>
                <PopoverContent side="top" align="end" className="w-[min(22rem,calc(100vw-2rem))] gap-2">
                    <PopoverTitle>{t('controls.viewportHelp')}</PopoverTitle>
                    <ul data-slot="viewport-help-card" className="m-0 grid list-none gap-1.5 p-0 text-ui-sm text-fg-2">
                        <li>{t(mode === 'scene' ? 'controls.viewportScene' : 'controls.viewportModel')}</li>
                        <li>{t('controls.viewportCommon')}</li>
                        <li className="pointer-fine:hidden">{t('controls.viewportTouch')}</li>
                    </ul>
                </PopoverContent>
            </Popover>
        </div>
    );
}

/** Non-React previews mount the same button and language subscription. */
export function mountViewportHelp(host: HTMLElement, mode: 'scene' | 'model'): () => void {
    const element = document.createElement('div');
    host.append(element);
    const root = createRoot(element);
    root.render(<ViewportHelp mode={mode} />);
    return () => {
        element.remove();
        queueMicrotask(() => root.unmount());
    };
}
