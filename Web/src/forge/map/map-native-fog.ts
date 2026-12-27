/** 原版 `FogSettings` 块与作者雾（`FogSettings`，`map-environment.ts`）之间的唯一换算：开局雾、切换雾与循环雾
 *  都读写这一份单层模型，字段一一对应，读进来再写回不丢值。块上其它字段（环境色、噪声）原样保留。 */
import {nativeNumber, nativeObject} from './map-native-values.ts';
import type {MapProject, NativeBlock} from './map-types.ts';
import type {NativeGameData} from './map-native-types.ts';
import {t} from '../../shared/i18n/i18n.ts';
import type {FogSettings} from './map-environment.ts';

const channel = (value: unknown): number => Math.round(Math.min(1, Math.max(0, typeof value === 'number' ? value : 0)) * 255);
const hex = (value: number): string => value.toString(16).padStart(2, '0');
/** 雾流动：块上有就读出来，没有就不带，写回时也只写作者设过的。 */
function flowOf(block: NativeBlock): Partial<FogSettings> {
    const direction = nativeObject(block.DensityNoiseDirection),
        speed = nativeNumber(block.DensityNoiseSpeed),
        scale = nativeNumber(block.DensityNoiseScale);
    return {
        ...(direction
            ? {flowDirection: [nativeNumber(direction.x) ?? 0, nativeNumber(direction.y) ?? 0, nativeNumber(direction.z) ?? 0] as [number, number, number]}
            : {}),
        ...(speed !== undefined ? {flowSpeed: speed} : {}),
        ...(scale !== undefined ? {patchSize: scale} : {})
    };
}
export function readNativeFog(block: NativeBlock): FogSettings {
    const color = nativeObject(block.FogColor),
        infection = Math.max(0, nativeNumber(block.Infection) ?? 0);
    return {
        enabled: block.Enabled !== false,
        color: '#' + hex(channel(color?.r)) + hex(channel(color?.g)) + hex(channel(color?.b)),
        density: Math.max(0, nativeNumber(block.FogDensity) ?? 0),
        height: nativeNumber(block.DensityHeightAltitude) ?? 0,
        lowDensity: Math.max(0, nativeNumber(block.DensityHeightMaxBoost) ?? 0),
        lowRange: nativeNumber(block.DensityHeightRange) ?? 0,
        toxic: infection > 0,
        infectionPerSecond: infection,
        ...flowOf(block)
    };
}
export function writeNativeFog(block: NativeBlock, value: FogSettings): void {
    const c = value.color.replace('#', '').padEnd(6, '0').slice(0, 6);
    block.Enabled = value.enabled;
    block.FogColor = {
        a: nativeNumber(nativeObject(block.FogColor)?.a) ?? 1,
        r: parseInt(c.slice(0, 2), 16) / 255,
        g: parseInt(c.slice(2, 4), 16) / 255,
        b: parseInt(c.slice(4, 6), 16) / 255
    };
    block.FogDensity = value.density;
    block.DensityHeightAltitude = value.height;
    block.DensityHeightMaxBoost = value.lowDensity;
    block.DensityHeightRange = value.lowRange;
    block.Infection = value.toxic ? value.infectionPerSecond : 0;
    if (value.flowDirection) block.DensityNoiseDirection = {x: value.flowDirection[0], y: value.flowDirection[1], z: value.flowDirection[2]};
    if (value.flowSpeed !== undefined) block.DensityNoiseSpeed = value.flowSpeed;
    if (value.patchSize !== undefined) block.DensityNoiseScale = value.patchSize;
}

/** 开局雾选一个原版预设（雾值照抄、记下预设编号），0 回到自己调的雾。开局雾面板与 level.setStartup 共用。 */
export function setStartFogPreset(environment: MapProject['environment'], data: NativeGameData, id: number): void {
    if (id) {
        const block = data.FogSettings?.Blocks.find(row => row.persistentID === id);
        if (!block) throw Error(t('map.changedProject'));
        environment.fog = {...readNativeFog(block), preset: id};
    } else {
        delete environment.fog.preset;
        delete environment.fog.base;
    }
}
