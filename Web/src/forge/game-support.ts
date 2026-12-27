// 游戏端支持表（FORGE-FRAMEWORK §3.6「游戏端状态标记」）：网站上能改、但游戏里是否已经生效的能力，按能力编号记一级。
// 页面只按编号查这张表，把级别交给标记组件（shared/ui/game-support-mark.tsx），不在页面里写死。
// 数据依据游戏取证维护：取证通过就把那一项改成 verified，标记随之消失。

export type GameSupportLevel = 'not-in-game' | 'unverified' | 'approximate' | 'verified';

const table = {
    /** 装备工坊：整把枪的颜色、发光、透明度。 */
    'gear.surface.whole': 'unverified',
    /** 装备工坊：原版零件的颜色、发光、透明度。 */
    'gear.surface.part': 'unverified',
    /** 装备工坊：新加部件的独立外观尚无游戏端目标定位。 */
    'gear.surface.extra': 'not-in-game'
} as const satisfies Record<string, GameSupportLevel>;

export type GameSupportCapability = keyof typeof table;

export const gameSupportLevel = (capability: GameSupportCapability): GameSupportLevel => table[capability];
