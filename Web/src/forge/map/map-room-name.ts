import {toPosix} from '../lib/posix-path.ts';
/** Keep the native prefab's distinguishing words and variant numbers, never its catalog id or path. */
export function nativeRoomResourceName(prefab: string): string {
    return toPosix(prefab)
        .split('/')
        .at(-1)!
        .replace(/\.prefab$/i, '')
        .replace(/^geo_\d+x\d+_/i, '')
        .replaceAll('_', ' ')
        .replace(/\s+/g, ' ')
        .trim();
}
/** A native room's catalog name: its prefab's name, and for a sub-area also the area's own name. */
export const nativeRoomTemplateName = (prefab: string, areaPath?: string): string =>
    nativeRoomResourceName(prefab) + (areaPath ? ' · ' + nativeRoomResourceName(areaPath) : '');
