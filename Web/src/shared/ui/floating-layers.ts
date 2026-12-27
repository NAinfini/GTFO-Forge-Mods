import * as React from 'react';

// 浮层菜单与弹窗的先后（FORGE-FRAMEWORK §3.6）：弹窗一打开，页面上开着的菜单全部收起。菜单的层级在弹窗之上，
// 弹窗由快捷键、脚本或计时打开时菜单收不到「点在外面」，不收就会浮在弹窗上，Esc 也只关到弹窗、留下菜单。
// 开着的菜单在这里登记一个「收起」，弹窗打开时逐个调用；收起走 Base UI 的 actionsRef，受控的调用方照常收到 onOpenChange(false)。
// 气泡（Popover）不登记：气泡里可以挂着它自己打开的弹窗，收起气泡会把那个弹窗一起卸掉；菜单项点下去菜单本来就收起，没有这个问题。

const closers = new Set<() => void>();

/** 弹窗打开时调用：收起页面上所有开着的菜单。 */
export function closeFloatingLayers(): void {
    for (const close of [...closers]) close();
}

/**
 * 下拉列表左右不越过触发框所在的面板（侧栏、属性栏这类自己滚动的列），不盖到旁边的 3D 视图上；上下仍按整个视口，
 * 短面板里的列表照样能往下展开。打开时取一次：返回给 Base UI 定位器的 collisionBoundary，没有这样的面板时按视口。
 */
export function panelBoundary(anchor: Element | null): {x: number; y: number; width: number; height: number} | undefined {
    for (let node = anchor?.parentElement; node && node !== document.body; node = node.parentElement) {
        if (!/(auto|scroll)/.test(getComputedStyle(node).overflowY) || node.clientWidth < 240) continue;
        const rect = node.getBoundingClientRect();
        return {x: rect.left, y: 0, width: rect.width, height: window.innerHeight};
    }
    return undefined;
}

type OpenChange<D> = ((open: boolean, details: D) => void) | undefined;

/** 菜单的根用它：返回要交给 Base UI 根的 `actionsRef` 与包了一层的 `onOpenChange`。开着时登记收起。 */
export function useFloatingLayer<A extends {close: () => void}, D>(open: boolean | undefined, onOpenChange: OpenChange<D>, defaultOpen = false) {
    const actionsRef = React.useRef<A | null>(null);
    const [own, setOwn] = React.useState(defaultOpen);
    const shown = open ?? own;
    React.useEffect(() => {
        if (!shown) return;
        const close = () => actionsRef.current?.close();
        closers.add(close);
        return () => {
            closers.delete(close);
        };
    }, [shown]);
    const change = React.useCallback(
        (next: boolean, details: D) => {
            setOwn(next);
            onOpenChange?.(next, details);
        },
        [onOpenChange]
    );
    return {actionsRef, onOpenChange: change};
}
