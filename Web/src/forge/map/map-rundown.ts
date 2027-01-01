import {t as englishErrorText} from '../../shared/i18n/i18n.ts';
import {nativeObjects} from './map-native-values.ts';
import {hasNativeSupplies, nativeSupplyFields} from './map-native-supplies.ts';
import {normalizeFixedEnemyIntents} from './map-fixed-placement.ts';
import {normalizeStartLanding} from './map-entry-landing.ts';
import {migrateProjectCoordinates} from './map-coordinate-migration.ts';
import {createMapProject, validateProject, makeId} from './map-project.ts';
import {mapProjectReadError} from './map-issues.ts';
import {initializeNativeAuthoring, withoutStoredPreset} from './map-native-authoring.ts';
import {validateCarriedEquipment, validateWeaponReferences} from '../rundown-equipment-reference.ts';
import type {RundownEquipmentReference} from '../rundown-equipment-reference.ts';
import {createRundownLoadout, rundownLoadoutMode} from './rundown-loadout.ts';
import {validateRundownPlayer} from './rundown-player.ts';
import {projectRundownRooms, persistRundownDocument, persistRundownRooms, assertStoredRoomDocument} from './map-room-references.ts';
import {withDecodedRoomLibrary} from '../room/room-library-model.ts';
import {emptyRoomArchive} from '../room/room-library-model.ts';
import {assertForgeJson, isRecord, deepCopyForgeJson} from '../json.ts';
import {parseTerminalObjectTarget, type MapLevelObject} from './map-level-objects.ts';
import {mountedDocument, mountDefinition} from './map-mounts.ts';

import {parseMapObjectReference} from '../map-object-address.ts';
import {mapSystemObjectScope} from './map-system-objects.ts';
import {portableRoomArchive} from '../room/room-library-sources.ts';
import {retainLevelGlobalRegistration} from './map-variables.ts';
import type {MapProject, MapRoom, MapZone, NativeAuthoring, RundownDocument} from './map-types.ts';
import type {MapRundown} from './map-document.ts';
import {dependencyNamePattern, parseStableContentId, readStoredPackIdentity} from '../content-identity.ts';
import {textLanguages, validNameText, type TextLanguage} from '../text-resource.ts';
import {readCarryItems} from './map-carry-items.ts';
import {contentIdInRange} from '../content-ids.ts';

const clone = <T>(value: T): T => deepCopyForgeJson(value);
const keys = (value: unknown, allowed: readonly string[]): value is Record<string, unknown> =>
    isRecord(value) && Object.keys(value).every(key => allowed.includes(key));
const topFields = [
    'format',
    'name',
    'nameText',
    'description',
    'defaultTextLanguage',
    'community',
    'loadout',
    'player',
    'weapons',
    'carriedEquipment',
    'tiers',
    'tierUnlock',
    'story',
    'expeditions',
    'roomLibrary',
    'packageSettings',
    'carryItems',
    'contentIds'
] as const;
const expeditionFields = ['id', 'project', 'publicationId', 'exportEnabled', 'exportSlot', 'unlock'] as const;
// Author-document budget, not a native menu limit. Native tiers are lists and active indices are Int32.
const rundownExpeditionLimit = 256;

/** 安装包信息只在 Rundown 上存一份（`MapPackageSettings`）；关卡上不再有自己的一份。 */
function validatePackageSettings(value: unknown): void {
    if (value === undefined) return;
    if (
        !keys(value, ['menuSlot', 'menuMode', 'identity', 'websiteUrl', 'readme', 'icon', 'extraDependencies']) ||
        (value.menuSlot !== undefined && (!Number.isInteger(value.menuSlot) || Number(value.menuSlot) < 1 || Number(value.menuSlot) > 8))
    )
        throw Error(englishErrorText('mapExport.menuSlotRequired'));
    if (value.menuMode !== undefined && value.menuMode !== 'slot' && value.menuMode !== 'single' && value.menuMode !== 'mtfo')
        throw Error(englishErrorText('authoringMessages.englisherrors.rundownInvalid'));
    // 另加依赖只存在 settings.extraDependencies 一处；身份里不再带一份。
    if (value.identity !== undefined && readStoredPackIdentity(value.identity).extraDependencies !== undefined)
        throw Error(englishErrorText('authoringMessages.englisherrors.rundownInvalid'));
    if (
        (value.websiteUrl !== undefined && typeof value.websiteUrl !== 'string') ||
        (value.readme !== undefined && typeof value.readme !== 'string') ||
        (value.icon !== undefined && (typeof value.icon !== 'string' || !value.icon.startsWith('data:image/png;base64,'))) ||
        (value.extraDependencies !== undefined &&
            (!Array.isArray(value.extraDependencies) ||
                !value.extraDependencies.every(pin => typeof pin === 'string' && dependencyNamePattern.exec(pin)?.[0] === pin)))
    )
        throw Error(englishErrorText('authoringMessages.englisherrors.rundownInvalid'));
}

export function isRundownEnvelope(value: unknown): value is MapRundown {
    if (!keys(value, topFields) || value.format !== 'infini-gtfo-rundown' || typeof value.name !== 'string' || !Array.isArray(value.expeditions)) return false;
    if (!value.expeditions.every(entry => keys(entry, expeditionFields) && isRecord(entry.project))) return false;
    return true;
}

export function createRundown(project?: MapProject): RundownDocument {
    const child = project ? clone(project) : null,
        archive = child?.roomLibrary ?? emptyRoomArchive();
    if (child) delete child.roomLibrary;
    return {
        format: 'infini-gtfo-rundown',
        name: 'Untitled rundown',
        loadout: createRundownLoadout(),
        weapons: [] as RundownEquipmentReference[],
        expeditions: child ? [{id: makeId('expedition'), project: child}] : [],
        roomLibrary: archive
    };
}

/** `incremental` 只给编辑提交：关卡校验沿用上一版没改动的部分（见 `validateProject`）。读档与导出走全量。 */
export function validateRundown(input: unknown, {incremental = false}: {incremental?: boolean} = {}): MapRundown {
    assertForgeJson(input, 'rundown');
    const value = expandRundown(input);
    validatePackageSettings(value.packageSettings);
    if ((value.defaultTextLanguage !== undefined && !textLanguages.includes(value.defaultTextLanguage as TextLanguage)) || !validNameText(value))
        throw Error(englishErrorText('authoringMessages.englisherrors.rundownInvalid'));
    rundownLoadoutMode(value);
    validateRundownPlayer(value.player);
    if (
        value.tierUnlock !== undefined &&
        (!keys(value.tierUnlock, ['B', 'C', 'D', 'E']) ||
            Object.values(value.tierUnlock).some(
                row =>
                    !keys(row, ['MainSectors', 'SecondarySectors', 'ThirdSectors', 'AllClearedSectors']) ||
                    Object.values(row).some(count => !Number.isInteger(count) || Number(count) < 0)
            ))
    )
        throw Error(englishErrorText('authoringMessages.englisherrors.rundownInvalid'));
    if (
        value.story !== undefined &&
        (!keys(value.story, ['surfaceDescription', 'textLog', 'externalTitle']) ||
            Object.values(value.story).some(text => typeof text !== 'string' || text.length > 4000))
    )
        throw Error(englishErrorText('authoringMessages.englisherrors.rundownInvalid'));
    if (value.weapons !== undefined) validateWeaponReferences(value.weapons);
    if (value.carriedEquipment !== undefined) validateCarriedEquipment(value.carriedEquipment);
    if (value.carryItems !== undefined) readCarryItems(value.carryItems);
    if (
        value.contentIds !== undefined &&
        (!isRecord(value.contentIds) ||
            Object.entries(value.contentIds).some(
                ([id, row]) =>
                    // A native block id may carry a `#Type[:key]` suffix after its entry, as the site's issue route accepts.
                    !parseStableContentId(id.split('#', 1)[0]!) ||
                    /[^A-Za-z0-9_/#:-]/.test(id) ||
                    !keys(row, ['type', 'source', 'number']) ||
                    typeof row.type !== 'string' ||
                    !/^(?:[A-Za-z][A-Za-z0-9]{0,63})?$/.test(row.type) ||
                    typeof row.source !== 'string' ||
                    row.source.length > 256 ||
                    !contentIdInRange(row.type, row.number as number)
            ))
    )
        throw Error(englishErrorText('authoringMessages.englisherrors.rundownInvalid'));
    if (value.tiers !== undefined) {
        if (
            !Array.isArray(value.tiers) ||
            value.tiers.length > expeditionTiers.length ||
            new Set(value.tiers).size !== value.tiers.length ||
            value.tiers.some(tier => typeof tier !== 'string' || !expeditionTiers.includes(tier))
        )
            throw Error(englishErrorText('authoringMessages.englisherrors.rundownGroups'));
    }
    if (
        value.community !== undefined &&
        (!keys(value.community, ['publicationId', 'shared']) ||
            (value.community.publicationId !== undefined &&
                (typeof value.community.publicationId !== 'string' || value.community.publicationId.length > 128)) ||
            (value.community.shared !== undefined && value.community.shared !== true))
    )
        throw Error(englishErrorText('authoringMessages.englisherrors.rundownInvalid'));
    if (value.description !== undefined && (typeof value.description !== 'string' || value.description.length > 2000))
        throw Error(englishErrorText('authoringMessages.englisherrors.rundownDescription'));
    if (!value.name.trim() || /[\u0000-\u001f\u007f]/.test(value.name)) throw Error(englishErrorText('authoringMessages.englisherrors.rundownName'));
    if (value.expeditions.length > rundownExpeditionLimit) throw Error(englishErrorText('authoringMessages.englisherrors.rundownLimit'));
    const ids = new Set<string>(),
        projectIds = new Set<string>(),
        slots = new Set<string>();
    for (const entry of value.expeditions) {
        if (!keys(entry, expeditionFields) || typeof entry.id !== 'string' || !/^[a-zA-Z0-9][\w.:-]{0,63}$/.test(entry.id) || ids.has(entry.id))
            throw Error(englishErrorText('authoringMessages.englisherrors.rundownInvalid'));
        if (entry.exportEnabled !== undefined && typeof entry.exportEnabled !== 'boolean')
            throw Error(englishErrorText('authoringMessages.englisherrors.rundownInvalid'));
        if (entry.exportSlot !== undefined) {
            const slot = entry.project.native?.tier + ':' + entry.exportSlot;
            if (!Number.isInteger(entry.exportSlot) || entry.exportSlot < 0 || entry.exportSlot >= rundownExpeditionLimit || slots.has(slot))
                throw Error(englishErrorText('authoringMessages.englisherrors.rundownInvalid'));
            slots.add(slot);
        }
        if ('publicationId' in entry && entry.publicationId !== undefined && (typeof entry.publicationId !== 'string' || entry.publicationId.length > 128))
            throw Error(englishErrorText('authoringMessages.englisherrors.rundownInvalid'));
        ids.add(entry.id);
        const check = validateProject(entry.project, 'read', {incremental});
        if (!check.valid) throw mapProjectReadError(check.errors);
        if (projectIds.has(entry.project.id)) throw Error(englishErrorText('authoringMessages.englisherrors.rundownInvalid'));
        projectIds.add(entry.project.id);
    }
    // 解锁方式（`rundown-unlock.ts`）：「通关某关后」指向另一关的 id；那关被删或没导出时这关不上锁，所以这里不要求它还在。
    for (const entry of value.expeditions) {
        const unlock = entry.unlock;
        if (
            unlock !== undefined &&
            (!keys(unlock, ['when', 'after', 'hidden']) ||
                !['open', 'locked', 'tier', 'after'].includes(unlock.when as string) ||
                (unlock.hidden !== undefined && typeof unlock.hidden !== 'boolean') ||
                (unlock.when === 'after' ? typeof unlock.after !== 'string' || unlock.after === entry.id : unlock.after !== undefined))
        )
            throw Error(englishErrorText('authoringMessages.englisherrors.rundownInvalid'));
    }
    rundownLevelSlots(value);
    return value;
}
/** 读取里改写形状的那一半：外壳、展开房间引用、旧工程的坐标迁移、定点敌人的意图；内容一条不核，核对是 `validateRundown` 在它之后做的事。 */
function expandRundown(input: unknown): MapRundown {
    if (!isRundownEnvelope(input)) throw Error(englishErrorText('authoringMessages.englisherrors.rundownInvalid'));
    // A stored document keeps referenced rooms compact. Once its archive is present, expand those
    // references before validating each project.
    const decoded = withDecodedRoomLibrary(input),
        projected = decoded.roomLibrary ? projectRundownRooms(decoded) : decoded;
    const entries = projected.expeditions.map(entry => {
        if (!isRecord(entry?.project)) return entry;
        // 原版房间按引用查原版目录，作者房间查文档这一层的清单（map-coordinate-migration.ts）。
        const project = withoutStoredPreset(
            normalizeStartLanding(normalizeFixedEnemyIntents(migrateProjectCoordinates(entry.project, decoded.roomLibrary)), String(entry.id))
        );
        return project === entry.project ? entry : {...entry, project};
    });
    return entries.every((entry, index) => entry === projected.expeditions[index]) ? projected : {...projected, expeditions: entries};
}
/** 存着的字节先展开给编辑器画出来，不核内容。只给已有完整读取核对（`parseRundown` 加行为核对）在别处跑的调用方：
 *  文档库打开作品时把那道核对交给后台线程，结论回来前导出等着。 */
export function expandStoredRundown(text: string): MapRundown {
    return expandRundown(JSON.parse(text));
}

export function toPersistedRundown(value: MapRundown): MapRundown {
    return persistRundownRooms(validateRundown(value));
}
/** 带房间清单的文件形状。 */
export function toRundownDocument(value: MapRundown, options?: {incremental?: boolean}): MapRundown {
    return persistRundownDocument(validateRundown(value, options));
}
// 每次保存都要把文档写成文字再读回来核对，而清单在两次保存之间通常没变：清单的文字留着接上，读回时认出同一段就直接用同一份。
const libraryTexts = new WeakMap<object, string>();
let lastLibrary: {suffix: string; library: object} | undefined;
export function stringifyRundownDocument(document: MapRundown): string {
    const {roomLibrary, ...rest} = document;
    if (!roomLibrary) return JSON.stringify(rest);
    let text = libraryTexts.get(roomLibrary);
    if (text === undefined) {
        text = JSON.stringify(roomLibrary);
        libraryTexts.set(roomLibrary, text);
    }
    const suffix = ',"roomLibrary":' + text + '}';
    lastLibrary = {suffix, library: roomLibrary};
    return JSON.stringify(rest).slice(0, -1) + suffix;
}
export function serializeRundown(value: MapRundown): string {
    return stringifyRundownDocument(toRundownDocument(value));
}
export function parseRundown(text: string): MapRundown {
    if (lastLibrary && text.endsWith(lastLibrary.suffix))
        return readStoredRundown({...JSON.parse(text.slice(0, -lastLibrary.suffix.length) + '}'), roomLibrary: lastLibrary.library});
    const raw = JSON.parse(text),
        value = readStoredRundown(raw);
    // 只解析不写的一方（存盘核对的后台线程）也认得下一次读到的同一段清单：清单逐字相同才接上，用的是这次解析并校验过的那份。
    if (isRecord(raw) && isRecord(raw.roomLibrary)) {
        const suffix = ',"roomLibrary":' + JSON.stringify(raw.roomLibrary) + '}';
        if (text.endsWith(suffix)) lastLibrary = {suffix, library: raw.roomLibrary};
    }
    return value;
}
export function readStoredRundown(raw: unknown): MapRundown {
    assertStoredRoomDocument(raw);
    return validateRundown(raw);
}

/** 抓下来的房间组。同关复制（outsideReferences: 'keep'）时，`outsideReferences` 是它留着的每条选区外引用的说明：
 *  放回本关时这些引用照旧指向原对象；放进别的关时原对象不在，放置用第一条说明拒绝。 */
export type CapturedTemplate = MapProject & {outsideReferences?: string[]};
/** `roomName` 是房间给作者看的名字（拒绝提示里用）；不给就用房间存的名字。 */
export function captureTemplate(
    project: MapProject,
    roomIds: readonly string[],
    name: string,
    {
        zoneRules = true,
        roomName = (room: MapRoom) => room.name,
        outsideReferences = 'reject'
    }: {zoneRules?: boolean; roomName?: (room: MapRoom) => string; outsideReferences?: 'reject' | 'keep'} = {}
): CapturedTemplate {
    const selected = new Set(roomIds),
        copy = clone(project);
    const rooms = copy.rooms.filter(room => selected.has(room.id));
    if (!rooms.length) throw Error(englishErrorText('map.templateNoRooms'));
    // 选区必须是一棵连通的房间树：唯一根（入边来自选区外或没有入边），其余每间都从选区内接进来。
    // 只有根那条选区外入边可以被删掉（它由落位重放）；别的房间悬空就是丢连接证据，直接拒绝。
    const children = new Map<string, MapRoom[]>(),
        roots: MapRoom[] = [];
    for (const room of rooms) {
        const from = room.connection?.fromRoomId;
        if (from && selected.has(from)) {
            const rows = children.get(from) ?? [];
            rows.push(room);
            children.set(from, rows);
        } else roots.push(room);
    }
    if (roots.length !== 1) throw Error(englishErrorText('map.templateConnectedRooms'));
    const anchor = roots[0]!,
        reached = new Set([anchor.id]),
        queue: MapRoom[] = [anchor];
    for (let index = 0; index < queue.length; index++)
        for (const child of children.get(queue[index]!.id) ?? [])
            if (!reached.has(child.id)) {
                reached.add(child.id);
                queue.push(child);
            }
    if (reached.size !== rooms.length) throw Error(englishErrorText('map.templateConnectedRooms'));
    delete anchor.connection;
    const selectedZoneIds = new Set(rooms.map(room => room.zoneId));
    const keptZones = copy.zones.filter(zone => selectedZoneIds.has(zone.id));
    const rootZones = keptZones.filter(zone => zone.parentZoneId === null || !selectedZoneIds.has(zone.parentZoneId));
    if (rootZones.length !== 1) throw Error(englishErrorText('map.templateConnectedRooms'));
    const root = rootZones[0]!;
    if (anchor.zoneId !== root.id) throw Error(englishErrorText('map.templateConnectedRooms'));
    // 区域树也要从根区域连通：选中的区域接不到根区域，选出来的模板就是断开的。
    const zoneReached = new Set([root.id]),
        zoneQueue: MapZone[] = [root];
    for (let index = 0; index < zoneQueue.length; index++)
        for (const child of keptZones)
            if (child.parentZoneId === zoneQueue[index]!.id && !zoneReached.has(child.id)) {
                zoneReached.add(child.id);
                zoneQueue.push(child);
            }
    if (zoneReached.size !== keptZones.length) throw Error(englishErrorText('map.templateConnectedRooms'));
    if (keptZones.some(zone => zone.layoutId !== root.layoutId)) throw Error(englishErrorText('map.templateOneLayout'));
    const roomsOfZone = (id: string) => project.rooms.filter(room => room.zoneId === id);
    // 归属来自原工程；先按归属取内容，再检查被保留内容的引用。不能靠删掉悬空引用把复制变成成功。
    const owners = new Map<string, {name: string; rooms: MapRoom[]}>();
    const own = (id: string, label: string, owned: MapRoom[]) => owners.set(id, {name: label, rooms: owned});
    for (const room of project.rooms) {
        own(room.id, roomName(room), [room]);
        for (const item of room.fixedItems ?? []) own(item.id, englishErrorText('map.templateFixedItem'), [room]);
        for (const enemy of room.enemySpawns) own(enemy.id, englishErrorText('map.templateFixedEnemy'), [room]);
    }
    for (const zone of project.zones) {
        const owned = roomsOfZone(zone.id);
        own(zone.id, owned.map(roomName).join(' / '), owned);
        if (zone.entryDoorId)
            own(zone.entryDoorId, project.doors.find(door => door.id === zone.entryDoorId)?.name ?? englishErrorText('map.templateDoor'), owned);
        if (Array.isArray(zone.nativeFields.TerminalPlacements))
            for (const [index, terminal] of zone.nativeFields.TerminalPlacements.entries()) {
                if (!isRecord(terminal) || typeof terminal.authorId !== 'string') continue;
                const named = project.levelObjects.find(object => {
                    const target = object.category === 'terminal' ? parseTerminalObjectTarget(project, object.target) : null;
                    return target?.zoneId === zone.id && target.placementIndex === index;
                });
                own(
                    terminal.authorId,
                    named?.name ?? englishErrorText('map.templateTerminal', {index: index + 1, room: owned.map(roomName).join(' / ')}),
                    owned
                );
            }
    }
    for (const object of [
        ...(project.triggerZones ?? []),
        ...(project.interactionPoints ?? []),
        ...(project.teleportAreas ?? []),
        ...(project.placedModels ?? [])
    ])
        own(
            object.id,
            object.name,
            project.rooms.filter(room => room.id === object.roomId)
        );
    for (const object of project.systemObjects ?? [])
        own(object.id, object.name, object.roomId ? project.rooms.filter(room => room.id === object.roomId) : object.zoneId ? roomsOfZone(object.zoneId) : []);
    const addressOwner = (address: string): {name: string; rooms: MapRoom[]} | undefined => {
        const reference = parseMapObjectReference(address);
        return reference?.levelId === project.id ? owners.get(reference.objectId) : undefined;
    };
    for (const object of project.levelObjects) {
        const terminal = object.category === 'terminal' ? parseTerminalObjectTarget(project, object.target) : null;
        const owner = owners.get(terminal?.zoneId ?? object.target) ?? addressOwner(object.target);
        if (owner) {
            own(object.id, object.name, owner.rooms);
            if (owners.has(object.target)) own(object.target, object.name, owner.rooms);
        }
    }
    for (const variable of project.variables)
        if (variable.scope === 'object') {
            const owner = owners.get(variable.owner!);
            if (owner) own(variable.id, variable.name, owner.rooms);
        }
    const inSelection = (id: string) => owners.get(id)?.rooms.some(room => selected.has(room.id)) === true;
    // 同一关内复制（keep）时，选区外的引用照原样留着，放置后仍指向原对象；记下每一条，放到别的关时用它拒绝。
    const keptOutside: string[] = [],
        keptOutsideIds = new Set<string>();
    const outside = (object: string, dependency: {name: string; rooms: MapRoom[]}, id?: string): void => {
        const target = dependency.rooms.map(roomName).join(' / ');
        const message =
            dependency.name === target
                ? englishErrorText('map.templateOutsideRoom', {object, room: target})
                : englishErrorText('map.templateOutsideSelection', {object, target: dependency.name, room: target});
        if (outsideReferences === 'reject') throw Error(message);
        if (!keptOutside.includes(message)) keptOutside.push(message);
        if (id) keptOutsideIds.add(id);
    };
    const checkLink = (id: string, object: string): void => {
        const owner = owners.get(id);
        if (owner && !inSelection(id)) {
            outside(object, owner, id);
            return;
        }
        // 根房的入边会在落位时重建；对象显式引用这扇门时，它的来源房间仍是真实依赖。
        if (owner && project.doors.some(door => door.id === id) && !doorIds.has(id)) {
            const zone = project.zones.find(zone => zone.entryDoorId === id);
            const entry =
                zone &&
                project.rooms.find(
                    room =>
                        room.zoneId === zone.id &&
                        room.connection &&
                        project.rooms.find(from => from.id === room.connection!.fromRoomId)?.zoneId === zone.parentZoneId
                );
            const from = entry && project.rooms.find(room => room.id === entry.connection!.fromRoomId);
            if (from) {
                outside(object, {...owner, rooms: [from]}, id);
                return;
            }
            throw Error(englishErrorText('map.templateInvalidObject', {object}));
        }
    };
    const referenceKeys = new Set([
        'roomId',
        'roomIds',
        'fromRoomId',
        'zoneId',
        'doorId',
        'keyId',
        'candidateZoneIds',
        'spawnRoomIds',
        'host',
        'owner',
        'target',
        'pickups',
        'doors',
        'variables',
        'mounts'
    ]);
    const checkLinks = (value: unknown, object: string, key = ''): void => {
        if (typeof value === 'string') {
            if (referenceKeys.has(key)) checkLink(value, object);
            if (parseMapObjectReference(value)) {
                const owner = addressOwner(value);
                if (owner && !owner.rooms.some(room => selected.has(room.id))) outside(object, owner);
            }
            return;
        }
        if (Array.isArray(value)) {
            for (const child of value) checkLinks(child, object, key);
            return;
        }
        if (!isRecord(value)) return;
        if (!value.$ref && typeof value.id === 'string') object = owners.get(value.id)?.name ?? object;
        if (typeof value.$ref === 'string' && typeof value.id === 'string') checkLink(value.id, object);
        for (const [childKey, child] of Object.entries(value)) {
            if (['reference', 'origin', 'roomLibrary', 'audio', 'animations'].includes(childKey)) continue;
            checkLinks(child, object, childKey);
        }
    };
    copy.rooms = rooms;
    copy.zones = keptZones.map(zone => ({...zone, ...(zone.id === root.id ? {parentZoneId: null, entryDoorId: null} : {})}));
    if (!zoneRules)
        for (const zone of copy.zones) {
            zone.enemies = [];
            for (const field of nativeSupplyFields) delete zone.nativeFields[field];
        }
    const doorIds = new Set(copy.zones.flatMap(zone => (zone.entryDoorId ? [zone.entryDoorId] : [])));
    copy.doors = copy.doors.filter(door => doorIds.has(door.id));
    copy.triggerZones = copy.triggerZones?.filter(object => selected.has(object.roomId));
    copy.interactionPoints = copy.interactionPoints?.filter(object => selected.has(object.roomId));
    copy.teleportAreas = copy.teleportAreas?.filter(object => selected.has(object.roomId));
    copy.placedModels = copy.placedModels?.filter(object => selected.has(object.roomId));
    // 按区域生效的模型替换规则只留在复制的区域上；一条规则的区域都不在选区里就不带走。
    copy.placedModelRules = copy.placedModelRules?.flatMap(rule => {
        const zoneIds = rule.zoneIds.filter(id => selectedZoneIds.has(id));
        return zoneIds.length ? [{...rule, zoneIds}] : [];
    });
    copy.systemObjects = copy.systemObjects?.filter(object =>
        mapSystemObjectScope[object.kind] === 'room'
            ? selected.has(object.roomId!)
            : mapSystemObjectScope[object.kind] === 'zone' && selectedZoneIds.has(object.zoneId!)
    );
    const objectKept = (object: MapLevelObject): boolean => inSelection(object.id) && (object.category !== 'door' || doorIds.has(object.target));
    // 机关的物品全在选区里才随房间走，有的在外面就拒绝；挂整关或全体玩家的部件跟着实例走，落位时接到目标工程（`adoptMapFeatures`）。
    const whole = (object: MapLevelObject) => object.category === 'level' || object.category === 'player';
    copy.features = copy.features.filter(feature => {
        const owned = new Set(feature.mounts.map(row => row.id)),
            mounts = copy.mounts.filter(mount => owned.has(mount.id));
        const hosts = mounts.flatMap(mount => copy.levelObjects.filter(object => object.id === mount.host && !whole(object)));
        const inside = [
            ...hosts.map(objectKept),
            ...mounts.flatMap(mount =>
                Object.values(mount.inputs ?? {}).flatMap(value => {
                    const owner = typeof value === 'string' ? addressOwner(value) : undefined;
                    return owner ? [owner.rooms.some(room => selected.has(room.id))] : [];
                })
            )
        ];
        if (inside.some(Boolean) && !inside.every(Boolean)) throw Error(englishErrorText('map.templateMechanismOutside', {mechanism: feature.name}));
        return inside.length > 0 && inside.every(Boolean);
    });
    const carriedMounts = new Set(copy.features.flatMap(feature => feature.mounts.map(row => row.id)));
    const carriedHosts = new Set(copy.mounts.filter(mount => carriedMounts.has(mount.id)).map(mount => mount.host));
    copy.mounts = copy.mounts.filter(mount => {
        const host = copy.levelObjects.find(object => object.id === mount.host);
        return host && (whole(host) ? carriedMounts.has(mount.id) : objectKept(host));
    });
    copy.levelObjects = copy.levelObjects.filter(object => (whole(object) ? carriedHosts.has(object.id) : objectKept(object)));
    const objectIds = new Set(copy.levelObjects.map(object => object.id));
    if (copy.behaviors) {
        const used = new Set(copy.mounts.map(mount => mount.behavior));
        copy.behaviors.references = copy.behaviors.references.filter(reference => used.has(reference.id));
        const definitions = new Set(copy.behaviors.references.map(reference => reference.behavior));
        copy.behaviors.definitions = copy.behaviors.definitions.filter(definition => definitions.has(definition.document.id));
    }
    const usedKeys = new Set(copy.doors.flatMap(door => (door.keyId ? [door.keyId] : [])));
    copy.pickups = copy.pickups.filter(item => usedKeys.has(item.id));
    for (const item of copy.pickups) {
        const owned = item.candidateZoneIds.flatMap(roomsOfZone);
        own(item.id, item.name, owned);
        checkLinks(item, item.name);
    }
    for (const room of copy.rooms) checkLinks(room, room.name);
    for (const door of copy.doors) checkLinks(door, door.name);
    for (const object of [
        ...(copy.triggerZones ?? []),
        ...(copy.interactionPoints ?? []),
        ...(copy.teleportAreas ?? []),
        ...(copy.placedModels ?? []),
        ...(copy.systemObjects ?? []),
        ...copy.levelObjects,
        ...copy.features
    ])
        checkLinks(object, object.name);
    for (const mount of copy.mounts) {
        const host = copy.levelObjects.find(object => object.id === mount.host)!;
        const definition = mountDefinition(copy, mount.behavior);
        checkLinks(mount, host.name);
        if (definition) {
            let document;
            try {
                document = mountedDocument(definition.document, mount);
            } catch {
                throw Error(englishErrorText('map.templateInvalidObject', {object: host.name}));
            }
            checkLinks(document.graph, host.name);
        }
    }
    const usedValues = new Set<string | number>();
    const collectValues = (value: unknown): void => {
        if (typeof value === 'string' || typeof value === 'number') usedValues.add(value);
        else if (Array.isArray(value)) for (const child of value) collectValues(child);
        else if (isRecord(value)) for (const [key, child] of Object.entries(value)) if (!['origin', 'data'].includes(key)) collectValues(child);
    };
    collectValues([copy.behaviors, copy.mounts, copy.features]);
    const sourceDefinitions = new Set(project.behaviors?.definitions.map(row => row.document.id) ?? []);
    const retainedDefinitions = new Set(copy.behaviors?.definitions.map(row => row.document.id) ?? []);
    const ownedVariables = new Set(copy.features.flatMap(feature => feature.created.variables));
    copy.variables = copy.variables.flatMap(variable => {
        if (variable.scope === 'level') {
            const retained = retainLevelGlobalRegistration(variable, sourceDefinitions, retainedDefinitions, ownedVariables.has(variable.id));
            return retained ? [retained] : [];
        }
        return (variable.scope === 'object' ? objectIds.has(variable.owner!) : usedValues.has(variable.id)) ? [variable] : [];
    });
    if (copy.roomLibrary)
        copy.roomLibrary = portableRoomArchive(
            copy.roomLibrary,
            copy.rooms.flatMap(room => (room.reference ? [room.reference] : []))
        );
    copy.zoneEvents = copy.zoneEvents?.filter(event => selectedZoneIds.has(event.zoneId));
    copy.roomLinks = copy.roomLinks?.filter(link => selected.has(link.a.roomId) && selected.has(link.b.roomId));
    delete copy.balance;
    if (project.native) {
        const layout = project.native.layouts.find(candidate => candidate.id === root.layoutId);
        for (const zone of copy.zones)
            if (hasNativeSupplies(zone.nativeFields) && project.rooms.some(room => room.zoneId === zone.id && !selected.has(room.id)))
                throw Error(englishErrorText('map.templateWholeZoneSupplies', {room: roomsOfZone(zone.id).map(roomName).join(' / ')}));
        if (!layout) throw Error(englishErrorText('map.templateOneLayout'));
        const blocks = new Map(project.native.blocks.map(block => [block.id, block])),
            needed = new Set<string>();
        const keptTerminals = new Set(
            copy.zones.flatMap(zone =>
                nativeObjects(zone.nativeFields.TerminalPlacements).flatMap(row => (typeof row.authorId === 'string' ? [row.authorId] : []))
            )
        );
        const referenceKind = (kind: string): string =>
            kind === 'block'
                ? englishErrorText('map.templateRefBlock')
                : kind === 'zone'
                  ? englishErrorText('map.templateRefZone')
                  : kind === 'terminal' || kind === 'only-terminal'
                    ? englishErrorText('map.templateRefTerminal')
                    : kind;
        const broken = (object: string, kind: string): never => {
            throw Error(englishErrorText('map.templateBrokenReference', {object, kind: referenceKind(kind)}));
        };
        const visit = (value: unknown, object: string): void => {
            if (Array.isArray(value)) {
                for (const child of value) visit(child, object);
                return;
            }
            if (!isRecord(value)) return;
            if (typeof value.authorId === 'string') object = owners.get(value.authorId)?.name ?? object;
            if (value.$ref === 'block') {
                if (typeof value.id !== 'string') broken(object, 'block');
                if (needed.has(value.id as string)) return;
                const block = blocks.get(value.id as string);
                if (!block) broken(object, 'block');
                needed.add(value.id as string);
                visit(block!.fields, object);
                return;
            }
            if (typeof value.$ref === 'string' && typeof value.id === 'string' && !selectedZoneIds.has(value.id) && value.id !== root.layoutId) {
                checkLink(value.id, object);
                if (!((value.$ref === 'terminal' || value.$ref === 'only-terminal') && keptTerminals.has(value.id)) && !keptOutsideIds.has(value.id))
                    broken(object, value.$ref);
            }
            for (const child of Object.values(value)) visit(child, object);
        };
        for (const zone of copy.zones) {
            const object = rooms
                .filter(room => room.zoneId === zone.id)
                .map(room => room.name)
                .join(' / ');
            visit(zone.nativeFields, object);
            visit(zone.enemies, object);
        }
        for (const room of copy.rooms) visit(room.enemySpawns, room.name);
        visit(layout.fields, anchor.name);
        copy.waveHosts = copy.waveHosts?.filter(assignment => needed.has(assignment.host.owner) || assignment.host.owner === root.layoutId);
        copy.waveStarts = copy.waveStarts?.filter(row => needed.has(row.host.owner) || row.host.owner === root.layoutId);
        const waveIds = new Set(copy.waveHosts?.flatMap(assignment => assignment.waves));
        copy.waves = copy.waves?.filter(wave => waveIds.has(wave.id) || [wave.settings, ...(wave.members ?? [])].some(owner => needed.has(owner)));
        for (const wave of copy.waves ?? []) {
            checkLinks(wave, wave.name);
            for (const owner of [wave.settings, ...(wave.members ?? [])]) visit({$ref: 'block', id: owner}, wave.name);
        }
        copy.scanCoverage = copy.scanCoverage?.filter(coverage => needed.has(coverage.puzzle));
        for (const coverage of copy.scanCoverage ?? []) checkLinks(coverage, anchor.name);
        const native: NativeAuthoring = clone(project.native);
        copy.native = {
            ...native,
            levelFields: {},
            layouts: [{...clone(layout), rootZoneId: root.id}],
            blocks: native.blocks.filter(block => needed.has(block.id)).map(block => clone(block)),
            dimensions: []
        };
    }
    collectValues([copy.rooms, copy.zones, copy.native, copy.zoneEvents, copy.systemObjects]);
    copy.audio = copy.audio?.filter(clip => usedValues.has(clip.reference.id));
    delete copy.animations;
    copy.entryRoomId = anchor.id;
    if (copy.entryLanding && !selected.has(copy.entryLanding.roomId)) delete copy.entryLanding;
    copy.extraction = copy.extraction && copy.extraction.kind !== 'elevator' && selected.has(copy.extraction.roomId) ? copy.extraction : null;
    copy.environment = createMapProject().environment;
    copy.name = name;
    const initialized = initializeNativeAuthoring(copy);
    const checked = validateProject(initialized);
    // 复制出的房间组本身过不了工程检查：把第一条问题原样带出来，作者知道该改哪里。
    if (!checked.valid)
        throw Error(
            englishErrorText('map.templateInvalidCopy', {
                object: rooms.map(roomName).join(' / '),
                problem: checked.errors[0]?.message ?? checked.errors[0]?.code ?? ''
            })
        );
    return keptOutside.length ? {...initialized, outsideReferences: keptOutside} : initialized;
}

export const expeditionTiers: readonly string[] = ['A', 'B', 'C', 'D', 'E'];
type TieredRundown = Pick<MapRundown, 'tiers' | 'expeditions'>;
export function rundownTiers(rundown: TieredRundown): string[] {
    const tiers = new Set<string>(Array.isArray(rundown.tiers) ? rundown.tiers : []);
    for (const entry of rundown.expeditions) {
        const tier = entry.project.native?.tier;
        if (typeof tier === 'string' && expeditionTiers.includes(tier)) tiers.add(tier);
    }
    return expeditionTiers.filter(tier => tiers.has(tier));
}
function materializeRundownTiers(rundown: MapRundown): string[] {
    const tiers = rundownTiers(rundown);
    rundown.tiers = tiers;
    return tiers;
}
export function groupExpeditionsByTier(rundown: TieredRundown) {
    return rundownTiers(rundown).map(tier => ({
        tier,
        entries: rundown.expeditions.filter(entry => entry.project.native?.tier === tier).map(entry => ({entry, slot: expeditionSlot(rundown, entry.id)}))
    }));
}
export function addExpeditionTier(rundown: MapRundown, tier: string): void {
    if (!expeditionTiers.includes(tier)) throw Error('Invalid expedition tier');
    if (rundownTiers(rundown).includes(tier)) throw Error('Expedition tier already exists');
    const tiers = materializeRundownTiers(rundown);
    rundown.tiers = [...tiers, tier].sort((left, right) => expeditionTiers.indexOf(left) - expeditionTiers.indexOf(right));
}
export function removeExpeditionTier(rundown: MapRundown, tier: string): void {
    if (!expeditionTiers.includes(tier)) throw Error('Invalid expedition tier');
    if (rundown.expeditions.some(entry => entry.project.native?.tier === tier)) throw Error('Expedition tier is not empty');
    rundown.tiers = materializeRundownTiers(rundown).filter(value => value !== tier);
}
function orderRundownExpeditions(rundown: MapRundown): void {
    const grouped = rundownTiers(rundown).flatMap(tier => rundown.expeditions.filter(entry => entry.project.native?.tier === tier));
    const rest = rundown.expeditions.filter(entry => !grouped.includes(entry));
    rundown.expeditions = [...grouped, ...rest];
}
export function positionExpedition(rundown: MapRundown, id: string, tier: string, position: number): void {
    if (!expeditionTiers.includes(tier)) throw Error('Invalid expedition tier');
    const entry = rundown.expeditions.find(candidate => candidate.id === id);
    if (!entry) throw Error('Expedition not found');
    const native = entry.project.native;
    if (!native) throw Error('Expedition has no native authoring data');
    const peers = rundown.expeditions.filter(candidate => candidate.id !== id && candidate.project.native?.tier === tier);
    if (!Number.isInteger(position) || position < 1 || position > peers.length + 1) throw Error('Invalid expedition position');
    materializeRundownTiers(rundown);
    const remaining = rundown.expeditions.filter(candidate => candidate.id !== id),
        anchor = peers[position - 1];
    let index: number;
    if (anchor) index = remaining.indexOf(anchor);
    else if (peers.length) {
        const last = peers.at(-1);
        if (!last) throw Error('Expedition ordering failed');
        index = remaining.indexOf(last) + 1;
    } else index = remaining.length;
    native.tier = tier;
    // The stored list keeps the tier the level left (taken above; an empty tier stays until removed) and gains the one it went to.
    materializeRundownTiers(rundown);
    remaining.splice(index, 0, entry);
    rundown.expeditions = remaining;
    orderRundownExpeditions(rundown);
}

export const targetRundownId = 31;
export interface RundownLevelSlot {
    tier: string;
    index: number;
    reference: string;
}
export function rundownLevelSlots(rundown: TieredRundown): Map<string, RundownLevelSlot> {
    const next = new Map<string, number>(),
        slots = new Map<string, RundownLevelSlot>(),
        used = new Set<string>();
    for (const entry of rundown.expeditions) {
        const tier = entry.project.native?.tier;
        if (typeof tier !== 'string' || !expeditionTiers.includes(tier)) continue;
        const index = entry.exportSlot ?? next.get(tier) ?? 0,
            position = tier + ':' + index;
        if (!Number.isInteger(index) || index < 0 || index >= rundownExpeditionLimit || used.has(position))
            throw Error(englishErrorText('authoringMessages.englisherrors.rundownInvalid'));
        used.add(position);
        next.set(tier, index + 1);
        slots.set(entry.id, {tier, index, reference: targetRundownId + ':' + tier + ':' + index});
    }
    return slots;
}
/** A level as the exporter and the check read it: the Rundown root owns the locked room definitions,
 * so every reader that resolves rooms (interior doors, recipe rooms, compilation) needs that archive on the project. */
export const rundownLevelProject = (rundown: Pick<MapRundown, 'roomLibrary'>, level: {project: MapProject}): MapProject => ({
    ...level.project,
    roomLibrary: level.project.roomLibrary ?? rundown.roomLibrary
});
export function expeditionSlot(rundown: TieredRundown, id: string): string {
    const slot = rundownLevelSlots(rundown).get(id);
    return slot ? slot.tier + String(slot.index + 1) : '';
}

/** 整份 Rundown 导出时带不带这一关。导出页与 `level.setExport` 共用；没有这关就报错。 */
export function setLevelExported(rundown: Pick<MapRundown, 'expeditions'>, id: string, exported: boolean): void {
    const entry = rundown.expeditions.find(row => row.id === id);
    if (!entry) throw Error('Level ' + id + ' does not exist');
    entry.exportEnabled = exported;
}
