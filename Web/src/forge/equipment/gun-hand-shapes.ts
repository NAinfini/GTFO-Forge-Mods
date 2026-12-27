import shapes from './gun-hand-shapes.generated.json' with {type: 'json'};

// 原版枪的手型：每个前部、机匣、枪托带的左右手抓握动画（`Tools/Forge/build-gun-hand-shapes.ts` 从原版数据生成）。
// 一把枪的手型按 前部→机匣→枪托 取最后一个非空的，与游戏相同；作者在 `handShapes` 里选的只改手型，不改手贴枪的位置。

export type HandSide = 'left' | 'right';
export interface HandShapeRow {
    anim: string;
    family: string;
    gears: readonly number[];
}
export const gunHandShapes: Readonly<Record<HandSide, readonly HandShapeRow[]>> = shapes;
const partHands: Readonly<Record<string, readonly string[]>> = shapes.parts;

/** 这组零件自己的左右手型；没有带手型的零件时是空字符串。 */
export function gunOwnHands(parts: Readonly<Record<string, string | null>>): Record<HandSide, string> {
    let left = '',
        right = '';
    for (const slot of ['front', 'receiver', 'stock']) {
        const row = partHands[parts[slot] ?? ''];
        if (row?.[0]) left = row[0];
        if (row?.[1]) right = row[1];
    }
    return {left, right};
}
export const isGunHandShape = (side: HandSide, anim: string) => gunHandShapes[side].some(row => row.anim === anim);

/** 换一只手的手型；选回这组零件自己的手型或传 undefined 就是不改。 */
export function withHandShape<T extends {parts: Readonly<Record<string, string | null>>; handShapes?: {left?: string; right?: string} | undefined}>(
    state: T,
    side: HandSide,
    anim: string | undefined
): T {
    const {[side]: _old, ...kept} = state.handShapes ?? {};
    const next = anim === undefined || anim === gunOwnHands(state.parts)[side] ? kept : {...kept, [side]: anim};
    const {handShapes: _gone, ...rest} = state;
    return (Object.keys(next).length ? {...rest, handShapes: next} : rest) as T;
}
