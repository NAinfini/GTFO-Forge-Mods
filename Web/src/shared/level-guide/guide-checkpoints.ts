import type {PublicCheckpoint, PublicObject} from '../../forge/level-guide/guide-public.ts';
import {isRecord} from '../../forge/json.ts';

// 位置检查点的答案：玩家在页面上选定随机物品在哪个区域、排除查过没有的区域。
// 攻略页与攻略图共用同一份进度（每关一份，存在本机），检查点的答案同时写进地址的 # 部分，队友打开同一链接看到同样的答案。

/** picks：检查点 id → 选定的候选区域地址；ruledOut：检查点 id → 查过「这里没有」的候选区域。 */
export type GuideProgress = {picks: Record<string, string>; ruledOut: Record<string, string[]>};
export const emptyProgress = (): GuideProgress => ({picks: {}, ruledOut: {}});

export function checkpointIndex(steps: readonly {checkpoints: PublicCheckpoint[]}[]): Map<string, PublicCheckpoint> {
    return new Map(steps.flatMap(step => step.checkpoints).map(checkpoint => [checkpoint.id, checkpoint]));
}

/** 还没排除的候选。 */
const remainingCandidates = (checkpoint: PublicCheckpoint, progress: GuideProgress) =>
    checkpoint.candidates.filter(candidate => !progress.ruledOut[checkpoint.id]?.includes(candidate.zone.address));

/** 检查点的答案：玩家选定的区域；没选但只剩一个没排除的候选时就是它；否则还不知道。 */
export function checkpointAnswer(checkpoint: PublicCheckpoint, progress: GuideProgress): string | null {
    const pick = progress.picks[checkpoint.id];
    if (pick && checkpoint.candidates.some(candidate => candidate.zone.address === pick)) return pick;
    const left = remainingCandidates(checkpoint, progress);
    return left.length === 1 ? left[0]!.zone.address : null;
}

/** 地图一次只去一个位置；距离由地图按队伍当前位置计算，同距按区域地址稳定排序。正文仍用 resolveObject 列出全部候选。 */
export function checkpointDestination(
    checkpoint: PublicCheckpoint,
    progress: GuideProgress,
    distance: (zone: string) => number
): PublicCheckpoint['candidates'][number] | undefined {
    const answer = checkpointAnswer(checkpoint, progress);
    if (answer) return checkpoint.candidates.find(candidate => candidate.zone.address === answer);
    return remainingCandidates(checkpoint, progress).sort(
        (a, b) => distance(a.zone.address) - distance(b.zone.address) || a.zone.address.localeCompare(b.zone.address, 'en', {numeric: true})
    )[0];
}

/** 流程里的对象换成实际对象：固定对象原样；检查点有答案时换成那个区域（或它的门），没有答案时是全部剩余候选。 */
export function resolveObject(
    object: PublicObject,
    index: ReadonlyMap<string, PublicCheckpoint>,
    progress: GuideProgress
): {objects: PublicObject[]; resolved: boolean} {
    if (object.kind !== 'checkpoint') return {objects: [object], resolved: true};
    const checkpoint = index.get(object.checkpoint);
    if (!checkpoint) return {objects: [], resolved: false};
    const answer = checkpointAnswer(checkpoint, progress);
    const candidates = answer ? checkpoint.candidates.filter(candidate => candidate.zone.address === answer) : remainingCandidates(checkpoint, progress);
    return {objects: candidates.map(candidate => (object.door && candidate.door ? candidate.door : candidate.zone)), resolved: !!answer};
}

/** 正文里的 {<id>} 换成答案区域；没有答案时换成剩余候选「ZONE 20 / ZONE 21」。 */
export function fillCheckpoints(
    text: string,
    index: ReadonlyMap<string, PublicCheckpoint>,
    progress: GuideProgress,
    label: (object: PublicObject) => string
): string {
    return text.replace(/\{([a-z0-9]+(?:-[a-z0-9]+)*)\}/g, (whole, id: string) => {
        const checkpoint = index.get(id);
        if (!checkpoint) return whole;
        return resolveObject({kind: 'checkpoint', address: 'checkpoint/' + id, checkpoint: id, door: false}, index, progress)
            .objects.map(label)
            .join(' / ');
    });
}

/** 进度的修改：选定答案（再点一次取消）、标记「这里没有」（再点一次撤销）、重置一个检查点。 */
export const progressActions = {
    pick: (progress: GuideProgress, id: string, zone: string): GuideProgress => {
        const picks = {...progress.picks};
        if (picks[id] === zone) delete picks[id];
        else picks[id] = zone;
        return {...progress, picks, ruledOut: {...progress.ruledOut, [id]: (progress.ruledOut[id] ?? []).filter(entry => entry !== zone)}};
    },
    ruleOut: (progress: GuideProgress, id: string, zone: string): GuideProgress => {
        const list = progress.ruledOut[id] ?? [],
            next = list.includes(zone) ? list.filter(entry => entry !== zone) : [...list, zone];
        const picks = {...progress.picks};
        if (picks[id] === zone) delete picks[id];
        return {...progress, picks, ruledOut: {...progress.ruledOut, [id]: next}};
    },
    reset: (progress: GuideProgress, id: string): GuideProgress => {
        const picks = {...progress.picks},
            ruledOut = {...progress.ruledOut};
        delete picks[id];
        delete ruledOut[id];
        return {...progress, picks, ruledOut};
    }
};

/** 已经排除或被答案排除的候选区域：图上淡化并画虚线。 */
export function excludedZones(index: ReadonlyMap<string, PublicCheckpoint>, progress: GuideProgress): Map<string, string[]> {
    const result = new Map<string, string[]>();
    for (const checkpoint of index.values()) {
        const answer = checkpointAnswer(checkpoint, progress);
        const zones = checkpoint.candidates
            .map(candidate => candidate.zone.address)
            .filter(zone => (answer ? zone !== answer : progress.ruledOut[checkpoint.id]?.includes(zone)));
        if (zones.length) result.set(checkpoint.id, zones);
    }
    return result;
}

const storageKey = (level: string) => 'gtfo-forge.level-guide.progress.' + level;
const strings = (value: unknown) => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []);
function parseProgress(value: unknown): GuideProgress {
    if (!isRecord(value)) return emptyProgress();
    const picks = isRecord(value.picks)
        ? Object.fromEntries(Object.entries(value.picks).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
        : {};
    const ruledOut = isRecord(value.ruledOut) ? Object.fromEntries(Object.entries(value.ruledOut).map(([id, zones]) => [id, strings(zones)])) : {};
    return {picks, ruledOut};
}
/** 本机保存的进度；浏览器不让读写存储时当作没有进度。 */
export function readProgress(level: string): GuideProgress {
    try {
        const raw = localStorage.getItem(storageKey(level));
        return raw ? parseProgress(JSON.parse(raw)) : emptyProgress();
    } catch {
        return emptyProgress();
    }
}
export function writeProgress(level: string, progress: GuideProgress) {
    try {
        localStorage.setItem(storageKey(level), JSON.stringify(progress));
    } catch {
        /* 存不了时进度只在本页有效 */
    }
}

/** 地址 # 部分只放检查点 id 与区域地址：`#pick.hsu=zone/0/0/20/zone&out.hsu=zone/0/0/21/zone`。 */
export function progressHash(progress: GuideProgress): string {
    const query = new URLSearchParams();
    for (const [id, zone] of Object.entries(progress.picks)) query.set('pick.' + id, zone);
    for (const [id, zones] of Object.entries(progress.ruledOut)) if (zones.length) query.set('out.' + id, zones.join(','));
    const text = query.toString();
    return text ? '#' + text : '';
}
const zoneAddress = /^zone\/\d+\/[0-2]\/\d+\/zone$/;
/** 地址里的检查点答案（没有时为 null）。只接受区域地址，其他内容忽略。 */
export function hashPicks(hash: string): Pick<GuideProgress, 'picks' | 'ruledOut'> | null {
    const query = new URLSearchParams(hash.replace(/^#/, ''));
    const picks: Record<string, string> = {},
        ruledOut: Record<string, string[]> = {};
    for (const [key, value] of query) {
        if (key.startsWith('pick.') && zoneAddress.test(value)) picks[key.slice(5)] = value;
        if (key.startsWith('out.')) ruledOut[key.slice(4)] = value.split(',').filter(zone => zoneAddress.test(zone));
    }
    return Object.keys(picks).length || Object.keys(ruledOut).length ? {picks, ruledOut} : null;
}
