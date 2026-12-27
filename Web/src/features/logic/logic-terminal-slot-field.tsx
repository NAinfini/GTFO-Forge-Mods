import {useContext} from 'react';
import type {ForgeGraphNode, JsonValue} from '../../forge/contracts.ts';
import type {GraphDocument} from '../../forge/graph-document.ts';
import {terminalCommands} from '../../forge/map/map-level-objects.ts';
import {firstUniqueCommand, terminalOfContentCard} from '../../forge/map/map-terminal-slots.ts';
import {terminalCommandLimit} from '../../forge/map/map-terminal-layout.ts';
import type {MapProject} from '../../forge/map/map-types.ts';
import type {MenuAction} from '../../shared/ui/menu.tsx';
import {SelectField} from '../../shared/ui/select.tsx';
import {t} from '../../shared/i18n/i18n.ts';
import {HostLevelContext} from './logic-address-field.tsx';
import {FieldRow} from './logic-structured-fields.tsx';
import type {LogicWorkspaceState} from './logic-workspace.tsx';

// 「增删终端指令」卡的指令位：作者从目标终端的五条自定义指令里选「哪条指令」或一个空位，不看也不填游戏里的编号。
// 编号与终端的认法在 `forge/map/map-terminal-slots.ts`，机关放下时分配空位也用它。

const capability = 'forge.action.map.terminal_content';
const text = (key: string, params?: Record<string, unknown>) => t('logic.terminalSlot.' + key, params);
const targetTerminal = terminalOfContentCard;

export const isTerminalSlotField = (capabilityId: string, field: string) => capabilityId === capability && field === 'slot';

export interface TerminalSlotChoice {
    value: number;
    label: string;
    /** 关卡数据里这一位已有的指令名；空位没有。 */
    command?: string;
}
/** 五个指令位各一行。认得目标终端时写它的指令名、本行为加上去的指令名或「空位」；认不出时只写第几条。 */
export function terminalSlotChoices(document: GraphDocument, nodeId: string, project: MapProject | null): {choices: TerminalSlotChoice[]; known: boolean} {
    const terminal = project && targetTerminal(document, nodeId, project);
    const commands = project && terminal ? terminalCommands(project, terminal).slice(0, terminalCommandLimit) : null;
    const added = new Map<number, string>();
    if (commands)
        for (const node of document.graph.nodes)
            if (
                node.id !== nodeId &&
                node.capabilityId === capability &&
                node.parameters.operation === 'add' &&
                typeof node.parameters.slot === 'number' &&
                typeof node.parameters.name === 'string' &&
                project &&
                targetTerminal(document, node.id, project) === terminal
            )
                added.set(node.parameters.slot, node.parameters.name);
    const choices = Array.from({length: terminalCommandLimit}, (_, index): TerminalSlotChoice => {
        const value = firstUniqueCommand + index,
            number = index + 1;
        if (!commands) return {value, label: text('position', {number})};
        const command = commands[index];
        if (command) return {value, label: command, command};
        const name = added.get(value);
        return {value, label: name ? text('added', {name}) : text('free', {number})};
    });
    return {choices, known: !!commands};
}

/** 添加时只能选空位；移除、显示、隐藏时选那条指令，「名字」跟着填成它（一步撤销）。 */
export function TerminalSlotField({
    ws,
    node,
    label,
    help,
    menu
}: {
    ws: LogicWorkspaceState;
    node: ForgeGraphNode;
    label: string;
    help?: string;
    menu?: readonly MenuAction[];
}) {
    const project = useContext(HostLevelContext),
        {choices, known} = terminalSlotChoices(ws.document, node.id, project);
    const adding = node.parameters.operation === 'add',
        value = node.parameters.slot,
        chosen = choices.find(row => row.value === value);
    const mismatch =
        !adding && chosen?.command && typeof node.parameters.name === 'string' && node.parameters.name.toLowerCase() !== chosen.command.toLowerCase();
    const taken = adding && chosen?.command;
    const unknown = value !== undefined && !chosen;
    const set = (slot: number) => {
        const command = choices.find(row => row.value === slot)?.command;
        const values: Record<string, JsonValue> = {slot, ...(!adding && command ? {name: command} : {})};
        ws.runCommands(
            Object.entries(values).map(([parameter, next]) => ({
                command: 'behavior.setParameter',
                args: {node: node.id, parameter, value: JSON.stringify(next)}
            })),
            'parameter:' + node.id + ':slot'
        );
    };
    return (
        <FieldRow
            label={label}
            help={[help, !known && text('connectTerminal')].filter(Boolean).join('\n\n') || undefined}
            menu={menu}
            warning={
                unknown
                    ? text('unsupported')
                    : taken
                      ? text('taken', {name: chosen?.command})
                      : mismatch
                        ? text('nameMismatch', {name: chosen?.command})
                        : undefined
            }
            data={{'data-terminal-slot': value === undefined ? '' : String(value)}}
        >
            <SelectField
                inline
                label={label}
                disabled={ws.disabled}
                value={chosen ? String(chosen.value) : ''}
                items={[
                    {value: '', label: t('logic.unset'), disabled: true},
                    ...choices.map(row => ({value: String(row.value), label: row.label, disabled: adding && !!row.command}))
                ]}
                onValueChange={next => {
                    if (next) set(Number(next));
                }}
            />
        </FieldRow>
    );
}
