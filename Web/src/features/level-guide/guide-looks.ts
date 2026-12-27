import {useMemo} from 'react';
import {useQuery} from '@tanstack/react-query';
import {
    Backpack,
    BatteryCharging,
    Blocks,
    Bug,
    CircleDot,
    ClipboardList,
    DatabaseZap,
    EyeOff,
    Flag,
    Footprints,
    GraduationCap,
    Lightbulb,
    Map as MapIcon,
    Package,
    PackageSearch,
    Power,
    PowerOff,
    RadioReceiver,
    RadioTower,
    Route,
    ScrollText,
    Siren,
    Split,
    Target,
    Timer,
    TimerReset,
    Trophy,
    type LucideIcon
} from 'lucide-react';
import {contentLooks, slotLooks, type Look} from '../../shared/visual/kinds.ts';
import type {GuideModule, guideSections} from '../../forge/level-guide/guide-source.ts';
import type {guideAchievementCategories} from '../../forge/level-guide/guide-reference.ts';
import {objectiveIcons as objectObjectiveIcons} from '../level-guide-map/guide-icons.ts';
import type {CombatTab} from './guide-combat-tabs.ts';
import {guideIndexQuery} from '../../shared/level-guide/guide-data.ts';

// 攻略页的图标与颜色只在这一张表里（DESIGN.md「含义色与图标」：一个页面自己的分组在所属文件里定义一次）。
// 机制模块是同一页里的 11 个并列类别，各取一种含义色；内容种类（敌人、武器、房间、机制）沿用全站 contentLooks 的颜色。

/** 11 个机制模块：首页卡片、左栏、模块页抬头与每关「本关用到的机制」共用。 */
export const moduleLooks: Record<GuideModule, Look> = {
    basics: {icon: GraduationCap, tone: 'guide'},
    enemies: contentLooks.enemy,
    stealth: {icon: EyeOff, tone: 'info'},
    movement: {icon: Footprints, tone: 'behavior'},
    combat: contentLooks.weapon,
    alarms: {icon: Siren, tone: 'audio'},
    progression: contentLooks.room,
    objectives: {icon: Flag, tone: 'map'},
    resources: {icon: Package, tone: 'ok'},
    advanced: {icon: Lightbulb, tone: 'mechanism'},
    bugs: {icon: Bug, tone: 'danger'}
};

/** 查阅篇章：成就与日志属于攻略色；战斗数值各页沿用装备栏位与敌人的颜色。 */
export const referenceLooks = {
    achievements: {icon: Trophy, tone: 'guide'},
    logs: {icon: ScrollText, tone: 'guide'},
    combat: contentLooks.weapon
} as const satisfies Record<string, Look>;
export const combatPageLooks: Record<CombatTab, Look> = {
    guns: slotLooks.main,
    melee: slotLooks.melee,
    tools: slotLooks.tool,
    enemies: contentLooks.enemy,
    loadouts: {icon: Backpack, tone: 'neutral'}
};

/** 成就类别：通关绿、条件挑战红、日志收藏青、隐藏琥珀；圆环、筛选与卡片图标共用。 */
export const achievementLooks: Record<(typeof guideAchievementCategories)[number], Look> = {
    progression: {icon: Flag, tone: 'ok'},
    challenge: {icon: Target, tone: 'danger'},
    collection: {icon: ScrollText, tone: 'info'},
    hidden: {icon: EyeOff, tone: 'warn'}
};

/** 每关攻略的七段与「本关成就与日志」：只有讲某种内容的段才带它的含义色，其余中性。 */
export const sectionLooks: Record<(typeof guideSections)[number] | 'references', Look> = {
    overview: {icon: ClipboardList, tone: 'guide'},
    map: {icon: MapIcon, tone: 'map'},
    route: {icon: Route, tone: 'room'},
    strategies: {icon: Split, tone: 'behavior'},
    search: {icon: PackageSearch, tone: 'model'},
    resources: {icon: Package, tone: 'ok'},
    mechanics: {icon: Blocks, tone: 'mechanism'},
    references: {icon: Trophy, tone: 'guide'}
};

/** 任务目标类型（WardenObjective 的 Type）的图标；攻略图上已有的目标物（HSU、反应堆、终端、发电机组）用同一张图标表。目标类型没有颜色。 */
const objectiveTypeIcons: Record<string, LucideIcon> = {
    HSU_FindTakeSample: objectObjectiveIcons.hsu,
    ActivateSmallHSU: Power,
    GatherSmallItems: PackageSearch,
    RetrieveBigItems: Package,
    Reactor_Startup: objectObjectiveIcons.reactor,
    Reactor_Shutdown: PowerOff,
    ClearAPath: Route,
    PowerCellDistribution: BatteryCharging,
    CentralGeneratorCluster: objectObjectiveIcons['generator-cluster'],
    TerminalUplink: RadioTower,
    CorruptedTerminalUplink: RadioReceiver,
    SpecialTerminalCommand: objectObjectiveIcons.terminal,
    GatherTerminal: DatabaseZap,
    TimedTerminalSequence: TimerReset,
    Survival: Timer
};
export const objectiveTypeIcon = (type: string): LucideIcon => objectiveTypeIcons[type] ?? CircleDot;

/** 关卡的官方顺序：攻略目录按 Rundown DataBlock 的 Rundown、等级 A–E 与等级内序号生成，这里只读它的排列，不另写顺序表。
 *  不在目录里的代号（教学关）排在最前。 */
export function useLevelOrder() {
    const index = useQuery(guideIndexQuery);
    return useMemo(() => {
        const order = new Map(
            (index.data?.rundowns ?? []).flatMap(rundown => rundown.levels.map(level => level.code)).map((code, position) => [code, position])
        );
        return (a: string, b: string) => (order.get(a) ?? -1) - (order.get(b) ?? -1);
    }, [index.data]);
}
