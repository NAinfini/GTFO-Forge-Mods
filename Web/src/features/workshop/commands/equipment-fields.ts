// 装备工坊里作者能改的每一项数值，按检查器显示的样子列出：编号、名字、现在是多少、原版是多少、怎么写、怎么还原。
// 装备命令（数值、开关、选项、文字、声音、颜色、还原）与聊天助手的读工具都读这一份；写法与检查器各行用同一组领域函数
// （changeStat、withNativeField、withToolValue、withRecoilValue、withFireNoiseDefault……），显示单位也一样：
// 弹匣容量与换弹时间按游戏里的数，动画帧数按秒，扫描张角按度。
import {t} from '../../../shared/i18n/i18n.ts';
import {CommandFailure} from '../../../forge/lib/page-commands.ts';
import {changeEquipmentType, cleanEquipmentDescription} from '../../../forge/equipment/equipment-authoring.ts';
import {consumableAmount, itemProjectBase, type ConsumableProject} from '../../../forge/equipment/consumable-data.ts';
import {fireNoiseBlock, fireNoisePaths, hasFireNoise, originalFireNoise, withFireNoiseDefault} from '../../../forge/equipment/weapon-fire-noise.ts';
import {hasThermalSight, thermalSightDefaults} from '../../../forge/equipment/weapon-thermal-sight.ts';
import {withFlashlightMount} from '../../../forge/equipment/flashlight-mount.ts';
import {nativeNumberProblem, weaponField, weaponFieldText, weaponOptionText} from '../../../forge/equipment/weapon-fields.ts';
import {
    weaponNativeFrameRate,
    weaponNativeLabel,
    weaponNativePathValue,
    weaponNativeShownValue,
    weaponNativeValuesEqual,
    isWeaponNativeColor,
    type WeaponNativeField
} from '../../../forge/equipment/weapon-native-tables.ts';
import {
    weaponRecoilFields,
    weaponRecoilLabel,
    weaponRecoilValue,
    weaponRecoilValueProblem,
    withRecoilValue
} from '../../../forge/equipment/weapon-recoil-fields.ts';
import {
    toolBlocksFor,
    toolFieldShown,
    toolFieldStored,
    weaponToolLabel,
    weaponToolOriginal,
    weaponToolValueProblem,
    withToolValue
} from '../../../forge/equipment/weapon-tool-fields.ts';
import {
    borrowDonor,
    borrowDonors,
    borrowKinds,
    changeStat,
    defaultEquipmentType,
    effectiveStats,
    equipmentBehavior,
    equipmentType,
    equipmentTypeAllowed,
    equipmentTypes,
    isConsumableProject,
    meleeAnimationSetOf,
    meleeStyles,
    statDefinitions,
    statLabel,
    statOptions,
    statValueProblem,
    statVisible,
    validateState,
    vanillaStatRanges,
    type EquipmentProject
} from '../../../forge/equipment/workshop-data.ts';
import {wwiseEventId} from '../../../forge/wwise-event-id.ts';
import {equipmentText, equipmentTypeLabel} from '../equipment-copy.ts';
import {baseClipSize, baseReloadTime, weaponCalculationContext} from '../weapon-context.ts';
import {gameClipSize} from '../weapon-calculator.ts';
import {
    AIM_FIELDS,
    EDITABLE_NATIVE_FIELDS,
    FEEL_FIELDS,
    FLASHLIGHT_FIELDS,
    HANDLING_ADVANCED_FIELDS,
    HANDLING_FIELDS,
    HIDDEN_STATS,
    MELEE_ADVANCED_FIELDS,
    MELEE_FIELDS,
    SOUND_FIELDS,
    TOOL_ITEM_FIELDS,
    templateOf
} from '../weapon-editing.ts';
import {borrowRowsPresent, flashlightCookie, flashlightCookieOptions, handShapeOptions, withCookie, withoutBorrow} from '../workshop-borrow.tsx';
import {gunOwnHands, isGunHandShape, withHandShape} from '../../../forge/equipment/gun-hand-shapes.ts';
import {
    HIDDEN_NATIVE_FIELDS,
    SOUND_TEXT_FIELDS,
    colorText,
    nativeTablesFor,
    rgbaOf,
    toolColorStored,
    toolFieldWritable,
    withNativeField
} from '../workshop-more-settings.tsx';
import {originalRecoil} from '../workshop-recoil.tsx';
import {withProfiles} from '../workshop-profiles.tsx';
import {weaponProfileFieldInteger, weaponProfileFieldLabel, weaponProfileGroups, weaponProfileVanillaValues} from '../../../forge/equipment/weapon-profiles.ts';
import {weaponPropertyProfileNameLength, weaponPropertyProfileValueValid, type WeaponPropertyProfile} from '../../../forge/weapon/weapon-property-profiles.ts';
import type {WorkshopCatalog, WorkshopState, WorkshopTemplate} from '../workshop-types.ts';
import {isFiniteNumber, jsonEqual} from '../../../forge/json.ts';

export type EquipmentFieldKind = 'number' | 'switch' | 'choice' | 'text' | 'sounds' | 'color';
/** What a number setting takes, in the unit it is shown in. `min` and `max` are refused beyond; `vanilla` is what the game's own items use, a reference only. */
export interface EquipmentFieldRange {
    whole?: true;
    min?: number;
    max?: number;
    vanilla?: {min?: number; max?: number};
}
/** One setting as the inspector shows it. `set` and `reset` return the whole item with that one setting changed. */
export interface EquipmentField {
    id: string;
    label: string;
    section: string;
    kind: EquipmentFieldKind;
    options?: readonly {value: string; label: string}[];
    unit?: string;
    range?: EquipmentFieldRange;
    value: unknown;
    original: unknown;
    changed: boolean;
    /** Why the setting cannot be changed on this item; absent when it can. */
    locked?: string;
    set(value: unknown): EquipmentProject;
    reset(): EquipmentProject;
}
type Draft = Omit<EquipmentField, 'changed' | 'reset'> & {reset?: () => EquipmentProject};

const invalid = (message: string) => new CommandFailure('INVALID', message, 'value');
const same = (left: unknown, right: unknown) =>
    left === right || (Number.isNaN(left) && Number.isNaN(right)) || weaponNativeValuesEqual(left, right) || jsonEqual(left, right);
const tidy = (value: number) => Math.round(value * 1e6) / 1e6;
const HEX = /^#([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/;
/** `#RRGGBB` or `#RRGGBBAA` as 0–1 channels; the alpha is absent when only six digits are given. */
export function hexColor(value: unknown): {rgb: [number, number, number]; hex: string; alpha?: number} {
    const match = typeof value === 'string' ? HEX.exec(value.trim()) : null;
    if (!match) throw invalid('A colour is #RRGGBB or #RRGGBBAA');
    const channel = (at: number) => parseInt(match[1]!.slice(at, at + 2), 16) / 255;
    return {rgb: [channel(0), channel(2), channel(4)], hex: '#' + match[1]!.toUpperCase(), ...(match[2] ? {alpha: parseInt(match[2], 16) / 255} : {})};
}
const number = (value: unknown) => {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw invalid('A number is needed');
    return value;
};
const finish = (draft: Draft): EquipmentField => ({
    ...draft,
    changed: !same(draft.value, draft.original),
    reset: draft.reset ?? (() => draft.set(draft.original))
});
/** The usual range of a field definition in the unit shown (`scale` = shown per stored unit). */
const usual = (min: number | null | undefined, max: number | null | undefined, scale = 1): Pick<EquipmentFieldRange, 'vanilla'> =>
    min == null && max == null ? {} : {vanilla: {...(min == null ? {} : {min: tidy(min * scale)}), ...(max == null ? {} : {max: tidy(max * scale)})}};
const whole = (is: boolean | undefined): Pick<EquipmentFieldRange, 'whole'> => (is ? {whole: true} : {});
const lockedText = 'This setting cannot be changed in the game yet';

function nativeSection(key: string): string {
    const has = (list: readonly string[]) => list.includes(key);
    return has(SOUND_FIELDS)
        ? 'sound'
        : has(HANDLING_FIELDS) || has(HANDLING_ADVANCED_FIELDS)
          ? 'handling'
          : has(FEEL_FIELDS)
            ? 'feel'
            : has(AIM_FIELDS)
              ? 'aim'
              : has(MELEE_FIELDS) || has(MELEE_ADVANCED_FIELDS)
                ? 'melee'
                : has(FLASHLIGHT_FIELDS)
                  ? 'flashlight'
                  : has(TOOL_ITEM_FIELDS)
                    ? 'tools'
                    : 'other';
}

/** Tool numbers and colours of a tool behaviour (mines, sentries, trackers, the hacking tool): weapons and consumables share them. */
function toolRows(
    behavior: string,
    itemId: number,
    values: WorkshopState['toolFields'],
    write: (values: WorkshopState['toolFields']) => EquipmentProject
): EquipmentField[] {
    return toolBlocksFor(behavior).flatMap(block =>
        block.fields.flatMap(field => {
            const stored = values?.[block.block]?.[field.path],
                reading = weaponToolOriginal(itemId, block.block, field);
            if (stored === undefined && reading?.status === 'not-applicable') return [];
            const label = weaponToolLabel(block.block, field.path),
                id = `tool:${block.block}:${field.path}`;
            const base = typeof reading?.value === 'number' || typeof reading?.value === 'string' ? reading.value : undefined;
            const locked = toolFieldWritable(block.block, field.path) ? undefined : lockedText;
            const clear = () => write(withToolValue(values, block.block, field.path, undefined));
            if (field.type === 'color')
                return [
                    finish({
                        id,
                        label,
                        section: 'tools',
                        kind: 'color',
                        locked,
                        value: colorText(stored ?? reading?.value) ?? null,
                        original: colorText(reading?.value) ?? null,
                        reset: clear,
                        set: value => {
                            const color = hexColor(value),
                                alpha = color.alpha ?? rgbaOf(stored ?? reading?.value)?.[3] ?? 1;
                            return write(withToolValue(values, block.block, field.path, toolColorStored(reading?.value, color.hex, alpha)));
                        }
                    })
                ];
            const shown = (input: number | string | undefined) => (input === undefined ? null : Number(toolFieldShown(field, input)));
            return [
                finish({
                    id,
                    label,
                    section: 'tools',
                    kind: 'number',
                    range: field.coneAngle ? {min: 0, max: 360} : {...whole(field.type === 'integer'), ...usual(field.warnMin, field.warnMax)},
                    locked,
                    unit: field.unit,
                    value: shown(stored ?? base),
                    original: shown(base),
                    reset: clear,
                    set: value => {
                        const next = number(value);
                        if (field.coneAngle && !(next >= 0 && next <= 360)) throw invalid(t('workshop.tool.coneAngleRange', {label}));
                        const stored = Number(toolFieldStored(field, next)),
                            problem = weaponToolValueProblem(field, stored, label);
                        if (problem) throw invalid(problem);
                        return write(withToolValue(values, block.block, field.path, stored === base ? undefined : stored));
                    }
                })
            ];
        })
    );
}

/** The shooting presets of the weapon: a name and eight numbers each, as the preset table shows them. A reset number goes back to the vanilla value. */
function profileRows(catalog: WorkshopCatalog, template: WorkshopTemplate, state: WorkshopState): EquipmentField[] {
    const vanilla = weaponProfileVanillaValues(catalog, template),
        profiles = state.propertyProfiles ?? [];
    return profiles.flatMap(profile => {
        const write = (change: (row: WeaponPropertyProfile) => WeaponPropertyProfile) =>
            withProfiles(
                state,
                profiles.map(row => (row.id === profile.id ? change(row) : row))
            );
        const name = finish({
            id: `profile:${profile.id}:name`,
            label: `${profile.name} · ${t('workshop.profiles.name')}`,
            section: 'profiles',
            kind: 'text',
            value: profile.name,
            original: profile.name,
            set: value => {
                const next = typeof value === 'string' ? value.trim() : '';
                if (!next || next.length > weaponPropertyProfileNameLength)
                    throw invalid(`A preset name is 1 to ${weaponPropertyProfileNameLength} characters`);
                if (profiles.some(row => row.id !== profile.id && row.name === next)) throw invalid('Another preset already has this name');
                return write(row => ({...row, name: next}));
            }
        });
        const values = weaponProfileGroups
            .flatMap(group => group.fields)
            .map(field =>
                finish({
                    id: `profile:${profile.id}:${field}`,
                    label: `${profile.name} · ${weaponProfileFieldLabel(field)}`,
                    section: 'profiles',
                    kind: 'number',
                    range: whole(weaponProfileFieldInteger(field)),
                    value: profile.values[field],
                    original: vanilla[field] ?? profile.values[field],
                    set: value => {
                        const next = number(value);
                        if (!weaponPropertyProfileValueValid(field, next))
                            throw invalid(
                                t('workshop.validation.number', {
                                    label: weaponProfileFieldLabel(field),
                                    kind: t(weaponProfileFieldInteger(field) ? 'workshop.validation.integer' : 'workshop.validation.numeric')
                                })
                            );
                        return write(row => ({...row, values: {...row.values, [field]: next}}));
                    }
                })
            );
        return [name, ...values];
    });
}

function weaponFields(catalog: WorkshopCatalog, state: WorkshopState, original: WorkshopState): EquipmentField[] {
    const template = templateOf(catalog, state);
    if (!template) return [];
    const rows: EquipmentField[] = [];
    const stats = effectiveStats(template, state.stats),
        ranges = vanillaStatRanges(catalog, template.kind);
    const now = template.kind === 'weapon' ? weaponCalculationContext(catalog, state, template) : undefined,
        before = template.kind === 'weapon' ? weaponCalculationContext(catalog, original, template) : undefined;
    for (const field of statDefinitions()) {
        if (HIDDEN_STATS.has(field.key) || !statVisible(field, template, stats)) continue;
        const key = field.key,
            clip = key === 'DefaultClipSize';
        const scale =
            now && before && !now.error && !before.error && (clip || key === 'DefaultReloadTime')
                ? {now: clip ? now.clipMultiplier : now.reloadMultiplier, before: clip ? before.clipMultiplier : before.reloadMultiplier}
                : undefined;
        const inGame = (raw: unknown, multiplier: number) => (isFiniteNumber(raw) ? (clip ? gameClipSize(raw, multiplier) : tidy(raw * multiplier)) : raw);
        const kind: EquipmentFieldKind = field.type === 'boolean' ? 'switch' : field.type === 'enum' ? 'choice' : 'number';
        // The same list the inspector offers: a sentry has no semi-burst archetype in the game.
        const options = statOptions(field, template.kind, stats[key])?.map(option => ({value: option.value, label: weaponOptionText(option)}));
        const range = ranges.get(key);
        rows.push(
            finish({
                id: 'stat:' + key,
                label: statLabel(field),
                section: 'stats',
                kind,
                unit: field.unit,
                ...(kind === 'number' ? {range: {...whole(field.step === 1), ...usual(range?.min, range?.max, scale?.now)}} : {}),
                options,
                value: scale ? inGame(stats[key], scale.now) : stats[key],
                original: scale ? inGame(original.stats[key], scale.before) : original.stats[key],
                set: value => {
                    let next = value as string | number | boolean;
                    if (kind === 'switch' && typeof value !== 'boolean') throw invalid('On or off is needed');
                    if (kind === 'choice' && !options?.some(option => option.value === value)) throw invalid('Choose one of the listed options');
                    if (kind === 'number') {
                        const shown = number(value);
                        next = !scale ? shown : clip ? baseClipSize(shown, scale.now) : baseReloadTime(shown, scale.now);
                    }
                    const problem = statValueProblem(field, next);
                    if (problem) throw invalid(problem);
                    return {...state, stats: changeStat(state.stats, key, next, original.stats)};
                }
            })
        );
    }
    if (template.kind === 'melee') {
        const styles = meleeStyles(catalog),
            own = meleeAnimationSetOf(template, {});
        const value = (project: WorkshopState) => {
            const id = meleeAnimationSetOf(template, project);
            return id === undefined ? null : String(id);
        };
        rows.push(
            finish({
                id: 'stat:meleeStyle',
                label: t('workshop.melee.style'),
                section: 'stats',
                kind: 'choice',
                value: value(state),
                original: value(original),
                options: styles.map(style => ({
                    value: String(style.animationSet),
                    label: t('workshop.melee.styles.' + style.name, {defaultValue: style.name})
                })),
                set: next => {
                    const id = Number(next);
                    if (!styles.some(style => style.animationSet === id)) throw invalid('Choose one of the listed styles');
                    return {...state, meleeAnimationSet: id === own ? undefined : id};
                }
            })
        );
    }
    for (const {table, original: row} of nativeTablesFor(catalog, template, state))
        for (const field of table.fields) {
            const key = `${table.block}:${field.path}`;
            if (!EDITABLE_NATIVE_FIELDS.has(key) || HIDDEN_NATIVE_FIELDS.has(key)) continue;
            rows.push(nativeField(state, table.block, field, weaponNativePathValue(row, (table.pathPrefix ? table.pathPrefix + '.' : '') + field.path)));
        }
    const behavior = (() => {
        try {
            return equipmentBehavior(template).key;
        } catch {
            return '';
        }
    })();
    if (behavior)
        rows.push(
            ...toolRows(behavior, template.baseItem.persistentID, state.toolFields, toolFields => {
                const {toolFields: _old, ...rest} = state;
                return toolFields ? {...rest, toolFields} : rest;
            })
        );
    const recoil = originalRecoil(catalog, template);
    if (recoil)
        for (const field of weaponRecoilFields()) {
            const base = weaponRecoilValue(recoil, field.path);
            if (base === undefined) continue;
            rows.push(
                finish({
                    id: 'recoil:' + field.path,
                    label: weaponRecoilLabel(field.path),
                    section: 'recoil',
                    kind: 'number',
                    range: usual(field.warnMin, field.warnMax),
                    value: state.recoil?.[field.path] ?? base,
                    original: base,
                    reset: () => ({...state, recoil: withRecoilValue(state.recoil, field.path, undefined)}),
                    set: value => {
                        const next = number(value),
                            problem = weaponRecoilValueProblem(field, next);
                        if (problem) throw invalid(problem);
                        return {...state, recoil: withRecoilValue(state.recoil, field.path, next === base ? undefined : next)};
                    }
                })
            );
        }
    if (hasFireNoise(template.kind, state.equipmentType)) {
        let base: Record<string, number> | undefined;
        try {
            base = originalFireNoise(template.id);
        } catch {
            /* no official baseline: the inspector shows no row either */
        }
        if (base)
            for (const path of fireNoisePaths) {
                const usualNoise = weaponField('weapon.' + fireNoiseBlock + '.' + path);
                rows.push(
                    finish({
                        id: 'fireNoise:' + path,
                        label: t(`workshop.fireNoise.${path}`),
                        section: 'stats',
                        kind: 'number',
                        unit: 'm',
                        range: usual(usualNoise.warnMin, usualNoise.warnMax),
                        value: state.fireNoise?.[path] ?? base[path],
                        original: base[path],
                        reset: () => ({...state, fireNoise: withFireNoiseDefault(state.templateId, state.fireNoise, path, undefined)}),
                        set: value => ({...state, fireNoise: withFireNoiseDefault(state.templateId, state.fireNoise, path, number(value))})
                    })
                );
            }
    }
    if (hasThermalSight(template.kind, state.equipmentType)) {
        const without = () => {
            const {thermalSight: _, ...rest} = state;
            return rest;
        };
        rows.push(
            finish({
                id: 'thermalSight:Enabled',
                label: weaponFieldText(weaponField('weapon.forge.thermalSight.Enabled')),
                section: 'appearance',
                kind: 'switch',
                value: state.thermalSight?.Enabled === true,
                original: false,
                reset: without,
                set: value => (value === true ? {...state, thermalSight: {...state.thermalSight, Enabled: true}} : without())
            })
        );
        for (const path of ['HighColor', 'LowColor'] as const)
            rows.push(
                finish({
                    id: 'thermalSight:' + path,
                    label: weaponFieldText(weaponField('weapon.forge.thermalSight.' + path)),
                    section: 'appearance',
                    kind: 'color',
                    value: state.thermalSight?.[path] ?? thermalSightDefaults[path],
                    original: thermalSightDefaults[path],
                    set: value => ({...state, thermalSight: {Enabled: true, ...state.thermalSight, [path]: hexColor(value).hex}})
                })
            );
    }
    for (const {key} of borrowKinds) {
        if (!borrowRowsPresent(catalog, template, state, [key])) continue;
        const donors = borrowDonors(catalog, key),
            options = [
                {value: String(template.id), label: template.name},
                ...donors.filter(donor => donor.id !== template.id).map(donor => ({value: String(donor.id), label: donor.name}))
            ];
        rows.push(
            finish({
                id: 'borrow:' + key,
                label: t(`workshop.borrow.${key}`),
                section: 'appearance',
                kind: 'choice',
                options,
                value: String(borrowDonor(catalog, state, key)?.id ?? template.id),
                original: String(template.id),
                set: value => {
                    const id = Number(value);
                    if (!options.some(option => option.value === String(id))) throw invalid('Choose one of the listed weapons');
                    return id === template.id ? withoutBorrow(state, key) : {...state, borrow: {...state.borrow, [key]: id}};
                }
            })
        );
    }
    const cookie = flashlightCookie(catalog, template, state);
    if (cookie) {
        const options = flashlightCookieOptions(catalog, template, state);
        rows.push(
            finish({
                id: 'borrow:flashlight',
                label: t('workshop.borrow.flashlight'),
                section: 'flashlight',
                kind: 'choice',
                options,
                value: cookie.current,
                original: cookie.original,
                set: value => {
                    if (!options.some(option => option.value === value)) throw invalid('Choose one of the listed options');
                    return withCookie(state, value === cookie.original ? undefined : String(value));
                }
            })
        );
    }
    if (template.kind === 'weapon') {
        const own = gunOwnHands(state.parts);
        for (const side of ['left', 'right'] as const)
            rows.push(
                finish({
                    id: 'handShape:' + side,
                    label: t('workshop.handShape.' + side),
                    section: 'appearance',
                    kind: 'choice',
                    options: handShapeOptions(catalog, side),
                    value: state.handShapes?.[side] ?? own[side],
                    original: own[side],
                    set: value => {
                        if (!isGunHandShape(side, String(value))) throw invalid(t('workshop.validation.handShape'));
                        return withHandShape(state, side, String(value));
                    }
                })
            );
    }
    if (nativeTablesFor(catalog, template, state).some(entry => entry.table.block === 'FlashlightSettings')) {
        const mount = state.flashlightMount ?? {};
        rows.push(
            finish({
                id: 'flashlight:hideShell',
                label: t('workshop.flashlight.hideShell'),
                section: 'flashlight',
                kind: 'switch',
                value: mount.hideShell === true,
                original: false,
                set: value => {
                    if (typeof value !== 'boolean') throw invalid('On or off is needed');
                    return withFlashlightMount(state, {...mount, hideShell: value}) as WorkshopState;
                }
            })
        );
    }
    const allowed = equipmentTypes.filter(type => equipmentTypeAllowed(template, type.key));
    rows.push(
        finish({
            id: 'equipmentType',
            label: t('workshop.equipment.label'),
            section: 'whole',
            kind: 'choice',
            value: equipmentType(state).key,
            original: defaultEquipmentType(template).key,
            options: allowed.map(type => ({value: type.key, label: equipmentTypeLabel(type.key)})),
            set: value => {
                const type = allowed.find(row => row.key === value);
                if (!type) throw invalid(t('workshop.validation.equipmentType'));
                if (type.key === state.equipmentType) return state;
                const next = changeEquipmentType(state, type.key),
                    checked = validateState(catalog, next);
                if (!checked.valid) throw invalid(checked.errors.join('; '));
                return next;
            }
        })
    );
    rows.push(
        finish({
            id: 'description',
            label: t('workshop.description.label'),
            section: 'whole',
            kind: 'text',
            value: state.description ?? '',
            original: '',
            set: value => {
                if (typeof value !== 'string') throw invalid('Text is needed');
                const {description: _old, ...rest} = state,
                    description = cleanEquipmentDescription(value);
                return description === undefined ? rest : {...rest, description};
            }
        })
    );
    rows.push(...profileRows(catalog, template, state));
    return rows;
}

/** One field of a vanilla data table, shown as the inspector row shows it: frame counts in seconds, colours as #RRGGBB, sound fields as event names. */
function nativeField(state: WorkshopState, block: string, field: WeaponNativeField, raw: unknown): EquipmentField {
    const label = weaponNativeLabel(block, field.path),
        id = `native:${block}:${field.path}`,
        rate = field.frames ? weaponNativeFrameRate : 1;
    const seconds = (input: unknown) => (field.frames && typeof input === 'number' ? tidy(input / rate) : input);
    const shownOriginal = seconds(weaponNativeShownValue(field, raw)),
        stored = state.nativeTables?.[block]?.[field.path];
    const current = stored !== undefined ? seconds(stored) : shownOriginal;
    const write = (next: unknown, base: unknown) =>
        withNativeField(state, block, field.path, weaponNativeValuesEqual(next, base) ? undefined : (next as never));
    const locked = field.definition?.editor.writable === false ? lockedText : undefined;
    const reset = () => withNativeField(state, block, field.path, undefined);
    const base = {id, label, section: nativeSection(`${block}:${field.path}`), locked, reset};
    const sounds = field.type === 'textList' || field.type === 'soundId' || SOUND_TEXT_FIELDS.has(id);
    if (sounds) {
        const list = (input: unknown) =>
            field.type === 'soundId'
                ? typeof input === 'number' && input > 0
                    ? [input]
                    : []
                : Array.isArray(input)
                  ? input
                  : typeof input === 'string' && input
                    ? [input]
                    : [];
        return finish({
            ...base,
            kind: 'sounds',
            value: list(stored ?? raw),
            original: list(raw),
            set: value => {
                if (!Array.isArray(value) || !value.every(name => typeof name === 'string' && name.trim()))
                    throw invalid('A list of sound event names is needed');
                const names = value as string[],
                    single = field.type !== 'textList';
                if (single && names.length > 1) throw invalid('This setting takes one sound');
                return write(field.type === 'soundId' ? (names.length ? wwiseEventId(names[0]!) : 0) : single ? (names[0] ?? '') : names, raw);
            }
        });
    }
    switch (field.type) {
        case 'boolean':
            return finish({
                ...base,
                kind: 'switch',
                value: current,
                original: shownOriginal,
                set: value => {
                    if (typeof value !== 'boolean') throw invalid('On or off is needed');
                    return write(value, shownOriginal);
                }
            });
        case 'enum': {
            const options = (field.values ?? []).map(member => {
                const option = field.definition?.editor.options?.find(entry => entry.value === member);
                return {value: member, label: option ? weaponOptionText(option) : member};
            });
            return finish({
                ...base,
                kind: 'choice',
                options,
                value: current,
                original: shownOriginal,
                set: value => {
                    if (!options.some(option => option.value === value)) throw invalid('Choose one of the listed options');
                    return write(value, shownOriginal);
                }
            });
        }
        case 'color': {
            const hex = (input: unknown) =>
                isWeaponNativeColor(input)
                    ? '#' +
                      [input.r, input.g, input.b, input.a]
                          .map(channel =>
                              Math.round(Math.min(1, Math.max(0, channel)) * 255)
                                  .toString(16)
                                  .padStart(2, '0')
                          )
                          .join('')
                          .toUpperCase()
                    : null;
            return finish({
                ...base,
                kind: 'color',
                value: hex(current),
                original: hex(shownOriginal),
                set: value => {
                    const color = hexColor(value),
                        alpha = color.alpha ?? (isWeaponNativeColor(current) ? current.a : 1);
                    return write({r: color.rgb[0], g: color.rgb[1], b: color.rgb[2], a: alpha}, shownOriginal);
                }
            });
        }
        case 'number':
            return finish({
                ...base,
                kind: 'number',
                unit: field.frames ? 's' : (field.definition?.unit ?? undefined),
                range: {...whole(field.integer && !field.frames), ...usual(field.warnMin, field.warnMax, 1 / rate)},
                value: current,
                original: shownOriginal,
                set: value => {
                    const next = number(value),
                        problem = nativeNumberProblem(label, field.integer ? 'integer' : 'number', next * rate);
                    if (problem) throw invalid(problem);
                    return field.frames ? write(next === shownOriginal ? raw : next * rate, raw) : write(next, shownOriginal);
                }
            });
        default:
            return finish({
                ...base,
                kind: 'text',
                value: current ?? '',
                original: shownOriginal ?? '',
                set: value => {
                    if (typeof value !== 'string') throw invalid('Text is needed');
                    return write(value, shownOriginal);
                }
            });
    }
}

function consumableFields(catalog: WorkshopCatalog, state: ConsumableProject): EquipmentField[] {
    const base = itemProjectBase(catalog, state.item),
        rows: EquipmentField[] = [];
    if (state.equipmentType === 'consumable' && base)
        for (const end of ['min', 'max'] as const) {
            const amount = consumableAmount(base, state);
            rows.push(
                finish({
                    id: 'amount:' + end,
                    label: equipmentText(end === 'min' ? 'amountMin' : 'amountMax'),
                    section: 'stats',
                    kind: 'number',
                    range: {whole: true, min: 0},
                    value: amount[end],
                    original: base.amount[end],
                    set: value => {
                        const next = number(value);
                        if (!Number.isInteger(next) || next < 0) throw invalid('A whole number from 0 is needed');
                        const amount = {...consumableAmount(base, state), [end]: next};
                        const {amount: _old, ...rest} = state;
                        return amount.min === base.amount.min && amount.max === base.amount.max ? rest : {...rest, amount};
                    }
                })
            );
        }
    const shortName = base?.row.terminalItemShortName;
    if (typeof shortName === 'string')
        rows.push(
            finish({
                id: 'terminalItemShortName',
                label: weaponFieldText(weaponField('weapon.Item.terminalItemShortName')),
                section: 'whole',
                kind: 'text',
                value: state.terminalItemShortName ?? shortName,
                original: shortName,
                set: value => {
                    if (typeof value !== 'string' || !value.trim()) throw invalid('Text is needed');
                    const {terminalItemShortName: _old, ...rest} = state;
                    return value === shortName ? rest : {...rest, terminalItemShortName: value};
                }
            })
        );
    if (base?.tool)
        rows.push(
            ...toolRows(base.tool, state.item, state.toolFields, toolFields => {
                const {toolFields: _old, ...rest} = state;
                return toolFields ? {...rest, toolFields} : rest;
            })
        );
    return rows;
}

/** Every setting of the item that the inspector shows, in its order. */
export function equipmentFields(catalog: WorkshopCatalog, original: (state: WorkshopState) => WorkshopState, state: EquipmentProject): EquipmentField[] {
    return isConsumableProject(state) ? consumableFields(catalog, state) : weaponFields(catalog, state, original(state));
}
