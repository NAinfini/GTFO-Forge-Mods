// 地图对象地址的语法由各类别的游戏 provider 持有：model/<作者 id>；其余类别使用
// <类别>/<维度>/<层>/<区域 LocalIndex>/<键>。这一半镜像 provider 的拼写与解析，不碰
// 工程数据、绑定或 i18n；按地址查工程（区域坐标、终端序号、拒绝码与提示文案）在
// features/map 的 map-object-address.ts 里，它导入这里的语法并只补运行期查询。地址语法、
// 可寻址判定和拒绝码在网站只有这一处实现——forge 与网站页面共用同一份拼写。
//
// 单台发电机保留作者放置身份：自由设备用 author:<token>，门／目标设备用 item:<token>。
// 发电机组仍用 group<序号>；两种键与模组 MapObjectGeneratorAddress 共用同一拼写。

/** 地址语法里的全部类别，两侧仓库逐字共用。
 *  `item` 是本包摆下的定点物品：键是作者 id 去掉 `item:` 前缀，坐标是它所在房间的区域——与模组
 *  `FixedItemIdentity.Key` 逐字一致。它是关卡物品（`gtfo.level_object`），不是地图对象挂载目标：
 *  行为挂在关卡上，由拾取触发的 `address` 参数经内核自己的地址比对只听这一件。
 *  `zone` 是关卡自己的一个 Zone（`zone/<维>/<层>/<区>/zone`）：它不是地图对象，没有事实、不能挂行为，只让按地址点名的
 *  选择卡说出「这个 Zone」——运行时那张卡回答 Zone 自己的实体 `gtfo.zone:<维>:<层>:<区>`，雾、灯这些按 Zone 生效的动作
 *  收的就是它（模组 `MapObjectZoneAddress`）。 */
export const mapObjectCategories = [
    'door',
    'terminal',
    'generator',
    'trigger_zone',
    'interaction_point',
    'model',
    'enemy',
    'item',
    'shuttlebox',
    'zone',
    'sentry',
    'reactor',
    'uplink',
    'fog_repeller',
    'extraction',
    'item-rule',
    'enemy-rule',
    'model-rule'
] as const;
export type MapObjectCategory = (typeof mapObjectCategories)[number];
/** Author references carry no native coordinates. The saved name is diagnostic text only. */
export interface MapObjectReference {
    category: MapObjectCategory;
    levelId: string;
    objectId: string;
    name: string;
}
export function formatMapObjectReference(reference: MapObjectReference): string {
    return `map-object/${encodeURIComponent(reference.levelId)}/${reference.category}/${encodeURIComponent(reference.objectId)}?name=${encodeURIComponent(reference.name)}`;
}
export function parseMapObjectReference(value: unknown): MapObjectReference | null {
    if (typeof value !== 'string') return null;
    const match = /^map-object\/([^/]+)\/([^/]+)\/([^/?]+)\?name=(.*)$/.exec(value);
    if (!match || !(mapObjectCategories as readonly string[]).includes(match[2])) return null;
    try {
        const reference = {
            levelId: decodeURIComponent(match[1]),
            category: match[2] as MapObjectCategory,
            objectId: decodeURIComponent(match[3]),
            name: decodeURIComponent(match[4])
        };
        if (
            !reference.levelId ||
            !reference.objectId ||
            !reference.name ||
            reference.levelId.length > 512 ||
            reference.name.length > 512 ||
            reference.objectId.length > 4096 ||
            [reference.levelId, reference.objectId, reference.name].some(text => /[\u0000-\u001f\u007f]/.test(text))
        )
            return null;
        return formatMapObjectReference(reference) === value ? reference : null;
    } catch {
        return null;
    }
}
export function mapObjectReferenceKey(value: unknown): string | null {
    const reference = parseMapObjectReference(value);
    return reference ? JSON.stringify([reference.levelId, reference.category, reference.objectId]) : null;
}
/** Category/type checks share this parser; inspection and compilation resolve references through the level object context. */
export function parseMapObjectTarget(value: unknown): MapObjectReference | MapObjectAddress | null {
    return parseMapObjectReference(value) ?? parseMapObjectAddress(value);
}
export function formatMapObjectTarget(value: MapObjectReference | MapObjectAddress): string {
    return 'objectId' in value && 'levelId' in value ? formatMapObjectReference(value) : formatMapObjectAddress(value);
}
/** 地址类别的宿主端口种类。容器发布关卡物品实体，预放哨戒炮的原生身体是装备；
 *  上行终端使用终端实体事件；反应堆尚无实体输出，种类映射本身不证明行为能运行。
 *  触发区是地图对象，关卡 Zone 则是 `gtfo.zone`。宿主过滤与按地址点名的选择卡共读此表。 */
export const mapObjectCategoryEntityKinds = {
    door: 'gtfo.map_object.door',
    terminal: 'gtfo.map_object.terminal',
    generator: 'gtfo.map_object.generator',
    trigger_zone: 'gtfo.map_object.trigger_zone',
    interaction_point: 'gtfo.map_object',
    model: 'gtfo.map_object',
    enemy: 'gtfo.enemy',
    item: 'gtfo.level_object',
    shuttlebox: 'gtfo.map_object.shuttlebox',
    zone: 'gtfo.zone',
    sentry: 'gtfo.equipment',
    reactor: 'gtfo.map_object',
    uplink: 'gtfo.map_object.terminal',
    fog_repeller: 'gtfo.level_object',
    extraction: 'gtfo.level_object',
    'item-rule': 'gtfo.level_object',
    'enemy-rule': 'gtfo.enemy',
    'model-rule': 'gtfo.map_object'
} as const;
/** 可寻址类别。容器、反应堆与上行终端的运行序号无法从工程渲染；
 *  单台发电机与哨戒炮保留作者 id，由原生区域绑定决定坐标。 */
export const mapObjectAddressableCategories = [
    'door',
    'terminal',
    'generator',
    'trigger_zone',
    'interaction_point',
    'model',
    'enemy',
    'shuttlebox',
    'zone',
    'sentry',
    'reactor',
    'uplink',
    'fog_repeller',
    'extraction',
    'item-rule',
    'enemy-rule',
    'model-rule'
] as const;
export type MapObjectAddressableCategory = (typeof mapObjectAddressableCategories)[number];
export const mapObjectDoorToken = 'security';
const weakDoorObjectPrefix = 'weak-door:';
/** The incoming authored room connection, not the native door's random serial. */
export const weakDoorObjectId = (roomId: string): string => weakDoorObjectPrefix + roomId;
export const weakDoorRoomId = (objectId: string): string | null =>
    objectId.startsWith(weakDoorObjectPrefix) ? objectId.slice(weakDoorObjectPrefix.length) || null : null;
export function weakDoorRoomToken(roomId: string): string {
    return 'weakroom-' + [...new TextEncoder().encode(roomId)].map(value => value.toString(16).padStart(2, '0')).join('');
}
function parseWeakDoorRoomToken(key: string): string | null {
    if (!/^weakroom-(?:[0-9a-f]{2}){1,512}$/.test(key)) return null;
    try {
        const id = new TextDecoder('utf-8', {fatal: true}).decode(
            new Uint8Array(
                key
                    .slice(9)
                    .match(/../g)!
                    .map(value => parseInt(value, 16))
            )
        );
        return id.trim() === id && !/[\u0000-\u001f\u007f]/.test(id) && weakDoorRoomToken(id) === key ? id : null;
    } catch {
        return null;
    }
}
const interiorDoorObjectPrefix = 'interior-door-';
const interiorDoorTokenPrefix = 'interior-';
const encodeHex = (value: string): string => [...new TextEncoder().encode(value)].map(byte => byte.toString(16).padStart(2, '0')).join('');
const decodeHex = (value: string): string | null => {
    if (!/^(?:[0-9a-f]{2})+$/.test(value) || value.length > 4096) return null;
    try {
        return new TextDecoder('utf-8', {fatal: true}).decode(new Uint8Array(value.match(/../g)!.map(byte => parseInt(byte, 16))));
    } catch {
        return null;
    }
};
const interiorDoorPair = (roomId: string, connectorId: string): string => JSON.stringify([roomId, connectorId]);
const parseInteriorDoorPair = (value: string): {roomId: string; connectorId: string} | null => {
    const text = decodeHex(value);
    if (text === null) return null;
    try {
        const pair = JSON.parse(text);
        if (
            !Array.isArray(pair) ||
            pair.length !== 2 ||
            pair.some(part => typeof part !== 'string' || !part || part.length > 512 || part.trim() !== part || /[\u0000-\u001f\u007f-\u009f]/.test(part))
        )
            return null;
        const [roomId, connectorId] = pair as [string, string];
        return interiorDoorPair(roomId, connectorId) === text ? {roomId, connectorId} : null;
    } catch {
        return null;
    }
};
/** Stable author identity: a room instance plus the connector identity locked by its room definition. */
export const interiorDoorObjectId = (roomId: string, connectorId: string): string =>
    interiorDoorObjectPrefix + encodeHex(interiorDoorPair(roomId, connectorId));
export function parseInteriorDoorObjectId(value: string): {roomId: string; connectorId: string} | null {
    if (!value.startsWith(interiorDoorObjectPrefix)) return null;
    const pair = parseInteriorDoorPair(value.slice(interiorDoorObjectPrefix.length));
    return pair && interiorDoorObjectId(pair.roomId, pair.connectorId) === value ? pair : null;
}
/** Runtime key shared with ForgeMap: lowercase UTF-8 hex of the compact JSON pair, with no normalization. */
export const interiorDoorRuntimeToken = (roomId: string, connectorId: string): string =>
    interiorDoorTokenPrefix + encodeHex(interiorDoorPair(roomId, connectorId));
function parseInteriorDoorRuntimeToken(value: string): {roomId: string; connectorId: string} | null {
    if (!value.startsWith(interiorDoorTokenPrefix)) return null;
    const pair = parseInteriorDoorPair(value.slice(interiorDoorTokenPrefix.length));
    return pair && interiorDoorRuntimeToken(pair.roomId, pair.connectorId) === value ? pair : null;
}
/** 关卡 Zone 地址的固定键：一个 Zone 就是它自己的三个坐标，键不再区分什么。与模组 `MapObjectZoneAddress.Token` 同一拼写。 */
const mapObjectLevelZoneToken = 'zone';
/** `group<序号>` 指向一个发电机组，与模组 MapObjectGeneratorAddress.GroupPrefix 同一拼写。 */
const mapObjectGeneratorGroupPrefix = 'group';
/** 触发器区域的三个坐标。触发区由作者摆放，不带关卡生成器的坐标，三个字段是固定 0，键才是触发区
 *  自己的作者 id（`MapTriggerZone.id`，创建时生成、改名不变，且不含 `:` 与 `/`）—— 与模组
 *  `TriggerZoneAddress.ZoneCoordinate` 一致。 */
const mapObjectZoneCoordinate = '0';
interface MapObjectDoorAddress {
    category: 'door';
    dimension: number;
    layer: number;
    zone: number;
    token: string;
}
interface MapObjectTerminalAddress {
    category: 'terminal';
    dimension: number;
    layer: number;
    zone: number;
    placementIndex: number;
}
type MapObjectGeneratorAddress = {category: 'generator'; dimension: number; layer: number; zone: number} & (
    | {group: false; authorId: string}
    | {group: true; serial: number}
);
interface MapObjectZoneAddress {
    category: 'trigger_zone';
    zoneId: string;
}
interface MapObjectInteractionPointAddress {
    category: 'interaction_point';
    pointId: string;
}
interface MapObjectModelAddress {
    category: 'model';
    modelId: string;
}
interface MapObjectEnemyAddress {
    category: 'enemy';
    enemyId: string;
}
/** 随机规则（合同 M16）：键是规则 id，三个坐标恒为 0；与模组 MapObjectCategories.RuleId 同一拼写。 */
type MapObjectRuleAddress = {category: 'item-rule'; ruleId: string} | {category: 'enemy-rule'; ruleId: string} | {category: 'model-rule'; ruleId: string};
interface MapObjectItemAddress {
    category: 'item';
    dimension: number;
    layer: number;
    zone: number;
    token: string;
}
interface MapObjectFogRepellerAddress {
    category: 'fog_repeller';
    dimension: number;
    layer: number;
    zone: number;
    token: string;
}
interface MapObjectExtractionAddress {
    category: 'extraction';
    dimension: number;
    layer: number;
    zone: number;
    endpoint: 'elevator' | 'exit';
}
/** 一个传送箱（原版 Dumbwaiter）：键是它在所在区域的传送箱里的 0 起序号，按工程里的先后——导出器按同一顺序
 *  写区域的 `DumbwaiterPlacements`，模组按游戏生成的顺序编号（`MapObjectShuttleboxAddress`）。 */
interface MapObjectShuttleboxAddress {
    category: 'shuttlebox';
    dimension: number;
    layer: number;
    zone: number;
    ordinal: number;
}
interface MapObjectLevelZoneAddress {
    category: 'zone';
    dimension: number;
    layer: number;
    zone: number;
}
/** 资源箱 / 储物柜目前只能引用游戏报告的编号；跨生成、读档与联机的实例稳定性尚未验证。
 *  语法正确仅说明能记录这条地址，不证明它会一直指向同一个实例。 */
interface MapObjectRuntimeSerialAddress {
    category: 'reactor' | 'uplink';
    dimension: number;
    layer: number;
    zone: number;
    serial: number;
}
interface MapObjectSentryAddress {
    category: 'sentry';
    dimension: number;
    layer: number;
    zone: number;
    objectId: string;
}
type MapObjectAddress =
    | MapObjectDoorAddress
    | MapObjectTerminalAddress
    | MapObjectGeneratorAddress
    | MapObjectZoneAddress
    | MapObjectInteractionPointAddress
    | MapObjectModelAddress
    | MapObjectEnemyAddress
    | MapObjectRuleAddress
    | MapObjectItemAddress
    | MapObjectShuttleboxAddress
    | MapObjectLevelZoneAddress
    | MapObjectRuntimeSerialAddress
    | MapObjectSentryAddress
    | MapObjectExtractionAddress
    | MapObjectFogRepellerAddress;

/** 定点物品作者 id 的前缀，与键的语法：ASCII 字母、数字与 `-`，1–64 个（UUID 就是这样）。 */
const mapObjectFixedItemIdPrefix = 'item:';
const itemTokenPattern = /^[A-Za-z0-9-]{1,64}$/;
/** 一件定点物品的地址键：作者 id 去掉前缀；写不成键（旧 id、别的前缀）就是 null。 */
export function fixedItemToken(id: string): string | null {
    if (!id.startsWith(mapObjectFixedItemIdPrefix)) return null;
    const token = id.slice(mapObjectFixedItemIdPrefix.length);
    return itemTokenPattern.test(token) ? token : null;
}
/** 定点敌人地址只保存作者 id 的后半段；完整 id 仍以 `enemy:` 开头并服从定点放置的 64 字符上限。 */
const mapObjectFixedEnemyIdPrefix = 'enemy:';
const enemyTokenPattern = /^[A-Za-z0-9._:-]{1,58}$/;
export function fixedEnemyToken(id: string): string | null {
    if (!id.startsWith(mapObjectFixedEnemyIdPrefix)) return null;
    const token = id.slice(mapObjectFixedEnemyIdPrefix.length);
    return enemyTokenPattern.test(token) ? token : null;
}
/** 单台发电机的完整作者身份与公共键做可逆换算；数值运行序号不再是单台身份。 */
export function generatorAuthorKey(id: string): string | null {
    const match = /^(author|item):([A-Za-z0-9-]{1,64})$/.exec(id);
    return match?.[0] === id ? match[1] + '-' + match[2] : null;
}
function generatorAuthorId(key: string): string | null {
    const prefix = key.startsWith('author-') ? 'author' : key.startsWith('item-') ? 'item' : null;
    if (prefix === null) return null;
    const id = prefix + ':' + key.slice(prefix.length + 1);
    return generatorAuthorKey(id) === key ? id : null;
}

/** 导出期拒绝码：地址不存在/不可寻址、终端序号不可靠、同一地址被多个关卡共用。 */
export type MapObjectRefusalCode = 'map-object-address-unavailable' | 'map-object-address-terminal-order' | 'map-object-address-ambiguous';

const decimalPattern = /^(?:0|[1-9]\d*)$/;
const int32Max = 2147483647;
const sentryIdPattern = /^sentry-[0-9a-z-]{8,48}$/;
export const sentryObjectKey = (key: string): string | null => (sentryIdPattern.test(key) ? key : null);

/** 一个类别自己的键语法。门、终端、发电机三种键都是关卡坐标里的名字，区域键是作者写的 id。 */
interface MapObjectCategoryGrammar {
    coordinateKey: (key: string) => number | null;
    zoneKey: (key: string) => string | null;
}
/** 键是十进制坐标的类别：返回它的数值，别的写法（前导零、符号、非数字）不是这个类别的键。 */
const decimalKey = (key: string): number | null => (decimalPattern.test(key) ? Number(key) : null);
const ruleIdPattern = /^[A-Za-z0-9-]{1,64}$/;
const categoryGrammar: Record<Exclude<MapObjectCategory, 'item' | 'enemy' | 'item-rule' | 'enemy-rule' | 'model-rule'>, MapObjectCategoryGrammar> = {
    door: {coordinateKey: key => (key === mapObjectDoorToken ? 0 : null), zoneKey: () => null},
    terminal: {coordinateKey: decimalKey, zoneKey: () => null},
    generator: {
        coordinateKey: key => (key.startsWith(mapObjectGeneratorGroupPrefix) ? decimalKey(key.slice(mapObjectGeneratorGroupPrefix.length)) : null),
        zoneKey: () => null
    },
    // 区域 id 就是键，所以它不能为空、不能带 `/`（地址下一段的分隔符）或 `:`（实体 id 的分隔符）。
    trigger_zone: {
        coordinateKey: () => null,
        zoneKey: key => (key.length > 0 && !key.includes('/') && !key.includes(':') && key !== 'trigger_zone' ? key : null)
    },
    interaction_point: {
        coordinateKey: () => null,
        zoneKey: key =>
            key.length > 0 &&
            key.length <= 128 &&
            key.trim() === key &&
            !key.includes('/') &&
            !key.includes(':') &&
            key !== 'interaction_point' &&
            !/[\u0000-\u001f\u007f-\u009f]/.test(key)
                ? key
                : null
    },
    model: {
        coordinateKey: () => null,
        zoneKey: key =>
            key.length > 0 && key.length <= 128 && key.trim() === key && !key.includes('/') && key !== 'model' && !/[\u0000-\u001f\u007f-\u009f]/.test(key)
                ? key
                : null
    },
    shuttlebox: {coordinateKey: decimalKey, zoneKey: () => null},
    zone: {coordinateKey: key => (key === mapObjectLevelZoneToken ? 0 : null), zoneKey: () => null},
    sentry: {coordinateKey: () => null, zoneKey: () => null},
    reactor: {coordinateKey: decimalKey, zoneKey: () => null},
    uplink: {coordinateKey: decimalKey, zoneKey: () => null},
    fog_repeller: {coordinateKey: () => null, zoneKey: () => null},
    extraction: {coordinateKey: key => (key === 'elevator' || key === 'exit' ? 0 : null), zoneKey: () => null}
};

/** 触发区键语法：非空、不含 `/` 或 `:`、且不等于类别名自身，否则不是一个可用的触发区键。 */
export function triggerZoneKey(key: string): string | null {
    return categoryGrammar.trigger_zone.zoneKey(key);
}
/** 交互点与触发区一样由作者 id 编址，三个坐标固定为 0。 */
export function interactionPointKey(key: string): string | null {
    return categoryGrammar.interaction_point.zoneKey(key);
}
export function placedModelKey(key: string): string | null {
    return categoryGrammar.model.zoneKey(key);
}
export function placedModelAddress(id: string): string | null {
    return placedModelKey(id) ? `model/${id}` : null;
}

export function formatMapObjectAddress(address: MapObjectAddress): string {
    if (address.category === 'model') {
        const value = placedModelAddress(address.modelId);
        if (value === null) throw Error('Placed model address has no valid author identity');
        return value;
    }
    if (address.category === 'item' || address.category === 'fog_repeller')
        return [address.category, address.dimension, address.layer, address.zone, address.token].join('/');
    if (address.category === 'extraction') return [address.category, address.dimension, address.layer, address.zone, address.endpoint].join('/');
    if (address.category === 'trigger_zone')
        return [address.category, mapObjectZoneCoordinate, mapObjectZoneCoordinate, mapObjectZoneCoordinate, address.zoneId].join('/');
    if (address.category === 'interaction_point')
        return [address.category, mapObjectZoneCoordinate, mapObjectZoneCoordinate, mapObjectZoneCoordinate, address.pointId].join('/');
    if (address.category === 'enemy') {
        const token = fixedEnemyToken(address.enemyId);
        if (token === null) throw Error('Fixed enemy address has no valid author identity');
        return [address.category, mapObjectZoneCoordinate, mapObjectZoneCoordinate, mapObjectZoneCoordinate, token].join('/');
    }
    if (address.category === 'item-rule' || address.category === 'enemy-rule' || address.category === 'model-rule') {
        if (!ruleIdPattern.test(address.ruleId)) throw Error('Random rule address has no valid rule id');
        return [address.category, mapObjectZoneCoordinate, mapObjectZoneCoordinate, mapObjectZoneCoordinate, address.ruleId].join('/');
    }
    if (address.category === 'sentry') return [address.category, address.dimension, address.layer, address.zone, address.objectId].join('/');
    if (address.category === 'generator') {
        const key = address.group ? mapObjectGeneratorGroupPrefix + String(address.serial) : generatorAuthorKey(address.authorId);
        if (key === null) throw Error('Generator address has no valid author identity');
        return [address.category, address.dimension, address.layer, address.zone, key].join('/');
    }
    const key =
        address.category === 'door'
            ? address.token
            : address.category === 'terminal'
              ? String(address.placementIndex)
              : address.category === 'shuttlebox'
                ? String(address.ordinal)
                : address.category === 'zone'
                  ? mapObjectLevelZoneToken
                  : String(address.serial);
    return [address.category, address.dimension, address.layer, address.zone, key].join('/');
}
/** 只接受规范拼写：十进制无前导零、层 0–2；门键固定 security，发电机键是
 *  author-<token> / item-<token> 或 `group<序号>`，作者对象以稳定 id 为键。 */
export function parseMapObjectAddress(text: unknown): MapObjectAddress | null {
    if (typeof text !== 'string') return null;
    const parts = text.split('/');
    if (parts.length === 2 && parts[0] === 'model') {
        const modelId = placedModelKey(parts[1]);
        return modelId ? {category: 'model', modelId} : null;
    }
    if (parts.length !== 5) return null;
    const [category, dimension, layer, zone, key] = parts;
    if (!(mapObjectCategories as readonly string[]).includes(category)) return null;
    if (category === 'item' || category === 'fog_repeller') {
        if (![dimension, layer, zone].every(part => decimalPattern.test(part)) || Number(layer) > 2 || !itemTokenPattern.test(key)) return null;
        if (category === 'fog_repeller' && [dimension, zone].some(part => !Number.isSafeInteger(Number(part)) || Number(part) > int32Max)) return null;
        return {category, dimension: Number(dimension), layer: Number(layer), zone: Number(zone), token: key};
    }
    if (category === 'enemy') {
        if (dimension !== mapObjectZoneCoordinate || layer !== mapObjectZoneCoordinate || zone !== mapObjectZoneCoordinate || !enemyTokenPattern.test(key))
            return null;
        return {category, enemyId: mapObjectFixedEnemyIdPrefix + key};
    }
    if (category === 'model') return null;
    if (category === 'item-rule' || category === 'enemy-rule' || category === 'model-rule') {
        if (dimension !== mapObjectZoneCoordinate || layer !== mapObjectZoneCoordinate || zone !== mapObjectZoneCoordinate || !ruleIdPattern.test(key))
            return null;
        return {category, ruleId: key};
    }
    const grammar = categoryGrammar[category as Exclude<MapObjectCategory, 'item' | 'enemy' | 'item-rule' | 'enemy-rule' | 'model-rule'>];
    if (category === 'trigger_zone' || category === 'interaction_point') {
        const objectId = grammar.zoneKey(key);
        if (!objectId || dimension !== mapObjectZoneCoordinate || layer !== mapObjectZoneCoordinate || zone !== mapObjectZoneCoordinate) return null;
        return category === 'trigger_zone' ? {category, zoneId: objectId} : {category, pointId: objectId};
    }
    if (![dimension, layer, zone].every(part => decimalPattern.test(part))) return null;
    const parsedLayer = Number(layer);
    if (parsedLayer > 2) return null;
    const coordinates = {dimension: Number(dimension), layer: parsedLayer, zone: Number(zone)};
    if (
        (category === 'sentry' || category === 'reactor' || category === 'uplink' || category === 'extraction') &&
        (!Number.isSafeInteger(coordinates.dimension) ||
            coordinates.dimension > int32Max ||
            !Number.isSafeInteger(coordinates.zone) ||
            coordinates.zone > int32Max)
    )
        return null;
    if (category === 'sentry') {
        const objectId = sentryObjectKey(key);
        return objectId ? {category, ...coordinates, objectId} : null;
    }
    if (category === 'extraction') return key === 'elevator' || key === 'exit' ? {category, ...coordinates, endpoint: key} : null;
    if (category === 'door' && (parseWeakDoorRoomToken(key) !== null || parseInteriorDoorRuntimeToken(key) !== null))
        return {category, ...coordinates, token: key};
    if (category === 'generator') {
        const authorId = generatorAuthorId(key);
        if (authorId !== null) return {category, ...coordinates, group: false, authorId};
    }
    const serial = grammar.coordinateKey(key);
    if (serial === null) return null;
    if ((category === 'reactor' || category === 'uplink') && (!Number.isSafeInteger(serial) || serial > int32Max)) return null;
    if (category === 'door') return {category: 'door', ...coordinates, token: mapObjectDoorToken};
    if (category === 'terminal') return {category: 'terminal', ...coordinates, placementIndex: serial};
    if (category === 'shuttlebox') return {category: 'shuttlebox', ...coordinates, ordinal: serial};
    if (category === 'zone') return {category: 'zone', ...coordinates};
    if (category === 'reactor' || category === 'uplink') return {category, ...coordinates, serial};
    return {category: 'generator', ...coordinates, serial, group: true};
}
