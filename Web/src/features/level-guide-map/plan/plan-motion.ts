// 方块图的动效令牌：时长与缓动。时长与 ui.css 的 --ui-dur-* 对齐；缓动与 --ui-ease-* 是同一条曲线。

export const MOTION = {
    /** 最小节拍：闪一下、队员之间错开。 */
    beat: 0.12,
    /** 出现、消失、对勾。 */
    settle: 0.2,
    /** 门板收起、电梯井收缩。 */
    door: 0.6,
    /** 换步时镜头移动。 */
    camera: 0.6,
    /** 警报边框脉动一周期。 */
    pulse: 1.2,
    /** 物品从一处飞到另一处。 */
    hop: 0.25,
    /** 缩放分级跨级时的淡入淡出。 */
    fade: 0.12
} as const;

/** cubic-bezier 求值表：一次建好，播放时查表，不分配。 */
function bezierTable(x1: number, y1: number, x2: number, y2: number): Float32Array {
    const size = 257,
        table = new Float32Array(size);
    const bx = (t: number) => 3 * (1 - t) * (1 - t) * t * x1 + 3 * (1 - t) * t * t * x2 + t * t * t;
    const by = (t: number) => 3 * (1 - t) * (1 - t) * t * y1 + 3 * (1 - t) * t * t * y2 + t * t * t;
    for (let i = 0; i < size; i++) {
        const x = i / (size - 1);
        let lo = 0,
            hi = 1;
        for (let k = 0; k < 30; k++) {
            const mid = (lo + hi) / 2;
            if (bx(mid) < x) lo = mid;
            else hi = mid;
        }
        table[i] = by((lo + hi) / 2);
    }
    return table;
}
const sample = (table: Float32Array, t: number) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    const f = t * (table.length - 1),
        i = Math.floor(f);
    return table[i]! + (table[i + 1]! - table[i]!) * (f - i);
};
const standardTable = bezierTable(0.2, 0, 0, 1),
    exitTable = bezierTable(0.4, 0, 1, 1);
/** 出现、到位、镜头、门板。 */
export const easeStandard = (t: number) => sample(standardTable, t);
/** 消失。 */
export const easeExit = (t: number) => sample(exitTable, t);
export const clamp01 = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t);
/** 一段 [start, start+duration] 里的进度。 */
export const progress = (time: number, start: number, duration: number) => (duration <= 0 ? (time >= start ? 1 : 0) : clamp01((time - start) / duration));
/** 稳定的伪随机：同一输入永远同一输出，拖动时画面不跳。 */
export function hash01(a: number, b: number): number {
    let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x632be5ab, 0xc2b2ae35);
    h ^= h >>> 16;
    h = Math.imul(h, 0x7feb352d);
    h ^= h >>> 15;
    return (h >>> 0) / 4294967296;
}
