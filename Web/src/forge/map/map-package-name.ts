/** 安装包名按 Rundown 名字自动生成：名字里的英文单词和数字连成大驼峰（「Mine Shaft 2」→ `MineShaft2`）；
 *  名字里没有英文或数字时（全中文），用名字算一个稳定的短码（`Rundown_3f2a9c1b`），同名永远同码。
 *  结果总是合法的包名（英文字母、数字、下划线，最多 128 个字符）。 */
export function defaultPackageName(rundown: {name: string}): string {
    const words = rundown.name.match(/[A-Za-z0-9]+/g) ?? [];
    const joined = words
        .map(word => word[0]!.toUpperCase() + word.slice(1))
        .join('')
        .slice(0, 128);
    if (joined) return joined;
    return 'Rundown_' + shortCode(rundown.name);
}
/** FNV-1a 32 位：只为得到稳定的短码，不作安全用途。 */
export function shortCode(text: string): string {
    let hash = 0x811c9dc5;
    for (const char of text) {
        hash ^= char.codePointAt(0)!;
        hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(16).padStart(8, '0');
}
