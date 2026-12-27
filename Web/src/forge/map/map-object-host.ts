import {t} from '../../shared/i18n/i18n.ts';
import {attachBehavior, emptyBehaviorLibrary, type BehaviorLibrary} from '../behavior-library.ts';
import {addGraphNode, createGraphDocument, playerHostRef, type GraphDocument} from '../graph-document.ts';
import type {LogicHostRequest} from '../graph-host-lock.ts';
import {formatMapObjectReference, type MapObjectCategory} from '../map-object-address.ts';
import {fixedTaskObjectProblems} from './map-fixed-task-objects.ts';
import type {LevelObjectSpec} from './map-level-objects.ts';
import {mapHostLockable} from './map-mounts.ts';
import {MapObjectAddressError, resolveMapObjectReference} from './map-object-address.ts';
import {authoringAddressSource} from './map-object-choices.ts';
import type {MapProject} from './map-types.ts';
import {errorMessage} from '../json.ts';

/** 对象此刻的地址；拼不出来时给作者看的原因。区域事件回到整关入口。 */
export function objectAddress(project: MapProject, spec: LevelObjectSpec): {address: string} | {reason: string} {
    if (spec.category === 'zone') return {reason: t('mapInspector.behaviorHostZoneLevel')};
    if (!mapHostLockable(spec.category)) return {reason: t('mapInspector.behaviorHostNoAddress')};
    if (spec.category === 'player') return {address: playerHostRef};
    if (spec.category === 'generator') {
        const room = project.rooms.find(row => row.fixedItems?.some(item => item.id === spec.target)),
            item = room?.fixedItems?.find(row => row.id === spec.target);
        if (item?.kind === 'generator') {
            const problem = fixedTaskObjectProblems(project, item, '', room).find(row => row.severity !== 'warning');
            if (problem) return {reason: t('mapProject.' + problem.code, problem.params)};
        }
    }
    const source = authoringAddressSource(project);
    try {
        const address = formatMapObjectReference({levelId: project.id, category: spec.category as MapObjectCategory, objectId: spec.target, name: spec.name});
        resolveMapObjectReference(source, address);
        return {address};
    } catch (error) {
        if (error instanceof MapObjectAddressError) return {reason: error.message};
        return {reason: errorMessage(error)};
    }
}

/** 行为的宿主锁：全体玩家是 `player` 宿主，其余都是按地址认的地图对象。 */
export function hostRequest(spec: LevelObjectSpec, address: string, command?: string): LogicHostRequest {
    return {kind: spec.category === 'player' ? 'player' : 'map', ref: address, ...(command === undefined ? {} : {command})};
}
/** 整关的新行为：只有一张「关卡开始」触发卡。触发与变量里「关卡行为 +」和 `behavior.create` 共用。 */
export const blankLevelBehavior = (id: string): GraphDocument =>
    addGraphNode(createGraphDocument(id, 'map'), 'forge.trigger.session.expedition_started', '', 'Start', {x: 80, y: 80});
/** 把一份行为写进行为库（同步、不改输入）：同一份文档（同 id）已经在库里就换成这一份、沿用原来的引用 id。 */
export function libraryWith(project: MapProject, document: GraphDocument): {library: BehaviorLibrary; behaviorId: string} {
    const library = project.behaviors ?? emptyBehaviorLibrary();
    const behaviorId = library.references.find(row => row.behavior === document.id)?.id ?? `behavior:${crypto.randomUUID()}`;
    return {library: attachBehavior(library, document, 'map', behaviorId), behaviorId};
}
