import {MapField} from '../inspector/map-fields.tsx';

import {editNativeBlock} from '../../../forge/map/map-native-document.ts';
import {type NativeDataBlock, type NativeEditingDocument, type NativeGameData} from '../../../forge/map/map-native-types.ts';
import {setStartupLight, startupLight, type StartupLightState} from '../../../forge/map/map-startup-light.ts';
import type {NativeMutate} from '../inspector/map-native-editor-model.ts';

/** 主目标的数据块：开局灯光和开局增援都写在它落地时的事件与波次里。 */
export const editObjective = (draft: NativeEditingDocument, data: NativeGameData, objectiveId: number, edit: (objective: NativeDataBlock) => void): void =>
    editNativeBlock(draft, data, 'WardenObjective', objectiveId, edit);
export function StartupLightField({
    objective,
    objectiveId,
    data,
    mutate
}: {
    objective: NativeDataBlock;
    objectiveId: number;
    data: NativeGameData;
    mutate: NativeMutate;
}) {
    return (
        <MapField
            control="map-startup-panel.globalLights"
            value={startupLight(objective)}
            onCommit={next => mutate(draft => editObjective(draft, data, objectiveId, row => setStartupLight(row, next as StartupLightState)))}
        />
    );
}
