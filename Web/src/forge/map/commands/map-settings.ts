import {getLanguage, hasMessage, t} from '../../../shared/i18n/i18n.ts';
import {CommandFailure} from '../../lib/page-commands.ts';
import {mapControl, mapControlHelp, mapControlText, mapFields, mapGroupProps, mapRoomControls} from '../map-fields.ts';
import type {PublishedMapField as MapField} from '../map-field-projection.ts';
import {nativeClassFieldsOf, nativeEnum, nativeField, nativeReferenceTarget} from '../native-schema.ts';
import {blockFor} from '../map-native-lookup.ts';
import {editNativeBlock} from '../map-native-document.ts';
import {createNativeEditingView, submitNativeEdit, canvasZoneFields} from '../map-native-authoring.ts';
import {resolveObjectiveContext} from '../map-native-objective-context.ts';
import {nativeNumber, nativeObject, nativeString} from '../map-native-values.ts';
import {setZoneContainerShare, zoneContainerShare} from '../map-native-supplies.ts';
import {defaultInfectionPerSecond} from '../map-environment.ts';
import {defaultGlobalLight, nativeLightMaximum} from '../map-global-light.ts';
import {
    createSystemObject,
    dimensionWarpRules,
    dimensionWarpSettings,
    levelSystemObject,
    setDimensionWarpRule,
    setSystemValue,
    systemFieldSpec,
    systemValue,
    type SystemValue
} from '../map-system-objects.ts';
import type {NativeBlock, MapProject} from '../map-types.ts';
import type {NativeDataBlock, NativeGameData} from '../map-native-types.ts';
import type {JsonValue} from '../../contracts.ts';
import {zoneTitle} from '../map-zone-alias.ts';
import {notFound, zoneOf} from './map-command-context.ts';
import {deepCopyForgeJson, errorMessage} from '../../json.ts';
import {officialEnemyType} from '../map-enemy-mounts.ts';
import {fixedEnemyTypeLabel} from '../map-fixed-placement.ts';
import {nativeItemName} from '../../equipment/native-item-name.ts';
import {scanPresetLabels} from '../map-scan-names.ts';
import {objectFieldControl, objectFieldLookup, objectSchemaRows} from '../object-field-paths.ts';
import {rundownDecidedUnlockFields} from '../rundown-unlock.ts';
import {authorText, authorTextBlank, isTextResource, readTextResource, type AuthorText} from '../../text-resource.ts';
import {mapAuthoringLanguage} from '../map-authoring-language.ts';

/** The numbers, switches, choices, texts and lists the player edits on the map workshop's panels, as one list the assistant can read and set.
 *  Names, ranges and choices come from the field catalogue the panels themselves use (`map-fields.generated.json`), so the model
 *  sees exactly the words and limits the player sees; nothing here is a second definition of a field. */
export type SettingKind = 'number' | 'switch' | 'option' | 'color' | 'text' | 'vector' | 'row' | 'list';
/** Where a setting lives: a zone's own fields, a data block (wave, enemy group, balance, scan), an objective, the start fog, the global
 *  light, a dimension's warp rules, the level's global-wave object. */
export type SettingScope = 'zone' | 'supply' | 'block' | 'objective' | 'fog' | 'light' | 'warp' | 'system' | 'level';
/** One scalar the list items (or a list of plain values) are made of. */
export interface ItemField {
    name: string;
    label: string;
    kind: 'number' | 'switch' | 'option';
    integer: boolean;
    enumType?: string;
    refType?: string;
}
export interface ListItem {
    scalar?: ItemField;
    fields?: ItemField[];
}
export interface MapSetting {
    id: string;
    kind: SettingKind;
    scope: SettingScope;
    /** Data block type (scope block), or the root the path starts from. */
    block: string;
    path: readonly string[];
    control: string;
    integer: boolean;
    /** The native enum or reference target the choices come from. */
    enumType?: string;
    refType?: string;
    /** Key inside `project.environment.fog` / `globalLight`, the warp rule, or the system object field. */
    key?: string;
    min?: number;
    max?: number;
    /** Catalogue names, for settings whose control is shared or missing. */
    names?: {zh: string; en: string};
    item?: ListItem;
    /** A text the game shows in the player's language (a localized text of the level or an objective): written as a text resource. */
    localized?: boolean;
    /** Unit of the field itself, for a control that names none. */
    unit?: string;
}
export interface SettingTarget {
    zone?: string;
    block?: number;
    layer?: 0 | 1 | 2;
    chain?: string;
    dimension?: string;
}

const blockTypes = [
    'SurvivalWaveSettings',
    'SurvivalWavePopulation',
    'EnemyGroup',
    'ExpeditionBalance',
    'ChainedPuzzle',
    'ConsumableDistribution',
    'BigPickupDistribution'
] as const;
/** Zone fields the canvas, the door commands or a dedicated panel own; the settings list never offers them. */
const zoneOwned = new Set<string>([
    ...canvasZoneFields,
    'ProgressionPuzzleToEnter',
    'SecurityGateToEnter',
    'IsCheckpointDoor',
    'EnemySpawningInZone',
    'StaticSpawnDataContainers',
    'TerminalPlacements',
    'SpecificTerminalSpawnDatas',
    'SpecificPickupSpawningDatas',
    'DumbwaiterPlacements'
]);
/** Lists with their own commands (events) or owned by another panel (terminals, retrieve items). */
const listOwned = (field: MapField) => /Events(On|$)/.test(field.path) || /Terminal|Retrieve_Items/.test(field.path);
const fogKeys: Readonly<Record<string, string>> = {
    fogEnabled: 'enabled',
    fogDensity: 'density',
    fogLowDensity: 'lowDensity',
    fogHeight: 'height',
    fogLowRange: 'lowRange',
    infectionRate: 'infectionPerSecond',
    fogFlowSpeed: 'flowSpeed',
    fogPatchSize: 'patchSize'
};

function itemFieldOf(label: string, name: string, field: {kind: string; type: string}): ItemField | null {
    if (field.kind === 'scalar' && field.type === 'Boolean') return {name, label, kind: 'switch', integer: false};
    if (field.kind === 'scalar' && field.type !== 'String') return {name, label, kind: 'number', integer: field.type !== 'Single'};
    if (field.kind === 'enum') return {name, label, kind: 'option', integer: true, enumType: field.type};
    if (field.kind === 'ref') return {name, label, kind: 'option', integer: true, refType: nativeReferenceTarget(field.type, [name]) ?? undefined};
    return null;
}
/** What a list is made of: plain values, or objects whose plain fields can be set one by one (nested objects start at their defaults). */
function listItemOf(field: Pick<MapField, 'block' | 'path' | 'nameZh' | 'nameEn'>, type: string, path: readonly string[]): ListItem | null {
    const native = nativeField(type, path);
    if (!native || native.kind !== 'list' || !native.item) return null;
    const label = (name: string) => {
        const known = mapFields().find(row => row.id === 'map.' + field.block + '.' + field.path + '.' + name);
        return known ? (getLanguage().startsWith('zh') ? known.nameZh : known.nameEn) : name;
    };
    if (native.item.kind === 'object') {
        const fields = nativeClassFieldsOf(native.item.type)
            .filter(row => !['persistentID', 'name', 'internalEnabled', 'authorId'].includes(row.name))
            .flatMap(row => {
                const made = itemFieldOf(label(row.name), row.name, row);
                return made ? [made] : [];
            });
        return fields.length ? {fields} : null;
    }
    const scalar = itemFieldOf(getLanguage().startsWith('zh') ? field.nameZh : field.nameEn, '', native.item);
    return scalar ? {scalar} : null;
}

let cached: MapSetting[] | undefined;
/** The settings, built once from the field catalogue (which the page loads before the editor opens). */
export function mapSettings(): readonly MapSetting[] {
    if (cached) return cached;
    const fields = mapFields().filter(field => field.host === 'map' && field.editor.surface === 'control');
    const lists = fields.filter(field => field.type === 'list').map(field => field.block + '.' + field.path + '.');
    const rows: MapSetting[] = [];
    const add = (
        field: MapField,
        setting: Omit<MapSetting, 'id' | 'kind' | 'control' | 'integer' | 'min' | 'max'> & {control?: string; kind?: SettingKind}
    ): void => {
        const control = setting.control ?? field.editor.controls[0]!;
        const meta = mapControl(control);
        const kind: SettingKind | null =
            setting.kind ??
            (field.type === 'boolean'
                ? 'switch'
                : field.type === 'number' || field.type === 'integer'
                  ? 'number'
                  : field.type === 'enum' || field.type === 'reference'
                    ? 'option'
                    : field.type === 'string'
                      ? 'text'
                      : null);
        if (!kind) return;
        const {kind: _kind, control: _control, ...rest} = setting;
        const min = meta.min ?? field.min,
            max = meta.max ?? field.max;
        rows.push({
            ...rest,
            id: field.id.replace(/^map\./, ''),
            kind,
            control,
            integer: field.type === 'integer' || meta.integer === true,
            ...(field.unit ? {unit: field.unit} : {}),
            ...(typeof min === 'number' ? {min} : {}),
            ...(typeof max === 'number' ? {max} : {})
        });
    };
    for (const field of fields) {
        if (lists.some(prefix => (field.block + '.' + field.path).startsWith(prefix))) continue;
        const path = field.path.split('.');
        if (field.block === 'forge.globalWave.Settings') {
            const spec = systemFieldSpec('global-wave', field.editor.controls[0]!.replace('system.global-wave.', ''));
            if (spec)
                add(field, {
                    scope: 'system',
                    block: 'global-wave',
                    path: [],
                    key: spec.key,
                    kind: spec.type === 'number-list' ? 'row' : 'number',
                    names: {zh: field.nameZh, en: field.nameEn}
                });
            continue;
        }
        if (field.block === 'FogSettings') {
            const control = field.editor.controls.find(row => row.replace('map-environment-panel.', '') in fogKeys);
            if (field.path === 'DensityNoiseDirection')
                add(field, {
                    scope: 'fog',
                    block: 'environment',
                    path: [],
                    key: 'flowDirection',
                    kind: 'vector',
                    control: 'map-environment-panel.fogFlowX',
                    names: {zh: field.nameZh, en: field.nameEn}
                });
            else if (control) add(field, {scope: 'fog', block: 'environment', path: [], key: fogKeys[control.replace('map-environment-panel.', '')]!, control});
            continue;
        }
        if (field.block === 'Dimension') {
            const rule = dimensionWarpRules.find(name => field.path.endsWith(name));
            if (rule) add(field, {scope: 'warp', block: 'Dimension', path: [], key: rule});
            continue;
        }
        const listed = field.type === 'list';
        if (field.block === 'LevelLayout' && path[0] === 'Zones') {
            const rest = path.slice(1);
            if (zoneOwned.has(rest[0]!) || (listed && listOwned(field))) continue;
            const item = listed ? listItemOf(field, 'ExpeditionZoneData', rest) : undefined;
            if (listed && !item) continue;
            add(field, {
                scope: 'zone',
                block: 'ExpeditionZoneData',
                path: rest,
                ...enumOf(field, 'ExpeditionZoneData', rest),
                ...(listed ? {kind: 'list' as const, item: item!, names: {zh: field.nameZh, en: field.nameEn}} : {})
            });
            continue;
        }
        if (field.block === 'ActiveEnemyWaveData') {
            add(field, {scope: 'zone', block: 'ExpeditionZoneData', path: ['ActiveEnemyWave', ...path], ...enumOf(field, 'ActiveEnemyWaveData', path)});
            continue;
        }
        // A zone's consumable share is the zone setting `Zone.ConsumableContainerShare`; a setting on a catalogue block id would leave the zones' own blocks unchanged.
        if (field.id === 'map.ConsumableDistribution.ChanceToSpawnInResourceContainer') continue;
        const scoped =
            field.block === 'WardenObjective' ? 'objective' : (blockTypes as readonly string[]).includes(field.block) && path.length === 1 ? 'block' : null;
        if (!scoped) continue;
        if (listed) {
            const item = listOwned(field) ? null : listItemOf(field, field.block, path);
            if (item) add(field, {scope: scoped, block: field.block, path, kind: 'list', item, names: {zh: field.nameZh, en: field.nameEn}});
            continue;
        }
        // A text of the game's text table: the author's own words, as the panels write them, not a pick among vanilla text ids.
        if (nativeField(field.block, path)?.kind === 'localizedText') add(field, {scope: scoped, block: field.block, path, kind: 'text', localized: true});
        else add(field, {scope: scoped, block: field.block, path, ...enumOf(field, field.block, path)});
    }
    // Objective settings the panels show that the field catalogue has no entry for (phase hints, countdown titles, the timed terminal
    // sequence, when the exit waves and effects run): the control itself names the native field.
    const listed = new Set(rows.map(row => row.id));
    for (const control of mapRoomControls()) {
        const path = control.path,
            id = 'WardenObjective.' + path;
        if (!path || !/^(objective(Text)?|hsu|reactor)\./.test(control.key) || listed.has(id)) continue;
        const native = nativeField('WardenObjective', [path]);
        if (!native || native.kind === 'list') continue;
        const {min, max} = control,
            base = {id, scope: 'objective' as const, block: 'WardenObjective', path: [path], control: control.key};
        if (native.kind === 'localizedText') rows.push({...base, kind: 'text', integer: false, localized: true});
        else if (native.kind === 'enum') rows.push({...base, kind: 'option', integer: true, enumType: native.type});
        else if (native.kind === 'scalar' && native.type === 'Boolean') rows.push({...base, kind: 'switch', integer: false});
        else if (native.kind === 'scalar' && native.type !== 'String')
            rows.push({...base, kind: 'number', integer: native.type !== 'Single', ...(min !== undefined ? {min} : {}), ...(max !== undefined ? {max} : {})});
        listed.add(id);
    }
    return (cached = rows);
}
/** Environment settings the catalogue has no field for: the start fog colour and the global light. */
const environmentSettings: readonly MapSetting[] = [
    {id: 'Environment.Fog.color', kind: 'color', scope: 'fog', block: 'environment', path: [], key: 'color', control: 'environment.fogColor', integer: false},
    {
        id: 'Environment.Fog.toxic',
        kind: 'switch',
        scope: 'fog',
        block: 'environment',
        path: [],
        key: 'toxic',
        control: 'map-environment-panel.fogToxic',
        integer: false
    },
    {id: 'Environment.GlobalLight.enabled', kind: 'switch', scope: 'light', block: 'environment', path: [], key: 'enabled', control: '', integer: false},
    {
        id: 'Environment.GlobalLight.brightness',
        kind: 'number',
        scope: 'light',
        block: 'environment',
        path: [],
        key: 'brightness',
        control: '',
        integer: false,
        min: 0,
        max: nativeLightMaximum
    },
    {id: 'Environment.GlobalLight.color', kind: 'color', scope: 'light', block: 'environment', path: [], key: 'color', control: '', integer: false}
];
/** A zone's share of random consumables that go into resource containers: it lives in the zone's own consumable block, which has no catalogue field a zone setting could point at. */
const zoneSupplySettings: readonly MapSetting[] = [
    {
        id: 'Zone.ConsumableContainerShare',
        kind: 'number',
        scope: 'supply',
        block: 'ConsumableDistribution',
        path: [],
        control: '',
        integer: false,
        min: 0,
        max: 1
    }
];
let levelCached: MapSetting[] | undefined;
/** The level's own vanilla settings, the rows the level panel's "more settings" offers (ExpeditionInTierData, the same schema rows and
 *  projected controls), minus the unlock fields the rundown decides. Ids are `Level.<path>`. */
function levelSettings(): readonly MapSetting[] {
    if (levelCached) return levelCached;
    const root = 'ExpeditionInTierData',
        lookup = objectFieldLookup(mapFields(), root);
    const rows: MapSetting[] = [];
    for (const row of objectSchemaRows(root)) {
        if ((rundownDecidedUnlockFields as readonly string[]).includes(row.path[0]!)) continue;
        const field = lookup(row),
            control = objectFieldControl(root, row, field);
        if (!control) continue;
        const native = row.field,
            meta = mapControl(control),
            names = field ? {zh: field.nameZh, en: field.nameEn} : undefined;
        const base = {id: 'Level.' + row.path.join('.'), scope: 'level' as const, block: root, path: row.path, control, ...(names ? {names} : {})};
        const bounds = {...(meta.min !== undefined ? {min: meta.min} : {}), ...(meta.max !== undefined ? {max: meta.max} : {})};
        if (native.kind === 'enum') rows.push({...base, kind: 'option', integer: true, enumType: native.type});
        else if (native.kind === 'ref') {
            const target = nativeReferenceTarget(root, row.path);
            rows.push({...base, kind: 'option', integer: true, ...(target ? {refType: target} : {})});
        } else if (native.kind === 'localizedText') rows.push({...base, kind: 'text', integer: false, localized: true});
        else if (native.kind === 'scalar')
            rows.push(
                native.type === 'Boolean'
                    ? {...base, kind: 'switch', integer: false}
                    : native.type === 'String'
                      ? {...base, kind: 'text', integer: false}
                      : {...base, kind: 'number', integer: native.type !== 'Single', ...bounds}
            );
        else if (native.kind === 'builtin') rows.push({...base, kind: native.type === 'Color' ? 'color' : 'vector', integer: false});
        else if (native.kind === 'list') {
            const item = listItemOf(
                field ?? {block: root, path: row.path.join('.'), nameZh: mapControlText(control), nameEn: mapControlText(control)},
                root,
                row.path
            );
            if (item) rows.push({...base, kind: 'list', integer: false, item, names: names ?? {zh: mapControlText(control), en: mapControlText(control)}});
            else console.warn('[map settings] level list ' + row.path.join('.') + ' has no plain fields a command can set; it stays panel-only');
        } else console.warn('[map settings] level field ' + row.path.join('.') + ' of kind ' + native.kind + ' has no command form');
    }
    return (levelCached = rows);
}
export const allSettings = (): readonly MapSetting[] => [...environmentSettings, ...zoneSupplySettings, ...mapSettings(), ...levelSettings()];
export function settingById(id: string): MapSetting {
    const found = allSettings().find(row => row.id === id);
    if (!found) throw new CommandFailure('NOT_FOUND', 'Unknown setting ' + id + '; find ids with map_fields', 'setting');
    return found;
}
function enumOf(field: MapField, type: string, path: readonly string[]): {enumType?: string; refType?: string} {
    if (field.type === 'enum') {
        const native = nativeField(type, path);
        return native?.kind === 'enum' ? {enumType: native.type} : {};
    }
    if (field.type === 'reference') {
        const target = nativeReferenceTarget(type, path);
        return target ? {refType: target} : field.targetBlock ? {refType: field.targetBlock} : {};
    }
    return {};
}

// ---- Words the player sees ----
const zh = () => getLanguage().startsWith('zh');
export function settingName(setting: MapSetting): string {
    if (setting.id.startsWith('Environment.GlobalLight.')) {
        const key = setting.key === 'color' ? 'color_label' : setting.key!;
        return t(('mapEnvironment.global_light.' + key) as never);
    }
    if (setting.id === 'Zone.ConsumableContainerShare') return t('mapInspector.moreSettings.consumableContainerShare');
    return setting.names ? (zh() ? setting.names.zh : setting.names.en) : mapControlText(setting.control);
}
export function settingGroup(setting: MapSetting): string {
    if (setting.id.startsWith('Environment.GlobalLight.')) return t('mapEnvironment.global_light.enabled');
    try {
        return mapGroupProps(mapControl(setting.control).group).title;
    } catch {
        return '';
    }
}
export function settingHelp(setting: MapSetting): string {
    return setting.control && !setting.names && !setting.id.startsWith('Environment.GlobalLight.') ? mapControlHelp(setting.control) : '';
}
/** What a number without a unit counts, by the game's own field name: tried in order, the first that fits. */
const measures: readonly (readonly [RegExp, string])[] = [
    [/Chance|Prob/, 'chance 0–1'],
    [/Weight/, 'relative weight'],
    [/Seed/, 'seed: any whole number, another one gives another result'],
    [/Multi|Boost|Scale|Pow$|Relative|Blend/, 'factor, 1 = unchanged'],
    [/Sound/, 'sound event id'],
    [/Points|Score|Cost|Heat|Population/, 'points'],
    [/Health/, 'health points'],
    [/AreaDistance/, 'areas away from the players'],
    [/Index/, 'index, counted from 0'],
    [/PerZone$/, 'amount per zone'],
    [/RampOverTime/, 's']
];
export function settingUnit(setting: MapSetting): string | undefined {
    if (setting.kind !== 'number' || !setting.control) return undefined;
    const unit =
        mapControl(setting.control).unit ??
        setting.unit ??
        measures.find(([name]) => name.test(setting.path.at(-1) ?? setting.key ?? ''))?.[1] ??
        (setting.integer ? 'how many' : undefined);
    const key = unit && ({s: 'seconds', m: 'meters', 'm/s': 'metersPerSecond', '°': 'degrees'} as Record<string, string>)[unit];
    return unit ? (key && hasMessage('map.player.unit.' + key) ? t(('map.player.unit.' + key) as never) : unit) : undefined;
}
function enumLabel(type: string, value: number, name: string | null): string {
    if (type === 'eLocalZoneIndex') return t('mapInspector.moreSettings.zoneNumber', {number: value});
    if (name) {
        const key = `mapInspector.moreSettings.enum.${type}.${name}`;
        if (hasMessage(key)) return t(key as never);
    }
    return name ?? String(value);
}
export interface SettingChoice {
    value: number;
    label: string;
    /** A reference choice whose shown name is not the block's own: the block name, which the game data and logs use. */
    name?: string;
}
/** The name a reference choice shows: the one every picker shows for that kind of block (an enemy as 「白皮 · 休眠」, a pickup by its
 *  item name, a scan preset by its readable label), else the block's own name. */
function referenceLabels(type: string, blocks: readonly NativeDataBlock[]): (block: NativeDataBlock) => string {
    const own = (block: NativeDataBlock) => nativeString(block.name) ?? String(block.persistentID);
    if (type === 'Enemy') return block => (officialEnemyType(block.persistentID)?.family ? fixedEnemyTypeLabel(block.persistentID) : own(block));
    if (type === 'Item') return block => nativeItemName(block.persistentID, nativeString(block.publicName) || own(block));
    if (type === 'ChainedPuzzle') {
        const labels = scanPresetLabels(blocks);
        return block => labels.get(block.persistentID) ?? own(block);
    }
    return own;
}
/** The choices of an option (a setting or one list field). Reference choices are the blocks of the referenced type; the model gets at most
 *  `limit`, from `offset`. */
export function choicesOf(
    source: {control?: string; enumType?: string; refType?: string},
    project: MapProject,
    data: NativeGameData,
    limit = 60,
    offset = 0
): {choices: SettingChoice[]; total: number} {
    const meta = source.control ? mapControl(source.control) : undefined;
    let all: SettingChoice[] = [];
    if (meta?.options) all = meta.options.map(row => ({value: Number(row.value), label: zh() ? row.zh : row.en}));
    else if (source.enumType) {
        const members = nativeEnum(source.enumType)?.members ?? [];
        all = members.map(member => ({value: member.value, label: enumLabel(source.enumType!, member.value, member.name)}));
    } else if (source.refType) {
        const view = createNativeEditingView(project, data);
        const blocks = new Map<number, NativeDataBlock>();
        for (const block of [...(data[source.refType]?.Blocks ?? []), ...(view.blocks[source.refType] ?? [])]) blocks.set(block.persistentID, block);
        const enabled = [...blocks.values()].filter(block => block.internalEnabled !== false),
            label = referenceLabels(source.refType, enabled);
        all = [
            {value: 0, label: t('mapInspector.moreSettings.noneRef')},
            ...enabled.map(block => {
                const shown = label(block),
                    name = nativeString(block.name) ?? String(block.persistentID);
                return {value: block.persistentID, label: shown, ...(shown !== name ? {name} : {})};
            })
        ];
    }
    return {choices: all.slice(offset, offset + limit), total: all.length};
}
export function settingChoices(
    setting: MapSetting,
    project: MapProject,
    data: NativeGameData,
    limit = 60,
    offset = 0
): {choices: SettingChoice[]; total: number} {
    return setting.kind === 'option' ? choicesOf(setting, project, data, limit, offset) : {choices: [], total: 0};
}

// ---- Locating the thing a setting is on ----
const clone = <T>(value: T): T => deepCopyForgeJson(value);
export function at(root: unknown, path: readonly string[]): unknown {
    let value = root;
    for (const key of path) {
        if (value === null || typeof value !== 'object') return undefined;
        value = (value as Record<string, unknown>)[key];
    }
    return value;
}
export function setAt(root: NativeBlock, path: readonly string[], value: JsonValue): void {
    let parent: NativeBlock = root;
    for (const key of path.slice(0, -1)) {
        const child = parent[key];
        if (child === null || typeof child !== 'object' || Array.isArray(child)) parent[key] = {};
        parent = parent[key] as NativeBlock;
    }
    parent[path.at(-1)!] = value;
}
const need = <T>(value: T | undefined, name: string): T => {
    if (value === undefined) throw new CommandFailure('BAD_ARGS', name + ' is required for this setting', 'args.' + name);
    return value;
};
interface Located {
    value: JsonValue | undefined;
    target: string;
    /** The id of the copy this write made of a game block: later edits of the block use this id. */ forked?: number;
}
const objectiveContext = (target: SettingTarget) => ({layer: need(target.layer, 'layer'), ...(target.chain ? {chainId: target.chain} : {})});
/** The data block a block-scope setting edits; ExpeditionBalance defaults to the level's own. */
function blockIdOf(setting: MapSetting, project: MapProject, data: NativeGameData, target: SettingTarget): number {
    if (target.block !== undefined) return target.block;
    if (setting.block === 'ExpeditionBalance') {
        const view = createNativeEditingView(project, data);
        return (
            nativeNumber(nativeObject(view.level.Expedition)?.ExpeditionBalance) ??
            nativeNumber(nativeObject(project.native?.source?.Expedition as JsonValue | undefined)?.ExpeditionBalance) ??
            1
        );
    }
    throw new CommandFailure('BAD_ARGS', 'block is required for this setting: the id of the ' + setting.block + ' block (map_fields lists them)', 'args.block');
}
function safeObjective(view: ReturnType<typeof createNativeEditingView>, data: NativeGameData, target: SettingTarget): NativeDataBlock {
    try {
        const found = resolveObjectiveContext(view, data, objectiveContext(target)).objective;
        if (!found) throw new CommandFailure('NOT_FOUND', 'The objective has no data block yet; set its type with objective_setType first', 'layer');
        return found;
    } catch (error) {
        if (error instanceof CommandFailure) throw error;
        throw new CommandFailure('NOT_FOUND', 'That objective layer or chained step does not exist in this level', 'layer');
    }
}
const globalWave = (project: MapProject) => levelSystemObject(project, 'global-wave');

export function readSetting(setting: MapSetting, project: MapProject, data: NativeGameData, target: SettingTarget): Located {
    switch (setting.scope) {
        case 'fog': {
            const fog = project.environment.fog as unknown as Record<string, JsonValue>;
            return {target: 'start fog', value: fog[setting.key!]};
        }
        case 'light': {
            const light = project.environment.globalLight as unknown as Record<string, JsonValue> | undefined;
            return {target: 'global light', value: setting.key === 'enabled' ? light !== undefined : light?.[setting.key!]};
        }
        case 'system': {
            const object = globalWave(project);
            return {
                target: 'global wave',
                value: (object ? systemValue(object, setting.key!) : systemFieldSpec('global-wave', setting.key!)?.default) as JsonValue | undefined
            };
        }
        case 'warp': {
            const row = dimensionWarpSettings(project).find(entry => entry.dimensionId === need(target.dimension, 'dimension'));
            if (!row) throw notFound('Dimension ' + target.dimension, 'dimension');
            return {target: 'dimension ' + row.dimensionId, value: row.values[setting.key as (typeof dimensionWarpRules)[number]]};
        }
        case 'zone': {
            const zone = zoneOf(project, need(target.zone, 'zone'), 'zone');
            return {target: zoneTitle(project, zone.id), value: at(zone.nativeFields, setting.path) as JsonValue | undefined};
        }
        case 'supply': {
            const zone = zoneOf(project, need(target.zone, 'zone'), 'zone');
            return {target: zoneTitle(project, zone.id), value: zoneContainerShare(project, data, zone)};
        }
        case 'block': {
            const id = blockIdOf(setting, project, data, target),
                view = createNativeEditingView(project, data),
                block = blockFor(view, data, setting.block, id);
            if (!block) throw notFound(setting.block + ' block ' + id, 'block');
            return {
                target: setting.block + ' ' + id + (nativeString(block.name) ? ' "' + nativeString(block.name) + '"' : ''),
                value: at(block, setting.path) as JsonValue | undefined
            };
        }
        case 'level':
            return {target: 'level', value: at(createNativeEditingView(project, data).level, setting.path) as JsonValue | undefined};
        case 'objective': {
            const view = createNativeEditingView(project, data),
                resolved = safeObjective(view, data, target);
            return {
                target: 'objective layer ' + target.layer + (target.chain ? ' step ' + target.chain : ''),
                value: at(resolved, setting.path) as JsonValue | undefined
            };
        }
    }
}

// ---- Checking a value against the field ----
/** Checks one number or option against a field description; throws BAD_ARGS naming the limit it broke. */
export function checkFieldValue(
    field: {
        kind: 'number' | 'switch' | 'option' | 'text' | 'color';
        integer: boolean;
        min?: number;
        max?: number;
        enumType?: string;
        refType?: string;
        control?: string;
        localized?: boolean;
    },
    value: unknown,
    project: MapProject,
    data: NativeGameData,
    path = 'value'
): JsonValue {
    if (field.kind === 'switch') {
        if (typeof value !== 'boolean') throw new CommandFailure('BAD_ARGS', 'This is a switch: give on (true or false)', path);
        return value;
    }
    if (field.kind === 'color') {
        if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) throw new CommandFailure('BAD_ARGS', 'Give the colour as #rrggbb', path);
        return value.toLowerCase();
    }
    if (field.kind === 'text') {
        const limit = field.control ? mapControl(field.control).maxLength : undefined;
        if (field.localized)
            return isTextResource(value)
                ? (readTextResource(value) as unknown as JsonValue)
                : checkFieldValue({...field, localized: false}, value, project, data, path);
        if (typeof value !== 'string') throw new CommandFailure('BAD_ARGS', 'value must be text', path);
        if (limit && value.length > limit) throw new CommandFailure('BAD_ARGS', 'At most ' + limit + ' characters', path);
        return value;
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new CommandFailure('BAD_ARGS', 'value must be a number', path);
    if (field.kind === 'number') {
        if (field.integer && !Number.isInteger(value)) throw new CommandFailure('BAD_ARGS', 'This takes whole numbers', path);
        if ((field.min !== undefined && value < field.min) || (field.max !== undefined && value > field.max))
            throw new CommandFailure('BAD_ARGS', 'Out of range (' + (field.min ?? '…') + ' to ' + (field.max ?? '…') + ')', path);
        return value;
    }
    if (!Number.isInteger(value)) throw new CommandFailure('BAD_ARGS', 'Choose one of the listed options by its number', path);
    const open = field.enumType ? nativeEnum(field.enumType)?.open === true : false;
    if (!open) {
        const {choices, total} = choicesOf(field, project, data, Number.MAX_SAFE_INTEGER);
        if (total && !choices.some(row => row.value === value))
            throw new CommandFailure('BAD_ARGS', 'Not one of the options; map_fields with this setting id lists them', path);
    }
    return value;
}
export function checkSettingValue(setting: MapSetting, value: unknown, project: MapProject, data: NativeGameData): JsonValue {
    if (setting.kind === 'list' || setting.kind === 'vector' || setting.kind === 'row')
        throw new CommandFailure('BAD_ARGS', 'Use the tool for this kind of setting (map_fields names it)', 'setting');
    return checkFieldValue(setting as Parameters<typeof checkFieldValue>[0], value, project, data);
}

/** Runs `edit` on the native record a zone, block or objective setting lives in (the zone's own fields, or a copy of the data block that
 *  goes through `submitNativeEdit`), and returns what `edit` returns. */
export function editContainer<T>(
    setting: MapSetting,
    project: MapProject,
    data: NativeGameData,
    target: SettingTarget,
    edit: (root: NativeBlock) => T,
    out?: {forked?: number}
): T {
    if (setting.scope === 'zone') return edit(zoneOf(project, need(target.zone, 'zone'), 'zone').nativeFields);
    if (setting.scope === 'level') {
        // The level panel's "more settings" writes the same way: into the editing view's level record, then one native submit.
        const view = createNativeEditingView(project, data),
            draft = clone(view);
        try {
            const result = edit(draft.level);
            Object.assign(project, submitNativeEdit(project, view, draft, data));
            return result;
        } catch (error) {
            if (error instanceof CommandFailure) throw error;
            throw new CommandFailure('INVALID', errorMessage(error), 'value');
        }
    }
    if (setting.scope !== 'block' && setting.scope !== 'objective')
        throw new CommandFailure('BAD_ARGS', 'This setting does not live in a native record', 'setting');
    const view = createNativeEditingView(project, data),
        draft = clone(view);
    const id = setting.scope === 'block' ? blockIdOf(setting, project, data, target) : safeObjective(draft, data, target).persistentID;
    if (setting.scope === 'block' && !blockFor(draft, data, setting.block, id)) throw notFound(setting.block + ' block ' + id, 'block');
    let result!: T;
    try {
        editNativeBlock(draft, data, setting.block, id, block => {
            if (setting.block === 'ExpeditionBalance') {
                const expedition = nativeObject(draft.level.Expedition) ?? {};
                expedition.ExpeditionBalance = id;
                draft.level.Expedition = expedition;
            }
            result = edit(block);
        });
        Object.assign(project, submitNativeEdit(project, view, draft, data));
        if (out && setting.scope === 'block') {
            // Editing a game block makes the level's own copy of it with a new id; the next edit has to name that copy, or it would make another one.
            const known = new Set((view.blocks[setting.block] ?? []).map(block => block.persistentID));
            out.forked = (createNativeEditingView(project, data).blocks[setting.block] ?? []).find(block => !known.has(block.persistentID))?.persistentID;
        }
    } catch (error) {
        if (error instanceof CommandFailure) throw error;
        throw new CommandFailure('INVALID', errorMessage(error), 'value');
    }
    return result;
}

/** A command value in the native record's own form, as the panels write it: a localized text as a text resource in the authoring
 *  language (no words = no text), a colour as 0–1 channels keeping the alpha, a vector as its x/y/z keeping any w. */
function nativeValue(setting: MapSetting, value: JsonValue, current: unknown): JsonValue {
    const record = current !== null && typeof current === 'object' && !Array.isArray(current) ? (current as Record<string, JsonValue>) : {};
    if (setting.localized)
        return authorTextBlank(value as unknown as AuthorText)
            ? 0
            : (authorText(value as unknown as AuthorText, mapAuthoringLanguage()) as unknown as JsonValue);
    if (setting.kind === 'color') {
        const hex = value as string;
        return {
            ...record,
            a: typeof record.a === 'number' ? record.a : 1,
            ...Object.fromEntries(['r', 'g', 'b'].map((key, index) => [key, parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) / 255]))
        };
    }
    if (setting.kind === 'vector') {
        const [x, y, z] = value as number[];
        return {...record, x: x!, y: y!, z: z!};
    }
    return value;
}

/** Writes the value into the level and returns what it replaced. The edit goes through the same paths as the panels. */
export function writeSetting(setting: MapSetting, project: MapProject, data: NativeGameData, target: SettingTarget, value: JsonValue): Located {
    const before = readSetting(setting, project, data, target);
    switch (setting.scope) {
        case 'fog': {
            const {preset: _preset, ...custom} = project.environment.fog;
            const next: Record<string, unknown> = {...custom, [setting.key!]: value};
            if (setting.key === 'toxic' && value === true && project.environment.fog.infectionPerSecond <= 0)
                next.infectionPerSecond = defaultInfectionPerSecond;
            // A rate does nothing in fog that is not toxic.
            if (setting.key === 'infectionPerSecond' && (value as number) > 0) next.toxic = true;
            project.environment.fog = next as unknown as typeof project.environment.fog;
            break;
        }
        case 'light': {
            if (setting.key === 'enabled') {
                if (value) project.environment.globalLight ??= {...defaultGlobalLight};
                else delete project.environment.globalLight;
                break;
            }
            const light = project.environment.globalLight;
            if (!light) throw new CommandFailure('BAD_ARGS', 'Turn the global light on first (Environment.GlobalLight.enabled)', 'setting');
            (light as unknown as Record<string, JsonValue>)[setting.key!] = value;
            break;
        }
        case 'system': {
            let object = globalWave(project);
            if (!object) {
                object = createSystemObject('global-wave', 'Global wave');
                (project.systemObjects ??= []).push(object);
            }
            try {
                setSystemValue(object, setting.key!, value as SystemValue);
            } catch (error) {
                throw new CommandFailure('BAD_ARGS', errorMessage(error), 'value');
            }
            break;
        }
        case 'supply':
            try {
                setZoneContainerShare(project, data, zoneOf(project, need(target.zone, 'zone'), 'zone'), value as number);
            } catch (error) {
                if (error instanceof CommandFailure) throw error;
                throw new CommandFailure('BAD_ARGS', errorMessage(error), 'zone');
            }
            break;
        case 'warp':
            setDimensionWarpRule(project, need(target.dimension, 'dimension'), setting.key as (typeof dimensionWarpRules)[number], value as boolean);
            break;
        case 'level':
            editContainer(setting, project, data, target, root => {
                const current = at(root, setting.path);
                setAt(root, setting.path, nativeValue(setting, value, current));
            });
            break;
        default: {
            const out: {forked?: number} = {};
            editContainer(
                setting,
                project,
                data,
                target,
                root => {
                    setAt(root, setting.path, nativeValue(setting, value, at(root, setting.path)));
                },
                out
            );
            return {...before, ...out};
        }
    }
    return before;
}
