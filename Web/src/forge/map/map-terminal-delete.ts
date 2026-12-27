import {t} from '../../shared/i18n/i18n.ts';
import {editNativeBlock} from './map-native-document.ts';
import {nativeObjects} from './map-native-values.ts';
import type {NativeEditingDocument, NativeGameData} from './map-native-types.ts';

/** 删掉区域里的一台终端（`indices=[终端序号]`），或其中一条自定义指令（`[终端序号, 指令序号]`）。
 *  终端行删掉后，按摆放身份认它的定点设备由 `submitNativeEdit` 在同一次提交里一起撤掉。 */
export function deleteTerminalRows(draft: NativeEditingDocument, data: NativeGameData, zoneId: string, indices: readonly number[]): void {
    const binding = draft.bindings.zones[zoneId];
    if (!binding) throw Error(t('map.changedProject'));
    editNativeBlock(draft, data, 'LevelLayout', draft.bindings.layouts[binding.layoutId].id, root => {
        const zone = nativeObjects(root.Zones).find(row => row.authorId === zoneId);
        if (!zone) throw Error(t('map.changedProject'));
        if (indices.length > 1) {
            const terminal = nativeObjects(zone.TerminalPlacements)[indices[0]];
            if (terminal) terminal.UniqueCommands = nativeObjects(terminal.UniqueCommands).filter((_, index) => index !== indices[1]);
        } else zone.TerminalPlacements = nativeObjects(zone.TerminalPlacements).filter((_, index) => index !== indices[0]);
    });
}
