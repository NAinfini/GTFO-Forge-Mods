import * as React from 'react';

/** 一个滚动容器轮流显示几页（右栏页签、左栏各页）时，每页记住自己的滚动位置：换回来停在原处，
 *  第一次打开从顶上开始。`reset` 变了（换了选中的对象）就全部忘掉。 */
export function useScrollMemory<T extends HTMLElement>(key: string, reset?: unknown) {
    const ref = React.useRef<T | null>(null);
    const positions = React.useRef(new Map<string, number>());
    const current = React.useRef(key);
    current.current = key;
    const subject = React.useRef(reset);
    if (!Object.is(subject.current, reset)) {
        subject.current = reset;
        positions.current.clear();
    }
    React.useLayoutEffect(() => {
        const node = ref.current;
        if (node) node.scrollTop = positions.current.get(key) ?? 0;
    }, [key, reset]);
    const onScroll = React.useCallback((event: React.UIEvent<HTMLElement>) => {
        positions.current.set(current.current, event.currentTarget.scrollTop);
    }, []);
    return {ref, onScroll};
}

/** 放不下、可横向滑的一排页签：打开、换页或宽度变化后，让选中的那一格完整露出来。
 *  Base UI 的页签在注册时会把列表滚到别的格子（英文页名在 320px 右栏里放不下时，第一格被卷走一半）。 */
export function useRevealActiveTab<T extends HTMLElement>(active: string) {
    const ref = React.useRef<T | null>(null);
    React.useEffect(() => {
        const list = ref.current;
        if (!list) return;
        let frame = 0;
        const reveal = () => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(() => {
                const tab = list.querySelector<HTMLElement>('[role=tab][data-active]');
                if (!tab) return;
                const style = getComputedStyle(list);
                const start = tab.offsetLeft - parseFloat(style.paddingLeft),
                    end = tab.offsetLeft + tab.offsetWidth + parseFloat(style.paddingRight);
                if (start < list.scrollLeft) list.scrollLeft = start;
                else if (end > list.scrollLeft + list.clientWidth) list.scrollLeft = end - list.clientWidth;
            });
        };
        reveal();
        const observer = new ResizeObserver(reveal);
        observer.observe(list);
        return () => {
            cancelAnimationFrame(frame);
            observer.disconnect();
        };
    }, [active]);
    return ref;
}
