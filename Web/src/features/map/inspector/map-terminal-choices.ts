import {t} from '../../../shared/i18n/i18n.ts';
import {terminalCommandLimit} from '../../../forge/map/map-terminal-layout.ts';
import {nativeNumber, nativeObjects, nativeString} from '../../../forge/map/map-native-values.ts';
import {type NativeDataBlock} from '../../../forge/map/map-native-types.ts';
import type {NativeBlock} from '../../../forge/map/map-types.ts';

/** 终端与指令选择项由布局现算，不再直接改 `<select>` 的 option：`ChoiceField` 只接收数据，
 *  所以这里只有纯函数，没有 DOM。 */

/** 与 `ChoiceField` 的 `Choice` 同形，避免 `map-fields.tsx` 只被类型引用。 */
export interface TerminalChoice {
    value: string;
    label: string;
    disabled?: boolean;
}

const terminalPlacements = (layout: NativeDataBlock, zoneIndex: number): NativeBlock[] => {
    const zone = nativeObjects(layout.Zones).find(candidate => nativeNumber(candidate.LocalIndex) === zoneIndex);
    return nativeObjects(zone?.TerminalPlacements);
};

/** 一个终端项：编号、已用指令数。 */
function terminalChoices(layout: NativeDataBlock, zoneIndex: number): TerminalChoice[] {
    return terminalPlacements(layout, zoneIndex).map((terminal, index) => ({
        value: String(index),
        label: t('mapTerminalPicker.terminal') + (index + 1) + ' · ' + nativeObjects(terminal.UniqueCommands).length + '/' + terminalCommandLimit
    }));
}

/** 新建终端的取值：`addTerminalCommand` 把等于终端数的下标当作追加一台新终端。 */
const createTerminalValue = (layout: NativeDataBlock, zoneIndex: number) => String(terminalPlacements(layout, zoneIndex).length);

/** 终端选择项：已有终端加“新建终端并添加指令”。终端上下文里没有“新建”，所以另一个入口只给已有项。 */
export function terminalChoicesWithCreate(layout: NativeDataBlock, zoneIndex: number): TerminalChoice[] {
    return [...terminalChoices(layout, zoneIndex), {value: createTerminalValue(layout, zoneIndex), label: t('mapTerminalPicker.createTerminalAndAddCommand')}];
}

/** 指令选择项：空取值表示新建指令；终端下标越界时只留新建项。 */
export function commandChoices(layout: NativeDataBlock, zoneIndex: number, terminalIndex: number): TerminalChoice[] {
    const terminals = terminalPlacements(layout, zoneIndex),
        commands = terminalIndex >= 0 ? nativeObjects(terminals[terminalIndex]?.UniqueCommands) : [];
    return [
        {value: '', label: t('mapTerminalPicker.createANewCommand')},
        ...commands.flatMap(command => {
            const value = nativeString(command.Command);
            return value === undefined ? [] : [{value, label: value + ' · ' + t('mapTerminalPicker.addEffect')}];
        })
    ];
}
