import * as React from 'react';
import type {ViewportAction, ViewportInputOptions} from '../ui/viewport-input/actions.ts';
import {useViewportInput, type ViewportInput} from '../ui/viewport-input/use-viewport-input.ts';
import {useEditorShellInternals} from './shell.tsx';

// 画布或视口接进外壳（FORGE-FRAMEWORK §3.6、§4.5 W1）。输入仍由共享的 useViewportInput 统一处理；这里把
// 视口里按下的撤销、重做、保存、「?」交回外壳那一份，而不是各编辑器自己接，并把视图位置登记
// 给撤销历史：撤销一笔改动时，镜头回到那一笔发生的地方。视图位置本身不进撤销栈。

export interface EditorViewportOptions<V> extends Omit<ViewportInputOptions, 'onAction'> {
    /** 其余动作（平移、选中、拖动……）照旧交给编辑器。 */
    onAction: (action: ViewportAction) => void;
    /** 现在的视图位置与怎么回到某个位置；不给就只恢复作品与选中。 */
    view?: {capture: () => V; restore: (view: V) => void};
}

const forwardedKey = {
    delete: {key: 'Delete'},
    rename: {key: 'F2'},
    copy: {key: 'c', ctrlKey: true},
    cut: {key: 'x', ctrlKey: true},
    paste: {key: 'v', ctrlKey: true},
    duplicate: {key: 'd', ctrlKey: true},
    selectAll: {key: 'a', ctrlKey: true}
} satisfies Record<string, KeyboardEventInit>;

export function useEditorViewport<V>(options: EditorViewportOptions<V>): ViewportInput {
    const shell = useEditorShellInternals();
    const latest = React.useRef(options);
    latest.current = options;
    const input = useViewportInput({
        ...options,
        onAction(action) {
            switch (action.type) {
                case 'undo':
                    shell.undo();
                    return;
                case 'redo':
                    shell.redo();
                    return;
                case 'save':
                    shell.save();
                    return;
                case 'help':
                    shell.openShortcuts();
                    return;
                // 视口按下这些键时已经拦下了按键，窗口上的命令表就收不到；交回去，同一个命令不论焦点在不在画布都一样跑。
                case 'delete':
                case 'copy':
                case 'cut':
                case 'paste':
                case 'duplicate':
                case 'selectAll':
                case 'rename':
                    window.dispatchEvent(new KeyboardEvent('keydown', forwardedKey[action.type]));
                    return;
                default:
                    latest.current.onAction(action);
            }
        }
    });
    const hasView = options.view != null;
    React.useEffect(
        () =>
            shell.registerViewport({
                view: hasView ? {capture: () => latest.current.view?.capture(), restore: view => latest.current.view?.restore(view as V)} : null,
                shortcuts: input.shortcuts
            }),
        [shell, hasView, input.shortcuts]
    );
    return input;
}
