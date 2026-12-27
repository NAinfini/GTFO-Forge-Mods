import {assetPaths} from '../../forge/asset-paths.ts';
import {isRecord} from '../../forge/json.ts';
import {loadDataResource} from '../../forge/lib/data-resource.ts';
import {workStorage} from '../../shared/host-ports.ts';
import {workKinds, type RecentKind} from '../../shared/storage/work-kinds.ts';
import {localWorkSizes} from '../../shared/storage/local-works.ts';

// 首页读的本机数据：最近那份 Rundown 里有哪些关、每关用了哪些房间；各类作品占了多少；浏览器给这个站的已用 / 配额。
// 都只读存好的记录和发布目录，不改任何东西。

const nativeRoomPrefix = 'forge.native.room:';

/** 原版房间的缩略图，按房间模板 id；发布目录里没有图的房间不在表里。这张小表由发布工具从房间目录投影出来。 */
async function nativeRoomThumbnails(signal?: AbortSignal): Promise<ReadonlyMap<string, string>> {
    return loadDataResource(
        assetPaths.maps + '/room-thumbnails.json',
        value =>
            new Map(
                Object.entries(isRecord(value) ? value : {}).flatMap(([id, thumbnail]) =>
                    typeof thumbnail === 'string' && /^assets\/thumbnails\/[\w./-]+\.webp$/.test(thumbnail) ? [[id, '/' + thumbnail] as const] : []
                )
            ),
        signal
    );
}

export interface RundownLevel {
    id: string;
    tier: string;
    /** 在这一档里的第几关（从 1 起）。 */
    index: number;
    name: string;
    zones: number;
    rooms: number;
    /** 这一关用到的房间：原版房间有图；自己做的房间给 id，由调用方用作品截图找图。 */
    roomImages: {native: string[]; authored: string[]};
}
export interface RundownSummary {
    levels: RundownLevel[];
    tiers: string[];
    rooms: number;
}

const tierOrder = ['A', 'B', 'C', 'D', 'E'];

/** 一份 Rundown 的各关：档位、关名、区域数、房间数和房间的图。读不出来给 null。 */
export async function loadRundownSummary(id: string, signal?: AbortSignal): Promise<RundownSummary | null> {
    // 经作品库读存着的正文：分片存的 Rundown 由作品库拼回，工坊里读的是作品文件。读不出来就没有概览。
    const library = await workStorage().rundowns.open();
    let document: unknown;
    try {
        const json = await library.text(id);
        if (json === null) return null;
        document = JSON.parse(json);
    } catch {
        return null;
    } finally {
        library.close();
    }
    const expeditions = isRecord(document) && Array.isArray(document.expeditions) ? document.expeditions : [];
    const thumbnails = await nativeRoomThumbnails(signal).catch(() => new Map<string, string>() /* 缩略图只是装饰，缺图的关卡显示占位 */);
    const perTier = new Map<string, number>(),
        allRooms = new Set<string>(),
        levels: RundownLevel[] = [];
    for (const expedition of expeditions) {
        const project = isRecord(expedition) && isRecord(expedition.project) ? expedition.project : null;
        if (!project) continue;
        const tier = isRecord(project.native) && typeof project.native.tier === 'string' && tierOrder.includes(project.native.tier) ? project.native.tier : '';
        if (!tier) continue;
        const index = (perTier.get(tier) ?? 0) + 1;
        perTier.set(tier, index);
        const rooms = Array.isArray(project.rooms) ? project.rooms.filter(isRecord) : [];
        const entry = typeof project.entryRoomId === 'string' ? project.entryRoomId : null;
        // 起点电梯放最后：一关的样子先看它自己的房间。
        const ordered = [...rooms.filter(room => room.id !== entry), ...rooms.filter(room => room.id === entry)];
        const native: string[] = [],
            authored: string[] = [];
        for (const room of ordered) {
            const reference = isRecord(room.reference) && typeof room.reference.id === 'string' ? room.reference.id : null;
            if (!reference) continue;
            allRooms.add(reference);
            if (reference.startsWith(nativeRoomPrefix)) {
                const image = thumbnails.get(reference.slice(nativeRoomPrefix.length));
                if (image && !native.includes(image)) native.push(image);
            } else if (!authored.includes(reference)) authored.push(reference);
        }
        levels.push({
            id: typeof project.id === 'string' ? project.id : tier + index,
            tier,
            index,
            name: typeof project.name === 'string' ? project.name : '',
            zones: Array.isArray(project.zones) ? project.zones.length : 0,
            rooms: rooms.length,
            roomImages: {native, authored}
        });
    }
    levels.sort((left, right) => tierOrder.indexOf(left.tier) - tierOrder.indexOf(right.tier) || left.index - right.index);
    return {levels, tiers: tierOrder.filter(tier => perTier.has(tier)), rooms: allRooms.size};
}

interface DeviceStorage {
    count: number;
    byKind: {kind: RecentKind; bytes: number}[];
    total: number;
    usage: number | null;
    quota: number | null;
    failed: boolean;
}

/** 本机作品各类占了多少，以及浏览器给这个站的已用 / 配额。 */
export async function loadDeviceStorage(): Promise<DeviceStorage> {
    const [sizes, estimate] = await Promise.all([
        localWorkSizes(),
        navigator.storage?.estimate?.().catch(() => null /* 浏览器不给估算时已用/配额显示为未知 */) ?? Promise.resolve(null)
    ]);
    const byKind = workKinds.flatMap(row => (sizes.usage[row.category].bytes ? [{kind: row.kind, bytes: sizes.usage[row.category].bytes}] : []));
    const total = byKind.reduce((sum, row) => sum + row.bytes, 0);
    // 浏览器的已用数是它自己的估算，刚写完时可能还没算进去（Chromium 会报 0）；作品本身占的字节一定在里面，取两者大的那个。
    return {
        count: sizes.works.length,
        byKind,
        total,
        usage: estimate?.usage == null ? null : Math.max(estimate.usage, total),
        quota: estimate?.quota ?? null,
        failed: sizes.failed
    };
}
