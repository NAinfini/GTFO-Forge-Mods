import {mapControl, mapControlChoices} from '../map-fields.ts';
import {createNativeEditingView} from '../map-native-authoring.ts';
import {nativeString} from '../map-native-values.ts';
import {zoneTitle} from '../map-zone-alias.ts';
import {listObjectiveContexts} from '../map-native-objective-context.ts';
import {dimensionWarpSettings} from '../map-system-objects.ts';
import type {MapProject} from '../map-types.ts';
import type {NativeGameData} from '../map-native-types.ts';
import {toolOfKind} from './map-setting-commands.ts';
import {
    allSettings,
    choicesOf,
    readSetting,
    type ItemField,
    settingChoices,
    settingGroup,
    settingHelp,
    settingName,
    settingUnit,
    type MapSetting,
    type SettingTarget
} from './map-settings.ts';

/** The tool each kind is set with, and what the setting needs to know where it is. */
const toolOf = toolOfKind;
/** A list's entries as the player sees them: fields with their names, options by label. */
function listView(setting: MapSetting, current: unknown, project: MapProject, data: NativeGameData): unknown {
    const item = setting.item;
    if (!item) return current;
    const rows = Array.isArray(current) ? (current as unknown[]) : [];
    const label = (field: ItemField, value: unknown) => {
        if (field.kind !== 'option' || typeof value !== 'number') return value;
        return choicesOf(field, project, data, 500).choices.find(row => row.value === value)?.label ?? value;
    };
    return {
        count: rows.length,
        entries: rows.slice(0, 40).map((row, index) => ({
            index,
            ...(item.scalar
                ? {value: label(item.scalar, row)}
                : Object.fromEntries(item.fields!.map(field => [field.name, label(field, (row as Record<string, unknown>)?.[field.name])])))
        }))
    };
}
/** The fields an entry of a list has, so an entry can be added or changed without guessing. */
const itemView = (setting: MapSetting, project: MapProject, data: NativeGameData) => {
    const item = setting.item;
    if (!item) return undefined;
    const describe = (field: ItemField) => {
        const choices = field.kind === 'option' ? choicesOf(field, project, data, 40) : undefined;
        return {
            field: field.name,
            name: field.label,
            kind: field.kind,
            ...(field.kind === 'number' && field.integer ? {whole: true} : {}),
            ...(choices?.total ? {options: choices.choices, ...(choices.total > choices.choices.length ? {optionCount: choices.total} : {})} : {})
        };
    };
    return item.scalar ? {plainValue: describe(item.scalar)} : {entryFields: item.fields!.map(describe)};
};
const needs = (setting: MapSetting): string | null =>
    setting.scope === 'zone' || setting.scope === 'supply'
        ? 'zone'
        : setting.scope === 'block'
          ? setting.block === 'ExpeditionBalance'
              ? null
              : 'block'
          : setting.scope === 'objective'
            ? 'layer (and chain for a chained step)'
            : setting.scope === 'warp'
              ? 'dimension'
              : null;
/** The range the vanilla game stays in; going outside it is allowed but unusual. */
const usual = (setting: MapSetting) => {
    if (!setting.control || setting.kind !== 'number') return undefined;
    const {warnMin, warnMax} = mapControl(setting.control);
    return warnMin === undefined && warnMax === undefined ? undefined : [warnMin ?? null, warnMax ?? null];
};
/** The catalogue gives a field without a real bound the float limits; those are not limits worth showing. */
const limited = (bound: number | undefined): bound is number => bound !== undefined && Math.abs(bound) < 1e30;
const matches = (setting: MapSetting, words: string[]) => {
    const haystack = (setting.id + ' ' + settingName(setting) + ' ' + settingGroup(setting)).toLowerCase();
    return words.every(word => haystack.includes(word));
};

/** `map_fields`: find settings by what the player sees (part of the name or group, or the id). With a target the current values come with them.
 *  An exact id also lists the options (for a reference setting, the blocks) and where the setting can be applied. */
export function readSettings(project: MapProject, data: NativeGameData, input: {query: string; limit?: number; offset?: number} & SettingTarget): unknown {
    const query = input.query.trim().toLowerCase(),
        limit = input.limit ?? 15;
    if (query === 'events') return eventCatalog();
    const exact = allSettings().find(row => row.id.toLowerCase() === query);
    const found = exact ? [exact] : allSettings().filter(row => matches(row, query.split(/\s+/).filter(Boolean)));
    if (!query) {
        const groups = new Map<string, number>();
        for (const row of allSettings()) groups.set(settingGroup(row), (groups.get(settingGroup(row)) ?? 0) + 1);
        return {
            groups: [...groups].map(([name, count]) => ({name, settings: count})),
            hint: 'Search with part of a name, a group name or an id. Search "events" for the event effect types.'
        };
    }
    const rows = found.slice(0, limit).map(setting => {
        const target: SettingTarget = input;
        let current: unknown, applies: string | undefined;
        try {
            current = readSetting(setting, project, data, target).value ?? null;
        } catch {
            applies = needs(setting) ?? undefined;
        }
        const offset = exact ? (input.offset ?? 0) : 0,
            choices = setting.kind === 'option' ? settingChoices(setting, project, data, exact ? 200 : 12, offset) : undefined;
        return {
            id: setting.id,
            name: settingName(setting),
            ...(settingGroup(setting) ? {group: settingGroup(setting)} : {}),
            kind: setting.kind,
            tool: toolOf[setting.kind],
            ...(settingHelp(setting) ? {help: settingHelp(setting)} : {}),
            ...(settingUnit(setting) ? {unit: settingUnit(setting)} : {}),
            ...(usual(setting) ? {usual: usual(setting)} : {}),
            ...(limited(setting.min) ? {min: setting.min} : {}),
            ...(limited(setting.max) ? {max: setting.max} : {}),
            ...(setting.kind === 'number' && setting.integer ? {whole: true} : {}),
            ...(choices?.total
                ? {
                      options:
                          choices.total > choices.choices.length && !exact
                              ? {count: choices.total, note: 'Search this setting id to list them'}
                              : choices.choices,
                      ...(exact && choices.total > offset + choices.choices.length
                          ? {optionCount: choices.total, nextOffset: offset + choices.choices.length}
                          : {})
                  }
                : {}),
            ...(needs(setting) ? {needs: needs(setting)} : {}),
            ...(exact ? itemView(setting, project, data) : {}),
            ...(applies === undefined ? {current: setting.kind === 'list' ? listView(setting, current, project, data) : current} : {})
        };
    });
    return {total: found.length, settings: rows, ...(exact ? {targets: targetsOf(exact, project, data)} : {})};
}
function targetsOf(setting: MapSetting, project: MapProject, data: NativeGameData): unknown {
    switch (setting.scope) {
        case 'zone':
        case 'supply':
            return {zones: project.zones.map(zone => ({id: zone.id, name: zoneTitle(project, zone.id)}))};
        case 'block': {
            const view = createNativeEditingView(project, data),
                rows = new Map<number, string>();
            for (const block of [...(data[setting.block]?.Blocks ?? []), ...(view.blocks[setting.block] ?? [])])
                rows.set(block.persistentID, nativeString(block.name) ?? '');
            return {
                blocks: [...rows].slice(0, 60).map(([id, name]) => ({id, name})),
                total: rows.size,
                ...(setting.block === 'ExpeditionBalance' ? {note: "Omit block to edit the level's own balance"} : {})
            };
        }
        case 'objective': {
            const view = createNativeEditingView(project, data);
            return {
                objectives: listObjectiveContexts(view, data).map(entry => ({
                    layer: entry.context.layer,
                    ...(entry.context.chainId ? {chain: entry.context.chainId} : {})
                }))
            };
        }
        case 'warp':
            return {dimensions: dimensionWarpSettings(project).map(row => ({id: row.dimensionId}))};
        default:
            return {};
    }
}
function eventCatalog() {
    return {
        eventTypes: mapControlChoices('native.eventType').map(row => ({type: Number(row.value), name: row.label})),
        tools: 'event_add (type, when, zone or layer), event_set (field, number or on), event_remove',
        when: {
            zone: ['approachDoor', 'unlockDoor', 'doorScanStart', 'doorScanDone', 'terminalAlarmOff', 'trigger', 'bossDeath'],
            objective: ['elevatorLand', 'activate', 'win', 'exitTrigger', 'timedRoundStart', 'timedRoundDone', 'timedRoundFail', 'reactorWave (with wave)']
        }
    };
}
