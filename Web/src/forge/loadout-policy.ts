import {packageLimits} from './generated/wire.ts';
import {sha256Bytes} from './lib/hash.ts';
import {isRelativeFile} from './lib/posix-path.ts';
import {assertForgeJson} from './json.ts';

export type LoadoutSlot = 'GearStandard' | 'GearSpecial' | 'GearClass';
type LoadoutModKey =
    | 'Firemode'
    | 'Skin'
    | 'Pattern'
    | 'DecalA'
    | 'DecalB'
    | 'PlatformPerkA'
    | 'PlatformPerkB'
    | 'PlatformPerkC'
    | 'Front'
    | 'Receiver'
    | 'Stock'
    | 'Sight'
    | 'Flashlight';

/** 策略文件只锁定随包文件摘要，不再绑定游戏程序集或插件 DLL 摘要。 */
export interface LoadoutContentPins {
    sources: readonly {path: string; sha256: string}[];
}
interface ForgeLoadoutPolicy extends LoadoutContentPins {
    format: 'gtfo-forge-loadout';
    projectId: string;
    rundownId: number;
    slots: Record<LoadoutSlot, readonly {offlineGearId: number; packetSha256: string}[]>;
}
interface LoadoutPacketInput {
    slot: LoadoutSlot;
    components: readonly {c: number; v: number}[];
    mod: Readonly<Record<LoadoutModKey, boolean>>;
}

const maxPolicyBytes = packageLimits.maximumPublishedBytes;
const uint32Max = 0xffffffff;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', {fatal: true});
const shaPattern = /^[0-9a-f]{64}$/;
const projectPattern = /^[A-Za-z0-9_]{1,128}$/;
const sourcePathPattern = /^[A-Za-z0-9._/-]+$/;
const slotNames: readonly LoadoutSlot[] = ['GearStandard', 'GearSpecial', 'GearClass'];
const modNames: readonly LoadoutModKey[] = [
    'Firemode',
    'Skin',
    'Pattern',
    'DecalA',
    'DecalB',
    'PlatformPerkA',
    'PlatformPerkB',
    'PlatformPerkC',
    'Front',
    'Receiver',
    'Stock',
    'Sight',
    'Flashlight'
];
const packetDomain = encoder.encode('gtfo-forge-loadout-packet');
const typedArrayPrototype = Object.getPrototypeOf(Uint8Array.prototype);
const typedArrayTag = Object.getOwnPropertyDescriptor(typedArrayPrototype, Symbol.toStringTag)!.get!;
const typedArrayByteLength = Object.getOwnPropertyDescriptor(typedArrayPrototype, 'byteLength')!.get!;
const typedArrayBuffer = Object.getOwnPropertyDescriptor(typedArrayPrototype, 'buffer')!.get!;
const arrayBufferByteLength = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'byteLength')!.get!;
const copyUint8Array = Uint8Array.prototype.set;

function fail(message: string): never {
    throw Error(message);
}
function exactRecord(value: unknown, keys: readonly string[], path: string): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`Invalid ${path}`);
    const object = value as Record<string, unknown>;
    const own = Object.getOwnPropertyNames(object);
    if (own.length !== keys.length || !keys.every(key => own.includes(key))) fail(`Invalid ${path} fields`);
    for (const key of keys) {
        const descriptor = Object.getOwnPropertyDescriptor(object, key);
        if (!descriptor || !descriptor.enumerable || !('value' in descriptor)) fail(`Invalid ${path}.${key}`);
    }
    return object;
}
function exactArray(value: unknown, path: string): unknown[] {
    if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) fail(`Invalid ${path}`);
    const own = Object.getOwnPropertyNames(value);
    if (own.length !== value.length + 1 || !own.includes('length')) fail(`Invalid ${path} fields`);
    for (let index = 0; index < value.length; index++) {
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
        if (!descriptor || !descriptor.enumerable || !('value' in descriptor)) fail(`Invalid ${path}[${index}]`);
    }
    return value;
}
function integer(value: unknown, min: number, max: number, path: string): number {
    if (typeof value !== 'number' || !Number.isInteger(value) || Object.is(value, -0) || value < min || value > max) fail(`Invalid ${path}`);
    return value;
}
function sha256(value: unknown, path: string): string {
    if (typeof value !== 'string' || !shaPattern.test(value)) fail(`Invalid ${path}`);
    return value;
}
function ordinal(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}
function sourcePath(value: unknown, path: string): string {
    if (typeof value !== 'string' || value.length > 512 || !sourcePathPattern.test(value) || !isRelativeFile(value)) fail(`Invalid ${path}`);
    return value;
}

function normalizeSources(sourcesValue: unknown, path: string): readonly {path: string; sha256: string}[] {
    const sourcesArray = exactArray(sourcesValue, `${path}.sources`);
    if (sourcesArray.length < 1) fail(`Invalid ${path}.sources count`);
    const sourceKeys = new Set<string>();
    return sourcesArray
        .map((value, index) => {
            const item = exactRecord(value, ['path', 'sha256'], `${path}.sources[${index}]`);
            const normalizedPath = sourcePath(item.path, `${path}.sources[${index}].path`);
            const duplicateKey = normalizedPath.toLowerCase();
            if (sourceKeys.has(duplicateKey)) fail(`Duplicate ${path} source path`);
            sourceKeys.add(duplicateKey);
            return {path: normalizedPath, sha256: sha256(item.sha256, `${path}.sources[${index}].sha256`)};
        })
        .sort((a, b) => ordinal(a.path, b.path));
}

function normalizePolicy(value: unknown): ForgeLoadoutPolicy {
    const root = exactRecord(value, ['format', 'projectId', 'rundownId', 'sources', 'slots'], 'loadout policy');
    if (root.format !== 'gtfo-forge-loadout') fail('Invalid loadout policy format');
    if (typeof root.projectId !== 'string' || !projectPattern.test(root.projectId)) fail('Invalid loadout policy projectId');
    const rundownId = integer(root.rundownId, 1, uint32Max, 'loadout policy rundownId');
    const sources = normalizeSources(root.sources, 'loadout policy');
    const slotsObject = exactRecord(root.slots, slotNames, 'loadout policy slots');
    const seenOfflineGearIds = new Set<number>();
    let total = 0;
    const slots = {} as Record<LoadoutSlot, {offlineGearId: number; packetSha256: string}[]>;
    for (const slot of slotNames) {
        const values = exactArray(slotsObject[slot], `loadout policy slots.${slot}`);
        total += values.length;
        if (total > 256) fail('Loadout policy slot budget exceeded');
        slots[slot] = values
            .map((value, index) => {
                const item = exactRecord(value, ['offlineGearId', 'packetSha256'], `loadout policy slots.${slot}[${index}]`);
                const offlineGearId = integer(item.offlineGearId, 1, uint32Max, `loadout policy slots.${slot}[${index}].offlineGearId`);
                if (seenOfflineGearIds.has(offlineGearId)) fail(`Duplicate loadout policy offlineGearId: ${offlineGearId}`);
                seenOfflineGearIds.add(offlineGearId);
                return {offlineGearId, packetSha256: sha256(item.packetSha256, `loadout policy slots.${slot}[${index}].packetSha256`)};
            })
            .sort((a, b) => a.offlineGearId - b.offlineGearId);
    }
    return {
        format: 'gtfo-forge-loadout',
        projectId: root.projectId,
        rundownId,
        sources,
        slots
    };
}

function policyBytes(value: unknown): {policy: ForgeLoadoutPolicy; bytes: Uint8Array} {
    assertForgeJson(value, 'loadoutPolicy');
    const policy = normalizePolicy(value);
    const bytes = encoder.encode(JSON.stringify(policy) + '\n');
    if (bytes.byteLength > maxPolicyBytes) fail('Loadout policy byte budget exceeded');
    return {policy, bytes};
}
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
    if (a.byteLength !== b.byteLength) return false;
    for (let index = 0; index < a.byteLength; index++) if (a[index] !== b[index]) return false;
    return true;
}
function snapshotBytes(value: unknown, path: string, maxLength = Number.MAX_SAFE_INTEGER): Uint8Array<ArrayBuffer> {
    let length: number;
    try {
        if (typedArrayTag.call(value) !== 'Uint8Array') fail(`Invalid ${path}`);
        length = typedArrayByteLength.call(value) as number;
        arrayBufferByteLength.call(typedArrayBuffer.call(value));
    } catch {
        fail(`Invalid ${path}`);
    }
    if (length > maxLength) fail(`Invalid ${path}`);
    const owned = new Uint8Array(new ArrayBuffer(length));
    try {
        copyUint8Array.call(owned, value as Uint8Array);
    } catch {
        fail(`Invalid ${path}`);
    }
    return owned;
}

export function readLoadoutPolicy(bytes: Uint8Array): ForgeLoadoutPolicy {
    const owned = snapshotBytes(bytes, 'loadout policy bytes', maxPolicyBytes);
    if (owned.byteLength >= 3 && owned[0] === 0xef && owned[1] === 0xbb && owned[2] === 0xbf) fail('Loadout policy BOM is not allowed');
    let text: string;
    try {
        text = decoder.decode(owned);
    } catch {
        fail('Invalid loadout policy UTF-8');
    }
    let value: unknown;
    try {
        value = JSON.parse(text);
    } catch {
        fail('Invalid loadout policy JSON');
    }
    const canonical = policyBytes(value);
    if (!sameBytes(owned, canonical.bytes)) fail('Loadout policy is not canonical');
    return canonical.policy;
}

export function writeLoadoutPolicy(value: unknown): Uint8Array {
    return policyBytes(value).bytes;
}

/** 原生 `GearJSON` 里 `Packet.Comps` 的字母键写法（a…bb 共 54 槽 + `Length`）读成规范分量表。
 *  网站导出链路只有这一处把该写法翻成分量表：Rundown 的替换装备池与包内 loadout 策略文件都拿它
 *  去喂 `encodeLoadoutPacket`，所以不存在第二份"就地拼包"实现，包摘要与游戏侧读到的分量必然同源。 */
export function readLoadoutPacketComponents(value: unknown): readonly {c: number; v: number}[] {
    assertForgeJson(value, 'loadoutPacketComponents');
    const object = value as Record<string, unknown>;
    if (!object || typeof object !== 'object' || Array.isArray(object)) fail('Invalid loadout packet components');
    if (!Object.hasOwn(object, 'Length')) fail('Invalid loadout packet components Length');
    // 只核对 `Length` 自身落在原生 a…bb 的取值范围内；它与条目数的关系在原生数据里并不一致
    // （模板是条目数 + 1，部分原版 packet 不是），所以它不参与分量表的推导。
    integer(object.Length, 1, 55, 'loadout packet components Length');
    const components: {c: number; v: number}[] = [];
    for (const key of Object.getOwnPropertyNames(object)) {
        if (key === 'Length') continue;
        if (!/^[a-z]{1,2}$/.test(key)) fail(`Invalid loadout packet component key: ${key}`);
        let index = 0;
        for (const character of key) index = index * 26 + (character.charCodeAt(0) - 96);
        if (index < 1 || index > 54) fail(`Invalid loadout packet component key: ${key}`);
        const descriptor = Object.getOwnPropertyDescriptor(object, key);
        if (!descriptor || !descriptor.enumerable || !('value' in descriptor)) fail(`Invalid loadout packet component ${key}`);
        const entry = exactRecord(descriptor.value, ['c', 'v'], `loadout packet component ${key}`);
        components.push({c: integer(entry.c, 1, 54, `loadout packet component ${key}.c`), v: integer(entry.v, 0, 65535, `loadout packet component ${key}.v`)});
    }
    return components.sort((a, b) => a.c - b.c);
}

export function encodeLoadoutPacket(input: LoadoutPacketInput): Uint8Array {
    assertForgeJson(input, 'loadoutPacket');
    const root = exactRecord(input, ['slot', 'components', 'mod'], 'loadout packet');
    if (typeof root.slot !== 'string' || !slotNames.includes(root.slot as LoadoutSlot)) fail('Invalid loadout packet slot');
    const components = exactArray(root.components, 'loadout packet components');
    if (components.length > 54) fail('Loadout packet component budget exceeded');
    const values = new Uint16Array(54);
    const seen = new Set<number>();
    let nonzero = 0;
    for (let index = 0; index < components.length; index++) {
        const item = exactRecord(components[index], ['c', 'v'], `loadout packet components[${index}]`);
        const c = integer(item.c, 1, 54, `loadout packet components[${index}].c`);
        const v = integer(item.v, 0, 65535, `loadout packet components[${index}].v`);
        if (seen.has(c)) fail(`Duplicate loadout packet component: ${c}`);
        seen.add(c);
        values[c - 1] = v;
        if (v !== 0) nonzero++;
    }
    if (nonzero > 20) fail('Loadout packet nonzero component budget exceeded');
    if (values[1] === 0 || values[2] === 0) fail('Loadout packet components 2 and 3 are required');
    const mod = exactRecord(root.mod, modNames, 'loadout packet mod');
    for (const key of modNames) if (typeof mod[key] !== 'boolean') fail(`Invalid loadout packet mod.${key}`);
    const output = new Uint8Array(148);
    output.set(packetDomain, 0);
    output[packetDomain.length] = 0;
    output[packetDomain.length + 1] = ({GearStandard: 1, GearSpecial: 2, GearClass: 3} as const)[root.slot as LoadoutSlot];
    const view = new DataView(output.buffer);
    const componentsOffset = packetDomain.length + 2;
    for (let index = 0; index < values.length; index++) view.setUint16(componentsOffset + index * 2, values[index], true);
    const modOffset = componentsOffset + values.length * 2;
    for (let index = 0; index < modNames.length; index++) output[modOffset + index] = mod[modNames[index]] ? 1 : 0;
    return output;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
    const owned = snapshotBytes(bytes, 'SHA-256 input');
    return sha256Bytes(owned.buffer);
}
