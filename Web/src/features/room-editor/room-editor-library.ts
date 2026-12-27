// Room Editor 库侧纯逻辑：我的房间与原版模板两类行、原版真实元数据筛选。
// 只服务 Room Editor；不猜测名称，缺值一律进入 unknown 桶并可筛选。
import {t} from '../../shared/i18n/i18n.ts';
import {ProjectFileExtension, ProjectFileTooLarge} from '../../shared/storage/project-file.ts';
import {BlankRoomRecipeError} from '../../forge/room/blank-room-recipe.ts';
import {BlankRoomDoorFitError} from '../../forge/room/blank-room-door-fit.ts';
import {blankRoomDoorProblemMessage, blankRoomRecipeProblemMessage} from '../../forge/room/room-export-readiness.ts';
import {RoomEditRefusal} from '../../forge/room/room-edit-refusal.ts';
import {BlankRoomKitError} from '../../forge/room/blank-room-tools.ts';
import type {NativeRoomEntry} from '../../forge/room/room-library-sources.ts';
import {errorMessage} from '../../forge/json.ts';

/** 一句已经按当前语言写好、可以原样给玩家看的话。 */
export class RoomPlayerMessage extends Error {}

/** 房间页给玩家看的报错：已经写成玩家话的原因原样显示，模型层的英文内部报错换成这一步的翻译说法，原文进控制台。 */
export function roomErrorText(error: unknown, fallbackKey: string): string {
    if (error instanceof RoomPlayerMessage || error instanceof ProjectFileExtension || error instanceof ProjectFileTooLarge) return error.message;
    if (error instanceof BlankRoomDoorFitError) return blankRoomDoorProblemMessage(error);
    if (error instanceof BlankRoomRecipeError) return blankRoomRecipeProblemMessage(error);
    if (error instanceof RoomEditRefusal) return t('roomEditorPage.refusal.' + error.code, {subject: error.subject ?? '', ...error.values});
    if (error instanceof BlankRoomKitError)
        return t('roomEditorPage.kitMissing', {parts: error.missing.map(part => t('roomEditorPage.kit.' + part)).join('、')});
    const message = errorMessage(error);
    if (/[㐀-鿿]/.test(message)) return message;
    console.warn('Room editor:', error);
    return t(fallbackKey);
}

type HierarchyPart = {id: string; parent: string | null};
export interface RoomPartNode<T> {
    part: T;
    children: RoomPartNode<T>[] | null;
}
/**
 * The parts as the nested shape a tree renders: siblings keep the document's own order, a `scope`
 * partitions the document without mistaking cross-partition parents for missing data, and a `match`
 * keeps every matching part with its in-scope ancestors. Linking stays iterative because a flattened
 * native room can contain 35,821 parts and a call stack is not a budget anyone set.
 */
export function roomPartTree<T extends HierarchyPart>(parts: readonly T[], match?: (part: T) => boolean, scope?: (part: T) => boolean): RoomPartNode<T>[] {
    const allIds = new Set(parts.map(part => part.id)),
        byId = new Map(parts.filter(part => !scope || scope(part)).map(part => [part.id, part]));
    for (const part of parts) if (part.parent && !allIds.has(part.parent)) throw Error('Unknown room parent');
    const included = match ? new Set<string>() : null;
    if (included)
        for (const part of byId.values())
            if (match!(part)) {
                let cursor: T | undefined = part;
                while (cursor && !included.has(cursor.id)) {
                    included.add(cursor.id);
                    cursor = cursor.parent ? byId.get(cursor.parent) : undefined;
                }
            }
    const nodes = new Map<string, RoomPartNode<T>>();
    for (const part of byId.values()) if (!included || included.has(part.id)) nodes.set(part.id, {part, children: null});
    const roots: RoomPartNode<T>[] = [];
    for (const part of byId.values()) {
        const node = nodes.get(part.id);
        if (!node) continue;
        const parent = part.parent ? nodes.get(part.parent) : undefined;
        if (parent) (parent.children ??= []).push(node);
        else roots.push(node);
    }
    // A parent cycle links every part in the ring to another part in it, so none of them reaches a
    // root. Counting what the roots reach is what turns that into a refusal instead of a silent drop.
    let reached = 0;
    const pending = [...roots];
    while (pending.length) {
        const node = pending.pop()!;
        reached++;
        for (const child of node.children ?? []) pending.push(child);
    }
    if (reached !== nodes.size) throw Error('Invalid room parent hierarchy');
    return roots;
}
type RoomLibraryTemplate = NativeRoomEntry & {parentTemplateId?: string};

/** 真实原生 Area 数量 = areas[].path 去重计数。它不等于封闭房间数，也不是子房间数量。 */
function roomAreaCount(template: RoomLibraryTemplate): number | null {
    const areas = template.areas;
    if (!Array.isArray(areas)) return null;
    const paths = new Set<string>();
    for (const area of areas) {
        const path = area?.path;
        if (typeof path === 'string' && path) paths.add(path);
    }
    return paths.size || null;
}

/** 房间首页的一行：自己的房间（local）或能复制的原版模板（native）。 */
export interface RoomRow {
    key: string;
    category: 'native' | 'local';
    name: string;
    subtitle?: string;
    /** 原版模板资源名也参与搜索。 */
    sourceName?: string;
    sourcePublication?: string;
    /** 本机房间最后编辑的时间（毫秒）；原版模板没有。 */
    updatedAt?: number;
    /** 原版模板 id 或本机房间 id。 */
    roomId: string;
    /** 原版构建区域标签（Mining / Tech / Service）。 */
    complex: string | null;
    environment: string | null;
    areaCount: number | null;
    subroomCount: number | null;
    thumbnail: string | null;
    footprint?: readonly [number, number];
    /** 本机房间读不出来的原因（旧格式、损坏）：卡片照样列出，只能删除。 */
    unreadable: string | null;
}

export interface RoomLibraryInput {
    templates: readonly RoomLibraryTemplate[];
    subrooms: readonly RoomLibraryTemplate[];
    local: readonly LocalRoomHead[];
}
/** One room saved on this device, with what its library card shows: the picture's URL and how many Areas it has. */
interface LocalRoomHead {
    id: string;
    name: string;
    thumbnail?: string | null;
    areas?: number | null;
    sourcePublication?: string;
    updatedAt?: number;
    unreadable?: string;
}

const unknown = 'unknown';
const has = (value: unknown): value is string => typeof value === 'string' && !!value;

/** 原版模板行：只收有房间详情、能复制成作品的模板；内部子区域只计进父模板的子房间数。 */
function roomNativeRows(input: Pick<RoomLibraryInput, 'templates' | 'subrooms'>): RoomRow[] {
    const subroomsByParent = new Map<string, number>();
    for (const subroom of input.subrooms) {
        const parent = subroom?.parentTemplateId;
        if (has(parent)) subroomsByParent.set(parent, (subroomsByParent.get(parent) ?? 0) + 1);
    }
    return input.templates
        .filter(template => has(template.detail))
        .map(template => ({
            key: 'native:' + template.id,
            category: 'native',
            name: template.name,
            sourceName: template.name,
            roomId: template.id,
            complex: has(template.complex) ? template.complex : null,
            environment: has(template.environment) ? template.environment : null,
            areaCount: roomAreaCount(template),
            subroomCount: subroomsByParent.get(template.id) ?? 0,
            thumbnail: has(template.thumbnail) ? '/' + template.thumbnail : null,
            ...(template.room?.size.length === 3 ? {footprint: [template.room.size[0]!, template.room.size[2]!] as const} : {}),
            unreadable: null
        }));
}

function roomLocalRows(local: readonly LocalRoomHead[]): RoomRow[] {
    return local.map(head => ({
        key: 'local:' + head.id,
        category: 'local',
        name: head.name,
        roomId: head.id,
        sourcePublication: head.sourcePublication,
        updatedAt: head.updatedAt || undefined,
        complex: null,
        environment: null,
        areaCount: head.areas || null,
        subroomCount: null,
        thumbnail: head.thumbnail ?? null,
        unreadable: head.unreadable ?? null
    }));
}

export function roomRows(input: RoomLibraryInput): RoomRow[] {
    return [...roomLocalRows(input.local), ...roomNativeRows(input)];
}

/** Unknown sizes remain after measured templates; changing sort never changes the catalogue. */
export function sortRoomTemplates(rows: readonly RoomRow[], sort: 'areas' | 'name'): RoomRow[] {
    const footprint = (row: RoomRow) => (row.footprint ? row.footprint[0] * row.footprint[1] : Infinity);
    return [...rows].sort((left, right) =>
        sort === 'name'
            ? left.name.localeCompare(right.name)
            : footprint(left) - footprint(right) || (left.areaCount ?? Infinity) - (right.areaCount ?? Infinity) || left.name.localeCompare(right.name)
    );
}

export interface RoomFilterInput {
    category: RoomRow['category'];
    query?: string;
    complex?: string;
    environment?: string;
}

/** 缺值一律归入 'unknown' 桶；筛选值就是真实字段值，不做名称猜测。 */
export function filterRoomRows(rows: readonly RoomRow[], filter: RoomFilterInput): RoomRow[] {
    const query = (filter.query ?? '').trim().toLowerCase();
    const pick = (value: string | null) => value ?? unknown;
    return rows.filter(
        row =>
            row.category === filter.category &&
            (!filter.complex || pick(row.complex) === filter.complex) &&
            (!filter.environment || pick(row.environment) === filter.environment) &&
            (!query || row.name.toLowerCase().includes(query) || row.sourceName?.toLowerCase().includes(query))
    );
}

export interface RoomFilterOption {
    value: string;
    label: string;
    count: number;
}
export interface RoomFilterOptions {
    complex: RoomFilterOption[];
    environment: RoomFilterOption[];
}
/** 选项只由当前分类的真实行派生；缺值为 unknown 且可选。 */
export function roomFilterOptions(rows: readonly RoomRow[], category: RoomRow['category']): RoomFilterOptions {
    const scoped = rows.filter(row => row.category === category);
    const bucket = (values: (string | null)[]): RoomFilterOption[] => {
        const counts = new Map<string, number>();
        for (const value of values) {
            const key = value ?? unknown;
            counts.set(key, (counts.get(key) ?? 0) + 1);
        }
        return [...counts]
            .map(([value, count]) => ({value, label: value, count}))
            .sort((a, b) => (a.value === unknown ? 1 : b.value === unknown ? -1 : b.count - a.count || a.value.localeCompare(b.value)));
    };
    return {complex: bucket(scoped.map(row => row.complex)), environment: bucket(scoped.map(row => row.environment))};
}
