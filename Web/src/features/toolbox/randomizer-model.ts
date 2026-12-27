// 随机器的抽取规则：一关 + 四人各五格，每格一个 32 位种子。格子的结果只由它的种子和这一格的原版池决定，
// 所以地址里带上全部种子，打开同一个链接就得到同一组结果；单格重抽只换那一格的种子，锁定的格子全部重抽时不换。

export const playerSlots = ['main', 'special', 'tool', 'melee', 'consumable'] as const;
export type PlayerSlot = (typeof playerSlots)[number];
export const rollPlayers = [1, 2, 3, 4] as const;
/** 地址里种子的顺序：先关卡，再 P1–P4 各自按 playerSlots 的顺序。 */
export type RollSlot = {kind: 'level'} | {kind: 'player'; player: number; slot: PlayerSlot};
export const rollSlots: readonly RollSlot[] = [
    {kind: 'level'},
    ...rollPlayers.flatMap(player => playerSlots.map(slot => ({kind: 'player' as const, player, slot})))
];
export const rollSlotIndex = (player: number, slot: PlayerSlot) => 1 + (player - 1) * playerSlots.length + playerSlots.indexOf(slot);

const seedPattern = /^[0-9a-z]{1,7}$/;
export const newSeed = (): number => crypto.getRandomValues(new Uint32Array(1))[0]!;
export const newRoll = (): number[] => rollSlots.map(() => newSeed());
export const encodeRoll = (seeds: readonly number[]): string => seeds.map(seed => seed.toString(36)).join('.');
/** 地址里的种子串；格数不对或有一格不是 32 位种子就当没有。 */
export function decodeRoll(value: unknown): number[] | null {
    if (typeof value !== 'string') return null;
    const parts = value.split('.');
    if (parts.length !== rollSlots.length || !parts.every(part => seedPattern.test(part))) return null;
    const seeds = parts.map(part => parseInt(part, 36));
    return seeds.every(seed => seed <= 0xffffffff) ? seeds : null;
}

/** mulberry32 的一步：同一个种子永远落在池里同一个位置。 */
export function pickIndex(seed: number, length: number): number {
    let value = (seed + 0x6d2b79f5) | 0;
    value = Math.imul(value ^ (value >>> 15), 1 | value);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return Math.floor((((value ^ (value >>> 14)) >>> 0) / 4294967296) * length);
}
export function pickFrom<T>(pool: readonly T[], seed: number): T | undefined {
    return pool.length ? pool[pickIndex(seed, pool.length)] : undefined;
}
/** 单格重抽：池里不止一件时换到另一件。 */
export function rerollSeed(seed: number, length: number): number {
    const current = pickIndex(seed, length);
    for (let attempt = 0; attempt < 64; attempt++) {
        const next = newSeed();
        if (length < 2 || pickIndex(next, length) !== current) return next;
    }
    return newSeed();
}
