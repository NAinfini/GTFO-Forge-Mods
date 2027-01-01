import * as React from 'react';
import {createListeners} from '../../forge/lib/listeners.ts';

// 站点导航展开还是收起：站点页面与编辑器各记各的（`forge.nav`、`forge.nav.editor`），读者按过折叠键就听读者的。
// 没按过时，站点页面在桌面宽度（≥1280px）默认展开、更窄默认收起，跟着窗口宽度变；编辑器里默认收起，宽度留给画布。
// 读写失败就当没按过；别的标签页改了这里也跟着变。

const key = (editor: boolean) => (editor ? 'forge.nav.editor' : 'forge.nav');
const desktopQuery = '(min-width:1280px)';
const listeners = createListeners();

function stored(editor: boolean): boolean | null {
    try {
        const value = localStorage.getItem(key(editor));
        return value === 'expanded' ? true : value === 'collapsed' ? false : null;
    } catch {
        return null;
    }
}
function read(editor: boolean): boolean {
    return stored(editor) ?? (!editor && matchMedia(desktopQuery).matches);
}
const expanded = {site: read(false), editor: read(true)};

export function setSiteNavExpanded(next: boolean, editor: boolean): void {
    expanded[editor ? 'editor' : 'site'] = next;
    try {
        localStorage.setItem(key(editor), next ? 'expanded' : 'collapsed');
    } catch {
        /* 存不下就只管这一次 */
    }
    listeners.emit();
}

function subscribe(listener: () => void) {
    const off = listeners.subscribe(listener);
    const refresh = () => {
        expanded.site = read(false);
        expanded.editor = read(true);
        listener();
    };
    const storage = (event: StorageEvent) => {
        if (event.key === null || event.key === key(false) || event.key === key(true)) refresh();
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

/** 导航是否展开；`editor`：现在开着编辑器。 */
export function useSiteNavExpanded(editor: boolean): boolean {
    return React.useSyncExternalStore(
        subscribe,
        () => (editor ? expanded.editor : expanded.site),
        () => false
    );
}
