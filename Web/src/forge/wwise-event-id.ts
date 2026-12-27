/** Wwise 事件名到事件编号：名字先转小写，再取 FNV-1 32 位（先乘 16777619、后异或字节，不是 FNV-1a），
 *  这与 `AK::SoundEngine::GetIDFromString` 一致。游戏原版声音的名字与编号靠它互相对应。向量：`init`→1355168291、
 *  `Play_test`→3187507146（游戏自带 3157003241.txt 里的真实记录）。 */
export function wwiseEventId(name: string): number {
    let hash = 0x811c9dc5;
    for (const byte of new TextEncoder().encode(name.toLowerCase())) {
        hash = Math.imul(hash, 0x01000193) >>> 0;
        hash = (hash ^ byte) >>> 0;
    }
    return hash;
}
