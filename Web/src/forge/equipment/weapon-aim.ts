import {isRecord, isFiniteNumber} from '../json.ts';
import {weaponNativeOriginal, type WorkshopCatalog, type WorkshopState, type WorkshopTemplate} from './workshop-data.ts';
import {weaponNativePathValue, weaponNativeTable} from './weapon-native-tables.ts';

/** 第一人称持枪的三种姿态：开镜、腰射（不开镜）、放松（久不操作后枪垂下）。 */
export type WeaponAimMode = 'zoom' | 'hip' | 'relaxed';
/** 枪相对眼睛的姿态，按游戏原值（米、度，欧拉角按 Unity 的 YXZ 顺序）；`fov` 是画枪的镜头垂直视角（度）。 */
export interface WeaponAimPose {
    mode: WeaponAimMode;
    position: readonly [number, number, number];
    euler: readonly [number, number, number];
    fov: number;
}

const poseNames: Record<WeaponAimMode, {position: string; rotation: string; fov: string}> = {
    zoom: {position: 'localPosZoom', rotation: 'localRotZoom', fov: 'ItemCameraFOVZoom'},
    hip: {position: 'localPosHip', rotation: 'localRotHip', fov: 'ItemCameraFOVDefault'},
    relaxed: {position: 'localPosRelaxed', rotation: 'localRotRelaxed', fov: 'ItemCameraFOVDefault'}
};

/** 这把枪现在持枪姿态的有效值：作者改过的值，没改就是原版表里的值。读不到持枪表（工具、消耗品）返回 undefined。
 *  开镜视角用这把枪所装瞄具的镜头视角（瞄具表里的 `GearFovZoom`），没有瞄具数字时用持枪表的开镜视角。 */
export function weaponAimPose(catalog: WorkshopCatalog, template: WorkshopTemplate, state: WorkshopState, mode: WeaponAimMode): WeaponAimPose | undefined {
    const table = weaponNativeTable('ItemFPSSettings');
    const original = table && weaponNativeOriginal(catalog, template, state, table);
    if (!original) return undefined;
    const edits = state.nativeTables?.ItemFPSSettings;
    const read = (path: string): number | undefined => {
        const edited = edits?.[path];
        const value = typeof edited === 'number' ? edited : weaponNativePathValue(original, path);
        return isFiniteNumber(value) ? value : undefined;
    };
    const names = poseNames[mode];
    const vector = (base: string): [number, number, number] | undefined => {
        const values = ['x', 'y', 'z'].map(axis => read(base + '.' + axis));
        return values.every(value => value !== undefined) ? (values as [number, number, number]) : undefined;
    };
    const position = vector(names.position),
        euler = vector(names.rotation);
    let fov = read(names.fov);
    if (mode === 'zoom') {
        const sight = weaponNativeTable('GearSightPartProperties'),
            sightRow = sight && weaponNativeOriginal(catalog, template, state, sight);
        const sightFov = sightRow && isRecord(sightRow.SightProperties) ? sightRow.SightProperties.GearFovZoom : undefined;
        const edited = state.nativeTables?.GearSightPartProperties?.GearFovZoom;
        const value = typeof edited === 'number' ? edited : sightFov;
        if (isFiniteNumber(value) && value > 0) fov = value;
    }
    if (!position || !euler || fov === undefined || !(fov > 0)) return undefined;
    return {mode, position, euler, fov};
}
