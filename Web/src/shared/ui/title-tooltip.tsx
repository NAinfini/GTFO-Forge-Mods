import * as React from 'react';
import {createPortal} from 'react-dom';
import {cn} from '../lib/utils.ts';

// 站内提示接管浏览器原生 tooltip（C13）：页面上任何元素的 title 文字都改用站内样式显示——同一种浮层、
// 同一个 500ms 延迟、相邻项之间移动时立即显示、键盘聚焦也显示、最宽 240px、Esc 关闭。
// 元素第一次被指到或聚焦时，title 搬进 data-site-title，浏览器就不再画自己的黄框；没有可读文字也没有
// 名字的元素顺手拿这段文字当 aria-label，读屏器照样读得到。
// 只放短文字（名称、单位、快捷键、「原版：X」）；要多行事实的提示用 Tooltip 组件。

const OPEN_DELAY = 500,
    WARM_WINDOW = 300;

interface Shown {
    text: string;
    rect: DOMRect;
}

function claim(element: Element): string | null {
    const title = element.getAttribute('title');
    if (title !== null) {
        element.removeAttribute('title');
        if (title.trim()) {
            element.setAttribute('data-site-title', title);
            if (!element.hasAttribute('aria-label') && !element.hasAttribute('aria-labelledby') && !element.textContent?.trim())
                element.setAttribute('aria-label', title);
        }
    }
    return element.getAttribute('data-site-title');
}

function holder(target: EventTarget | null): Element | null {
    if (!(target instanceof Element)) return null;
    // 组件自己的 Tooltip 已经管着的元素不重复显示。
    const element = target.closest('[title],[data-site-title]');
    if (!element || element.closest('[data-tooltip-local]')) return null;
    return element;
}

/** 挂在站壳里一次。 */
export function TitleTooltips() {
    const [shown, setShown] = React.useState<Shown | null>(null);
    React.useEffect(() => {
        let timer = 0,
            current: Element | null = null,
            lastHidden = 0;
        const hide = () => {
            window.clearTimeout(timer);
            if (current) lastHidden = performance.now();
            current = null;
            setShown(null);
        };
        const show = (element: Element) => {
            const text = claim(element);
            if (!text) {
                hide();
                return;
            }
            if (element === current) return;
            window.clearTimeout(timer);
            current = element;
            const warm = performance.now() - lastHidden < WARM_WINDOW;
            const open = () => {
                if (current === element && element.isConnected) setShown({text, rect: element.getBoundingClientRect()});
            };
            if (warm) open();
            else {
                setShown(null);
                timer = window.setTimeout(open, OPEN_DELAY);
            }
        };
        const over = (event: PointerEvent) => {
            if (event.pointerType === 'touch') return;
            const element = holder(event.target);
            if (element) show(element);
            else if (current) hide();
        };
        const focus = (event: FocusEvent) => {
            if (document.documentElement.dataset.focusMode !== 'keyboard') return;
            const element = holder(event.target);
            if (element) show(element);
        };
        const key = (event: KeyboardEvent) => {
            if (event.key === 'Escape' && current) hide();
        };
        const down = () => {
            if (current) hide();
        };
        document.addEventListener('pointerover', over, true);
        document.addEventListener('focusin', focus, true);
        document.addEventListener('focusout', down, true);
        document.addEventListener('pointerdown', down, true);
        document.addEventListener('keydown', key, true);
        window.addEventListener('scroll', down, true);
        window.addEventListener('blur', down);
        return () => {
            window.clearTimeout(timer);
            document.removeEventListener('pointerover', over, true);
            document.removeEventListener('focusin', focus, true);
            document.removeEventListener('focusout', down, true);
            document.removeEventListener('pointerdown', down, true);
            document.removeEventListener('keydown', key, true);
            window.removeEventListener('scroll', down, true);
            window.removeEventListener('blur', down);
        };
    }, []);
    if (!shown) return null;
    return createPortal(<TitleBubble shown={shown} />, document.body);
}

// 提示气泡先不可见地量好尺寸，摆到按钮旁再显示，只淡入。`duration-*` 会连带给 transition 定时长，而 transition-property
// 默认是 all，所以这里显式关掉过渡：否则 left/top 会从量尺寸用的位置一路滑到按钮旁。
function TitleBubble({shown}: {shown: Shown}) {
    const ref = React.useRef<HTMLDivElement>(null);
    const [place, setPlace] = React.useState<{left: number; top: number; shown: Shown} | null>(null);
    React.useLayoutEffect(() => {
        const node = ref.current;
        if (!node) return;
        const {rect} = shown,
            width = node.offsetWidth,
            height = node.offsetHeight,
            margin = 8;
        let top = rect.top - height - 6;
        if (top < margin) top = rect.bottom + 6;
        const left = Math.min(window.innerWidth - width - margin, Math.max(margin, rect.left + rect.width / 2 - width / 2));
        setPlace({left, top, shown});
    }, [shown]);
    const placed = place?.shown === shown;
    return (
        <div
            ref={ref}
            role="tooltip"
            data-slot="title-tooltip"
            style={placed ? {left: place.left, top: place.top} : {left: 0, top: 0, visibility: 'hidden'}}
            className={cn(
                'pointer-events-none fixed z-(--ui-z-popup) w-max max-w-[240px] rounded-control border border-line-strong/60 bg-menu px-2 py-1 text-ui-sm text-fg-1 shadow-e3 whitespace-pre-line [overflow-wrap:anywhere] transition-none',
                placed && 'animate-in fade-in-0 duration-(--ui-dur-fast)'
            )}
        >
            {shown.text}
        </div>
    );
}
