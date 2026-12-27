import {fetchDimensionBaselines} from '../../shared/render/dimension-baseline-data.ts';
import {loadNativeTables} from '../../forge/map/editor-game-data.ts';
import type {NativeGameData} from '../../forge/map/map-native-types.ts';

/** 迷雾预览要读的原版数据块与维度基线；迷雾页签和攻略头部的雾句子共用。 */
export async function loadFog(signal: AbortSignal) {
    const [library, data] = await Promise.all([
        fetchDimensionBaselines(signal),
        loadNativeTables(['Rundown', 'Dimension', 'LevelLayout', 'WardenObjective', 'FogSettings', 'Item'], signal)
    ]);
    return {library, data: data as NativeGameData};
}
