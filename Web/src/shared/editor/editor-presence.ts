import * as React from 'react';
import {createListeners} from '../../forge/lib/listeners.ts';

// 页面上是否开着一个编辑器。站点外壳据此不画站点顶栏（编辑器自己的顶栏是唯一一条），侧栏抬头改成和编辑器顶栏一样高；
// 侧栏展开还是收起不跟着变，只听读者自己的选择。挂载即登记，卸载即撤销；用 layout effect，第一帧之前站点顶栏就已经撤掉。

let open = 0;
const {subscribe, emit} = createListeners();
const read = () => open > 0;

/** 编辑器（或自己排版的工坊页）挂载期间调用一次。 */
export function useEditorPresence(): void {
    React.useLayoutEffect(() => {
        open++;
        emit();
        return () => {
            open--;
            emit();
        };
    }, []);
}

/** 站点外壳读：现在有没有编辑器开着。 */
export function useEditorOpen(): boolean {
    return React.useSyncExternalStore(subscribe, read, () => false);
}
