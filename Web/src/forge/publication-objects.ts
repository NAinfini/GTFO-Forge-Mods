import {isRecord} from './json.ts';

/**
 * 发布按语义分块：Rundown 的每个关卡是一个对象，太大的关卡再把每个房间各分一块；地图太大时按房间分块；
 * 作品自带的房间库（顶层 `roomLibrary`，Rundown 与地图都有）每个房间定义一块，共用的零件资源表一块。
 * 发布请求里的作品文本只剩骨架，被分出去的位置换成 `{"$object":"<sha256>"}`，对象文本是那一块的 JSON。
 * 服务器按骨架里的哈希取回已上传的对象，原样拼回同一份作品，之后走与整份发布完全相同的校验与准入。
 * 内容不变的块哈希不变，小改动再发布只需要上传变化的那几块。
 */
export const objectDigest = /^[a-f0-9]{64}$/;
/** 一次发布最多引用的对象数。 */
export const maximumObjects = 4096;
/** 关卡文本不到这个字节数时，房间留在关卡对象里。 */
export const roomSplitBytes = 1024 * 1024;
const encoder = new TextEncoder(),
    decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true});

/** 骨架里的对象占位：恰好只有 `$object` 一个字段、值是 64 位小写十六进制摘要；否则不是占位，返回 null。 */
export function objectReference(value: unknown): string | null {
    return isRecord(value) && Object.keys(value).length === 1 && typeof value.$object === 'string' && objectDigest.test(value.$object) ? value.$object : null;
}

/** 把一份作品切成骨架和对象；没有可切的位置时骨架就是原作品、对象为空。`digest` 是调用方的 SHA-256（浏览器异步、服务器同步）。 */
export async function splitPublication(
    kind: string,
    project: unknown,
    digest: (bytes: Uint8Array) => Promise<string> | string
): Promise<{project: unknown; objects: Map<string, Uint8Array>}> {
    const objects = new Map<string, Uint8Array>();
    const put = async (value: unknown) => {
        const bytes = encoder.encode(JSON.stringify(value)),
            hash = await digest(bytes);
        objects.set(hash, bytes);
        return {$object: hash};
    };
    const byRoom = async (map: unknown) => {
        if (!isRecord(map) || !Array.isArray(map.rooms) || encoder.encode(JSON.stringify(map)).length < roomSplitBytes) return map;
        return {...map, rooms: await Promise.all(map.rooms.map(put))};
    };
    // The room definitions a work carries (its top-level library): each definition is one object and the part resources they
    // share one more, so a work whose definitions did not change sends only their digests again.
    const byDefinition = async (value: unknown) => {
        const library = isRecord(value) ? value.roomLibrary : undefined,
            rooms = isRecord(library) ? library.rooms : undefined;
        if (!isRecord(value) || !isRecord(library) || !Array.isArray(rooms)) return value;
        return {
            ...value,
            roomLibrary: {
                ...library,
                rooms: await Promise.all(rooms.map(put)),
                ...(Array.isArray(library.resources) ? {resources: await put(library.resources)} : {})
            }
        };
    };
    if (kind === 'map') return {project: await byRoom(await byDefinition(project)), objects};
    if (kind !== 'rundown' || !isRecord(project) || !Array.isArray(project.expeditions)) return {project, objects};
    const expeditions = await Promise.all(
        project.expeditions.map(async entry =>
            isRecord(entry) && entry.project !== undefined ? {...entry, project: await put(await byRoom(await byDefinition(entry.project)))} : entry
        )
    );
    return {project: await byDefinition({...project, expeditions}), objects};
}

/** 骨架里引用的对象，层层展开（关卡里的房间占位也算）；`load` 取不到对象时自行抛错，每次取用都经过它，所以调用方能按引用次数记字节。 */
export function joinPublication(kind: string, skeleton: unknown, load: (hash: string) => Uint8Array): unknown {
    const read = (hash: string) => JSON.parse(decoder.decode(load(hash))) as unknown;
    const object = (value: unknown) => {
        const hash = objectReference(value);
        return hash ? read(hash) : value;
    };
    const byRoom = (map: unknown) => (isRecord(map) && Array.isArray(map.rooms) ? {...map, rooms: map.rooms.map(object)} : map);
    const byDefinition = (value: unknown) => {
        const library = isRecord(value) ? value.roomLibrary : undefined,
            rooms = isRecord(library) ? library.rooms : undefined;
        if (!isRecord(value) || !isRecord(library) || !Array.isArray(rooms)) return value;
        return {
            ...value,
            roomLibrary: {...library, rooms: rooms.map(object), ...(library.resources !== undefined ? {resources: object(library.resources)} : {})}
        };
    };
    if (kind === 'map') return byRoom(byDefinition(skeleton));
    if (kind !== 'rundown' || !isRecord(skeleton) || !Array.isArray(skeleton.expeditions)) return skeleton;
    const joined = byDefinition(skeleton) as Record<string, unknown> & {expeditions: unknown[]};
    return {
        ...joined,
        expeditions: joined.expeditions.map(entry => {
            const hash = isRecord(entry) ? objectReference(entry.project) : null;
            return hash && isRecord(entry) ? {...entry, project: byRoom(byDefinition(read(hash)))} : entry;
        })
    };
}
