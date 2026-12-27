import type {MapProject, MapRoom, NativeRoomTemplate} from './map-types.ts';
import {getLanguage, t} from '../../shared/i18n/i18n.ts';
import {environmentName, isExtractionHost} from './map-room-labels.ts';
import {isImmutableForgeJson} from '../json.ts';

/** 作者把中英两种写法连在一个名字里（「隔间房 · Partitioned room」「扫描门 / Bioscan gate」）时只取界面语言那一半，
 *  整名留给悬停提示；前半含中文、后半全是不含中文的西文时才算两种写法，其余名字原样返回。 */
export function nameInLanguage(name: string): string {
    const parts = name.split(/\s+[·/]\s+/),
        chinese = (part: string) => /[\u3400-\u9fff]/.test(part);
    const cut = parts.findIndex(part => !chinese(part)),
        rest = parts.slice(cut);
    if (cut <= 0 || !rest.every(part => !chinese(part) && /[A-Za-z]/.test(part))) return name;
    return (getLanguage() === 'zh' ? parts.slice(0, cut) : rest).join(' · ');
}
/** 房间给玩家看的名字。原版房间模板只有英文资源名（「Dig Site AS-01」「elevator shaft dig site 03」），游戏里也没有
 *  本地化的房间名；所以没有改过名的房间按「环境 · 用途」说：起始电梯、撤离点，其余按整关的加入顺序编号（全关唯一，
 *  不会两个区域里各有一间「第 1 间」）；撤离模块不止一个时也编号。作者自己改过的名字（与模板名不同）照用，中英连写的只取界面语言那一半。
 *  找不到模板（本机房间库的房间）时同样用它自己的名字。 */
export function roomTitle(project: Pick<MapProject, 'rooms' | 'entryRoomId'>, room: MapRoom, templates: readonly NativeRoomTemplate[]): string {
    const template = room.sourcePrefab ? templatesByPrefab(templates).get(room.sourcePrefab) : undefined;
    if (!template) {
        // 原版房间（带 prefab）在已读入的模板表里找不到时只能退回它的文档名（可能是英文资源名）：每个 prefab 记一次。
        if (room.sourcePrefab && templates.length && !missingPrefabs.has(room.sourcePrefab)) {
            missingPrefabs.add(room.sourcePrefab);
            console.info('map-room-title-template-missing', {prefab: room.sourcePrefab, shown: room.name});
        }
        return nameInLanguage(room.name);
    }
    // 原版房间文档名与目录名是同一组英文词的不同写法（「Refinery Elevator Shaft 02」/「elevator shaft refinery 02」，
    // 「Dig Site AS-01」/「mining dig site AS 01」）：按词比较，文档名的每个词都在模板名里就是没改过名。
    const words = (name: string) =>
        name
            .toLowerCase()
            .split(/[^a-z0-9]+/)
            .filter(Boolean);
    const named = words(room.name);
    const isDefault = [template.name, template.room?.name]
        .filter((name): name is string => !!name)
        .some(name => {
            const known = new Set(words(name));
            return named.length > 0 && !/[㐀-鿿]/.test(room.name) && named.every(word => known.has(word));
        });
    if (room.name.trim() && !isDefault) return nameInLanguage(room.name);
    const environment = template.environment ? environmentName(template.environment) : '';
    const {exits, numbers} = roomOrdinals(project);
    const role =
        room.id === project.entryRoomId
            ? t('mapOutline.roomRoleEntry')
            : isExtractionHost(project as MapProject, room)
              ? exits.length > 1
                  ? t('mapOutline.roomRoleExitNumber', {n: exits.indexOf(room.id) + 1})
                  : t('mapOutline.roomRoleExit')
              : // 起始电梯与撤离点有自己的名字，不占号：其余的房间按整关从 1 数起。
                t('mapOutline.roomRoleNumber', {n: numbers.indexOf(room.id) + 1});
    return environment ? t('mapOutline.roomTitle', {environment, role}) : role;
}
const missingPrefabs = new Set<string>();
/** 模板按 prefab 查（同一 prefab 取第一个）：整关取名时不必每间房把模板表从头找一遍。 */
const prefabIndex = new WeakMap<readonly NativeRoomTemplate[], {size: number; byPrefab: Map<string, NativeRoomTemplate>}>();
function templatesByPrefab(templates: readonly NativeRoomTemplate[]): Map<string, NativeRoomTemplate> {
    const known = prefabIndex.get(templates);
    if (known?.size === templates.length) return known.byPrefab;
    const byPrefab = new Map<string, NativeRoomTemplate>();
    for (const row of templates) if (row.sourcePrefab !== undefined && !byPrefab.has(row.sourcePrefab)) byPrefab.set(row.sourcePrefab, row);
    prefabIndex.set(templates, {size: templates.length, byPrefab});
    return byPrefab;
}
/** 撤离点与其余房间各自的顺序（起始电梯不占号）。不可变的工程只数一次，不必每取一间的名字就把全关数一遍。 */
const ordinals = new WeakMap<object, {exits: string[]; numbers: string[]}>();
function roomOrdinals(project: Pick<MapProject, 'rooms' | 'entryRoomId'>): {exits: string[]; numbers: string[]} {
    const known = ordinals.get(project);
    if (known) return known;
    const exits: string[] = [],
        numbers: string[] = [];
    for (const row of project.rooms) if (row.id !== project.entryRoomId) (isExtractionHost(project as MapProject, row) ? exits : numbers).push(row.id);
    const result = {exits, numbers};
    if (isImmutableForgeJson(project)) ordinals.set(project, result);
    return result;
}

/** 按房间 id 取名字；房间不在工程里时是 undefined，调用方自己决定退回什么。 */
export function roomTitleById(
    project: Pick<MapProject, 'rooms' | 'entryRoomId'>,
    templates: readonly NativeRoomTemplate[],
    roomId: string | null | undefined
): string | undefined {
    const room = roomId ? project.rooms.find(row => row.id === roomId) : undefined;
    return room ? roomTitle(project, room, templates) : undefined;
}

/** Point-room pickers identify instances by the same visible room title and zone used by the map.
 * A repeated author name gets a visible ordinal only when zone + name would still be ambiguous. */
export function roomChoiceOptions(
    project: Pick<MapProject, 'rooms' | 'entryRoomId'>,
    templates: readonly NativeRoomTemplate[],
    zoneLabel: (zoneId: string) => string
): {value: string; label: string}[] {
    const labels = project.rooms.map(room => [zoneLabel(room.zoneId), roomTitle(project, room, templates)].filter(Boolean).join(' · '));
    const counts = new Map<string, number>();
    for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + 1);
    const reserved = new Set(labels),
        used = new Set<string>();
    return project.rooms.map((room, index) => {
        let label = labels[index];
        if ((counts.get(label) ?? 0) > 1) {
            const suffix = ' · ' + t('mapOutline.roomRoleNumber', {n: index + 1});
            // An author name may itself end in this suffix. Reserve every original label,
            // including later rows, and every emitted label before choosing a unique one.
            do {
                label += suffix;
            } while (reserved.has(label) || used.has(label));
        }
        used.add(label);
        return {value: room.id, label};
    });
}
