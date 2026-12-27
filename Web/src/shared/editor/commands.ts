import * as React from 'react';
import {activeModal} from '../ui/dialog-navigation.ts';
import {registerCommands, type Command} from '../lib/commands.ts';
import {matchesChord} from '../lib/shortcuts.ts';
import {isEditableTarget} from '../ui/viewport-input/use-viewport-input.ts';

// 编辑器的一份命令表：快捷键与「?」快捷键表共用撤销、重做、保存、检查、导出、面板开合和编辑器动作。
//
// 按键在整个窗口上生效，不要求画布有焦点；输入框里只放行明确允许的（Ctrl+S），其余留给输入框自己
// ——在输入框里按 Ctrl+Z 撤销的是这次输入，不是作品。弹窗只放行它明确所属编辑器的保存命令，其余按键属于弹窗。

export interface EditorCommand extends Omit<Command, 'shortcut'> {
    /** 触发它的按键，第一种写进面板与快捷键表，其余是别名（重做：Ctrl+Shift+Z 与 Ctrl+Y）。 */
    shortcuts?: readonly string[];
    /** 光标在输入框里时也响应。 */
    inFields?: boolean;
}

/** 这次按键该由哪条命令处理；没有就是 undefined。导出给测试与视口转发用。 */
function commandForKey(commands: readonly EditorCommand[], event: KeyboardEvent): EditorCommand | undefined {
    const editable = isEditableTarget(event.target);
    return commands.find(command => !command.disabledReason && (!editable || command.inFields) && command.shortcuts?.some(chord => matchesChord(event, chord)));
}

/** 登记进站点命令表（面板读它）并在窗口上响应按键。`commands` 要保持引用不变（useMemo）。 */
export function useEditorCommands(commands: readonly EditorCommand[]): void {
    React.useEffect(
        () => registerCommands(commands.map(({shortcuts, inFields: _inFields, ...command}) => ({...command, shortcut: shortcuts?.[0]}))),
        [commands]
    );
    const latest = React.useRef(commands);
    latest.current = commands;
    React.useEffect(() => {
        function onKeyDown(event: KeyboardEvent) {
            if (event.defaultPrevented || event.isComposing) return;
            const command = commandForKey(latest.current, event);
            if (!command) return;
            const modal = activeModal(),
                owner = modal?.getAttribute('data-editor-dialog');
            if (modal && (!owner || command.id !== `editor.${owner}.save`)) return;
            event.preventDefault();
            command.run();
        }
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, []);
}

export interface CommandSection {
    group: string;
    commands: readonly EditorCommand[];
}

/** 「?」快捷键表里命令那一部分：有按键的命令按组列出，顺序同登记顺序。 */
export function commandSections(commands: readonly EditorCommand[]): CommandSection[] {
    const groups = new Map<string, EditorCommand[]>();
    for (const command of commands) {
        if (!command.shortcuts?.length) continue;
        const list = groups.get(command.group);
        if (list) list.push(command);
        else groups.set(command.group, [command]);
    }
    return [...groups].map(([group, list]) => ({group, commands: list}));
}
