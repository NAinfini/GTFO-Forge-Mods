import type {MapExpedition, MapRundown, RundownTierUnlock} from './map-document.ts';
import {expeditionTiers, rundownLevelSlots, type RundownLevelSlot} from './map-rundown.ts';
import {nativeEnum} from './native-schema.ts';

/** open 一开始就能玩；locked 一直锁着；tier 跟层级门槛走；after 通关指定的那关后打开。 */
export type LevelUnlockWhen = 'open' | 'locked' | 'tier' | 'after';
export interface LevelUnlock {
    when: LevelUnlockWhen;
    /** `when: 'after'` 时要先通关的那关（同一 Rundown 里另一关的 id）。 */
    after?: string;
    /** 锁着时在选关页上不显示。 */
    hidden?: boolean;
}
export const levelUnlockModes: readonly LevelUnlockWhen[] = ['open', 'locked', 'tier', 'after'];
export const unlockPresets = ['open', 'locked', 'chain', 'tiers', 'original'] as const;
export type UnlockPreset = (typeof unlockPresets)[number];
type UnlockRundown = Pick<MapRundown, 'tiers' | 'expeditions' | 'tierUnlock'>;

export const levelUnlock = (entry: Pick<MapExpedition, 'unlock'>): LevelUnlock => entry.unlock ?? {when: 'open'};

/** 按选关页的顺序（A1、A2…B1…）排好的关卡。 */
export function levelsInMenuOrder<T extends UnlockRundown>(rundown: T): T['expeditions'] {
    const slots = rundownLevelSlots(rundown),
        rank = (id: string) => {
            const slot = slots.get(id);
            return slot ? expeditionTiers.indexOf(slot.tier) * 1000 + slot.index : Number.MAX_SAFE_INTEGER;
        };
    return [...rundown.expeditions].sort((a, b) => rank(a.id) - rank(b.id));
}

const same = (a: LevelUnlock, b: LevelUnlock) => a.when === b.when && (a.after ?? '') === (b.after ?? '') && !!a.hidden === !!b.hidden;
/** 每种预设给每关的写法（按选关顺序）。 */
function presetLevels(preset: UnlockPreset, ordered: readonly MapExpedition[]): LevelUnlock[] {
    return ordered.map((entry, index): LevelUnlock => {
        if (preset === 'open') return {when: 'open'};
        if (preset === 'locked') return {when: 'locked'};
        if (preset === 'tiers') return {when: 'tier'};
        if (index === 0) return {when: 'open'};
        return {when: 'after', after: ordered[index - 1].id, ...(preset === 'original' ? {hidden: true} : {})};
    });
}

/** 数据现在是哪种预设；对不上任何一种就是自定义。 */
export function unlockPreset(rundown: UnlockRundown): UnlockPreset | 'custom' {
    const ordered = levelsInMenuOrder(rundown),
        tiered = Object.keys(rundown.tierUnlock ?? {}).length > 0;
    for (const preset of unlockPresets) {
        if (tiered !== (preset === 'tiers')) continue;
        const wanted = presetLevels(preset, ordered);
        if (ordered.every((entry, index) => same(levelUnlock(entry), wanted[index]))) return preset;
    }
    return 'custom';
}

/** 上一层及更早各层的关卡数：「按层」预设默认要求打完前面所有层的主线才开下一层；没有关卡的层不设门槛。 */
function defaultTierUnlock(ordered: readonly MapExpedition[]): MapRundown['tierUnlock'] {
    const result: NonNullable<MapRundown['tierUnlock']> = {};
    let before = 0;
    for (const tier of expeditionTiers) {
        const count = ordered.filter(entry => entry.project.native?.tier === tier).length;
        if (tier !== 'A' && before > 0 && count > 0)
            result[tier as 'B' | 'C' | 'D' | 'E'] = {MainSectors: before, SecondarySectors: 0, ThirdSectors: 0, AllClearedSectors: 0};
        before += count;
    }
    return result;
}

/** 把预设写进 Rundown（在编辑副本上改）：每关的 `unlock` 和层级门槛一起换掉；「按层」保留作者已经填过的门槛。 */
export function applyUnlockPreset(rundown: UnlockRundown, preset: UnlockPreset): void {
    const ordered = levelsInMenuOrder(rundown),
        wanted = presetLevels(preset, ordered);
    ordered.forEach((entry, index) => {
        const unlock = wanted[index];
        if (unlock.when === 'open' && !unlock.hidden) delete entry.unlock;
        else entry.unlock = unlock;
    });
    if (preset !== 'tiers') delete rundown.tierUnlock;
    else if (!Object.keys(rundown.tierUnlock ?? {}).length) {
        const tiers = defaultTierUnlock(ordered);
        if (tiers && Object.keys(tiers).length) rundown.tierUnlock = tiers;
    }
}

/** 层级门槛开着时，整层满足条件就整层打开，这一层里单关的「一直锁着」「通关某关后」不再起作用（原版就是这样算的）。 */
export function tierOverridesLevelLocks(rundown: UnlockRundown): boolean {
    return Object.keys(rundown.tierUnlock ?? {}).length > 0 && rundown.expeditions.some(entry => ['locked', 'after'].includes(levelUnlock(entry).when));
}

function accessibility(name: string): number {
    const value = nativeEnum('eExpeditionAccessibility')?.members.find(member => member.name === name)?.value;
    if (value === undefined) throw Error(`eExpeditionAccessibility.${name} is missing from the native schema.`);
    return value;
}
const nativeAccess: Record<LevelUnlockWhen, string> = {open: 'AlwaysAllow', locked: 'AlwayBlock', tier: 'Normal', after: 'UnlockedByExpedition'};
const noRequirement: RundownTierUnlock = {MainSectors: 0, SecondarySectors: 0, ThirdSectors: 0, AllClearedSectors: 0};

export function mtfoRecordedLevels(rundown: Pick<MapRundown, 'expeditions' | 'tierUnlock'>): ReadonlySet<string> {
    const levels = rundown.expeditions.filter(entry => entry.exportEnabled !== false);
    const enabled = new Set(levels.map(entry => entry.id));
    const recorded = new Set<string>();
    for (const {id, project, unlock} of levels) {
        if (project.native?.levelFields.ExcludeFromProgression === false) recorded.add(id);
        if (unlock?.when === 'after' && unlock.after && enabled.has(unlock.after)) recorded.add(unlock.after);
    }
    // 原版层级门槛累计整份 Rundown 的通关数。
    for (const tier of tierUnlockTiers) {
        const requirement = rundown.tierUnlock?.[tier];
        if (requirement && Object.values(requirement).some(count => count > 0) && levels.some(entry => entry.project.native?.tier === tier)) return enabled;
    }
    return recorded;
}

/** 关卡块里由 Rundown 的「关卡怎么解锁」决定、导出时覆盖的字段：单关设置（界面与命令）不再给它们入口。 */
export const rundownDecidedUnlockFields = ['Accessibility', 'UnlockedByExpedition', 'CustomProgressionLock', 'HideOnLocked'] as const;

/** 一关写进原版关卡块的解锁字段。`slots` 是这次导出的槽位：要先通关的那关没有导出时，这关不上锁。 */
export function nativeLevelUnlock(entry: Pick<MapExpedition, 'unlock'>, slots: ReadonlyMap<string, RundownLevelSlot>, recorded?: boolean) {
    const unlock = levelUnlock(entry),
        target = unlock.when === 'after' && unlock.after ? slots.get(unlock.after) : undefined,
        when: LevelUnlockWhen = unlock.when === 'after' && !target ? 'open' : unlock.when;
    return {
        Accessibility: accessibility(nativeAccess[when]),
        CustomProgressionLock: {...noRequirement},
        ...(recorded === undefined ? {} : {ExcludeFromProgression: !recorded}),
        ...(target ? {UnlockedByExpedition: {Tier: expeditionTiers.indexOf(target.tier) + 1, Exp: target.index}} : {}),
        HideOnLocked: when !== 'open' && !!unlock.hidden
    };
}

/** 原版 Rundown 块的层级门槛：作者写了任何一层就启用，没写的层不设门槛。 */
export function nativeTierUnlock(rundown: Pick<MapRundown, 'tierUnlock'>) {
    const set = rundown.tierUnlock ?? {};
    return {
        UseTierUnlockRequirements: Object.keys(set).length > 0,
        ...Object.fromEntries(
            (['A', ...tierUnlockTiers] as const).map(tier => ['ReqToReachTier' + tier, {...noRequirement, ...(tier === 'A' ? {} : set[tier])}])
        )
    };
}

/** 改一关的解锁：开着又不隐藏就不存。选关页每关一行与 `rundown.setUnlocks` 共用；没有这关返回 false。 */
export function setLevelUnlock(rundown: UnlockRundown, id: string, change: (unlock: LevelUnlock) => LevelUnlock): boolean {
    const entry = rundown.expeditions.find(level => level.id === id);
    if (!entry) return false;
    const unlock = change(levelUnlock(entry));
    if (unlock.when === 'open' && !unlock.hidden) delete entry.unlock;
    else entry.unlock = unlock;
    return true;
}
/** 换一关的解锁方式：隐藏跟着走（开着的不隐藏），「通关后」默认接选关顺序上的前一关。 */
export function chooseLevelUnlock(rundown: UnlockRundown, id: string, when: LevelUnlockWhen): boolean {
    const ordered = levelsInMenuOrder(rundown);
    return setLevelUnlock(rundown, id, current => {
        if (when !== 'after') return {when, ...(current.hidden && when !== 'open' ? {hidden: true} : {})};
        const at = ordered.findIndex(level => level.id === id),
            after = (ordered[at - 1] ?? ordered.find(level => level.id !== id))?.id;
        return after ? {when, after, ...(current.hidden ? {hidden: true} : {})} : current;
    });
}
export const tierUnlockTiers = ['B', 'C', 'D', 'E'] as const;
export const tierUnlockFields = ['MainSectors', 'SecondarySectors', 'ThirdSectors'] as const;
/** 层级门槛：通关几关主线 / 次要 / 超载才开这一层；全是 0 就不存。 */
export function setTierUnlock(
    rundown: Pick<MapRundown, 'tierUnlock'>,
    tier: (typeof tierUnlockTiers)[number],
    field: (typeof tierUnlockFields)[number],
    count: number
): void {
    const row = {...noRequirement, ...rundown.tierUnlock?.[tier]};
    row[field] = count;
    const tiers = {...rundown.tierUnlock};
    if (Object.values(row).some(value => value > 0)) tiers[tier] = row;
    else delete tiers[tier];
    if (Object.keys(tiers).length) rundown.tierUnlock = tiers;
    else delete rundown.tierUnlock;
}
