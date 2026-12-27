import * as React from 'react';
import {createListeners} from '../../forge/lib/listeners.ts';

// 站点导航展开还是收起：读者自己按过折叠键就听读者的，记在这台浏览器的 `forge.nav`；没按过时，桌面宽度（≥1280px）
// 默认展开，更窄的窗口默认收起，并跟着窗口宽度变。读写失败就当没按过。
// 站壳的折叠键和编辑器状态栏的「收起导航」改的是同一个值，别的标签页改了这里也跟着变。

const KEY = 'forge.nav';
const desktopQuery = '(min-width:1280px)';
const listeners = createListeners();

function stored(): boolean | null {
    try {
        const value = localStorage.getItem(KEY);
        return value === 'expanded' ? true : value === 'collapsed' ? false : null;
    } catch {
        return null;
    }
}
function read(): boolean {
    return stored() ?? matchMedia(desktopQuery).matches;
}
let expanded = read();

export function setSiteNavExpanded(next: boolean): void {
    expanded = next;
    try {
        localStorage.setItem(KEY, next ? 'expanded' : 'collapsed');
    } catch {
        /* 存不下就只管这一次 */
    }
    listeners.emit();
}

function subscribe(listener: () => void) {
    const off = listeners.subscribe(listener);
    const refresh = () => {
        const next = read();
        if (next !== expanded) {
            expanded = next;
            listener();
        }
    };
    const storage = (event: StorageEvent) => {
        if (event.key === KEY || event.key === null) refresh();
    };
    const width = matchMedia(desktopQuery);
    window.addEventListener('storage', storage);
    width.addEventListener('change', refresh);
    return () => {
        off();
        window.removeEventListener('storage', storage);
        width.removeEventListener('change', refresh);
    };
}

/** 导航是否展开。 */
export function useSiteNavExpanded(): boolean {
    return React.useSyncExternalStore(
        subscribe,
        () => expanded,
        () => false
    );
}
