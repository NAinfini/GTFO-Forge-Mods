import {fnv1a32} from '../lib/hash.ts';
import {t} from '../../shared/i18n/i18n.ts';
import type {NativeGameData} from './map-native-types.ts';
/** 作品对外名字（所有者 2026-11-07）：`<作者 ID>_<作品名原文>_<游戏内最终编号>`，如 `NAinfini_快速白皮_658992720`。
 *  名字跟作品走不跟关卡走；数据块 name 与日志用这个名字。作品名取块自己的 name（作品导出时写入，复制的原版块是原块名），
 *  没有时用工程里的作者 id（`generated:<类型>:` 之后的部分），再没有用块类型。打包重新发号后，`rundown-pack` 把末段换成最终编号。 */
export function nativeBlockName(type: string, key: string | undefined, sourceName: unknown, id: number, authorId: string): string {
    const own = typeof sourceName === 'string' ? sourceName.replace(/\s+/g, ' ').trim() : '';
    const label =
        own ||
        (key === undefined || key.startsWith('block:')
            ? ''
            : key
                  .replace(/^generated:[^:]+:/, '')
                  .replace(/[^A-Za-z0-9_-]+/g, '-')
                  .replace(/^-+|-+$/g, ''));
    return `${authorId}_${(label || type).slice(0, 64)}_${id}`;
}
/** A generated number is scoped by block type and stable author identity. Collisions are errors. */
export function nativeBlockIdentity(type: string, owner: string, data: Partial<NativeGameData>, used: Set<string>) {
    const id = 0x40000000 + (fnv1a32(type + ':' + owner) & 0x3fffffff),
        key = type + ':' + id;
    if (data[type]?.Blocks.some(block => block.persistentID === id) || used.has(key))
        throw Error(t('authoringMessages.mapNativeIdentity.generated_identity_collision_908736', {value1: type, value2: owner}));
    used.add(key);
    return id;
}
