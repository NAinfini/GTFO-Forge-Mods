import {isRecord} from './json.ts';
import {nativeEnum} from './map/native-schema.ts';
import {parseStableContentId} from './content-identity.ts';
import {parseRuntimeJson} from './map/map-balance-report.ts';

const object = (value: unknown): Record<string, unknown> => {
    if (!isRecord(value)) throw Error('content-entry-missing: invalid GearJSON packet');
    return value;
};

/** The game's eGearComponent enum names the table carried by each packet component. */
const gearComponentType = (component: number): string | null => {
    const name = nativeEnum('eGearComponent')?.members.find(row => row.value === component)?.name;
    if (!name || name === 'None' || name === 'FireMode' || name.endsWith('Type')) return null;
    if (name === 'Category') return 'GearCategory';
    if (name === 'BaseItem') return 'Item';
    if (name === 'AudioSetting') return 'WeaponAudio';
    if (name === 'MuzzleFlash') return 'WeaponMuzzleFlash';
    if (name === 'ShellCasing') return 'WeaponShellCasing';
    if (name === 'Pattern') return 'GearPattern';
    if (name === 'Palette') return 'GearPalette';
    if (name.startsWith('Decal')) return 'GearDecal';
    if (name.endsWith('Perk') || name.startsWith('PlatformPerk')) return 'GearPerk';
    if (name.includes('Attachment')) return 'GearPartAttachment';
    if (name === 'ItemFPSSettings') return name;
    return 'Gear' + name;
};
/** GearJSON is the one native string that contains typed block references. Its packet grammar
 * stays native; arbitrary strings and non-component metadata are never treated as references. */
export function rewriteRundownGearJSON(data: Record<string, unknown>, componentValue: (type: string | null, value: unknown) => unknown): void {
    const invalid = (): never => {
        throw Error('content-entry-missing: invalid GearJSON packet');
    };
    if (Object.keys(data).some(key => key !== 'GearJSON' && key.toLowerCase() === 'gearjson')) invalid();
    if (!Object.hasOwn(data, 'GearJSON')) return;
    const raw = data.GearJSON;
    if (typeof raw !== 'string') invalid();
    const gear = object(parseRuntimeJson(raw as string, 32, 'GearJSON'));
    if (Object.keys(gear).some(key => key !== 'Packet' && key.toLowerCase() === 'packet')) invalid();
    const packet = object(gear.Packet);
    if (Object.keys(packet).some(key => key !== 'Comps' && key.toLowerCase() === 'comps')) invalid();
    const comps = object(packet.Comps);
    const noReferences = (value: unknown): void => {
        if (Array.isArray(value)) {
            value.forEach(noReferences);
            return;
        }
        if (!isRecord(value)) return;
        if (Object.hasOwn(value, '$ref')) invalid();
        Object.values(value).forEach(noReferences);
    };
    for (const [key, value] of Object.entries(gear)) if (key !== 'Packet') noReferences(value);
    for (const [key, value] of Object.entries(packet)) if (key !== 'Comps') noReferences(value);
    for (const [key, component] of Object.entries(comps)) {
        if (key === 'Length') {
            if (typeof component !== 'number' || !Number.isInteger(component) || component < 1 || component > 55) invalid();
            continue;
        }
        if (!/^[a-z]{1,2}$/.test(key)) invalid();
        const slot = [...key].reduce((value, character) => value * 26 + character.charCodeAt(0) - 96, 0);
        if (
            slot < 1 ||
            slot > 54 ||
            !isRecord(component) ||
            Object.keys(component).length !== 2 ||
            !Object.hasOwn(component, 'c') ||
            !Object.hasOwn(component, 'v') ||
            typeof component.c !== 'number' ||
            !Number.isInteger(component.c) ||
            !nativeEnum('eGearComponent')?.members.some(row => row.value === component.c)
        )
            invalid();
        const row = component as Record<string, unknown>,
            type = gearComponentType(row.c as number);
        const reference = (value: unknown) =>
            type &&
            isRecord(value) &&
            Object.keys(value).length === 1 &&
            typeof value.$ref === 'string' &&
            !/[^A-Za-z0-9_/-]/.test(value.$ref) &&
            parseStableContentId(value.$ref) !== null;
        if (typeof row.v === 'number') {
            if (!Number.isSafeInteger(row.v) || row.v < 0 || row.v > 0xffffffff) invalid();
        } else if (!reference(row.v)) invalid();
        const resolved = componentValue(type, row.v);
        if (typeof resolved === 'number') {
            if (!Number.isInteger(resolved) || resolved < 0 || resolved > 65535) invalid();
        } else if (!reference(resolved)) invalid();
        row.v = resolved;
    }
    data.GearJSON = JSON.stringify(gear);
}
