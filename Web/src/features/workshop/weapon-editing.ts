// 武器作品上的纯函数：模板出厂的样子、改动表（改动栏、导出确认、命令的还原共用）、换弹匣时保持游戏里的弹匣数，
// 以及原版表里哪些字段在检查器上可改（各节的字段表）。编辑器、命令与聊天助手读同一份。
import {t} from '../../shared/i18n/i18n.ts';
import {
    borrowDonor,
    borrowKinds,
    createState,
    equipmentBehavior,
    extraPartLabel,
    extraSlotKey,
    meleeAnimationSetOf,
    meleeStyles,
    statDefinitions,
    statLabel,
    statOptionLabel,
    templateSlots,
    weaponNativeOriginal
} from '../../forge/equipment/workshop-data.ts';
import {toolBlocksFor, toolFieldShown, weaponToolLabel, withToolValue} from '../../forge/equipment/weapon-tool-fields.ts';
import {fireNoisePaths, withFireNoiseDefault} from '../../forge/equipment/weapon-fire-noise.ts';
import {weaponField, weaponFieldText, weaponOptionText} from '../../forge/equipment/weapon-fields.ts';
import {vanillaToolField, vanillaWeaponField} from '../../forge/vanilla-values.ts';
import {gearPartTransformFor, withGearPartTransform} from '../../forge/equipment/gear-part-transforms.ts';
import {weaponRecoilLabel, weaponRecoilValue, withRecoilValue} from '../../forge/equipment/weapon-recoil-fields.ts';
import {
    weaponNativeColorText,
    weaponNativeFrameRate,
    weaponNativeLabel,
    weaponNativePathValue,
    weaponNativeShownValue,
    weaponNativeValuesEqual,
    weaponNativeTable
} from '../../forge/equipment/weapon-native-tables.ts';
import {baseClipSize, baseReloadTime, keepMagazineValues, weaponCalculationContext} from './weapon-context.ts';
import {gameClipSize} from './weapon-calculator.ts';
import {flashlightCookie, flashlightCookieOptions, handShapeOptions, withoutBorrow} from './workshop-borrow.tsx';
import {gunOwnHands, withHandShape} from '../../forge/equipment/gun-hand-shapes.ts';
import {originalRecoil} from './workshop-recoil.tsx';
import {partFor, slotLabel} from './workshop-parts.tsx';
import {withExtraPart} from './workshop-extras.tsx';
import {withWeaponModelAttachment} from './workshop-model-attachments.tsx';
import {modelAttachmentSourceName} from '../../shared/editor/model-source-picker.tsx';
import {colorText} from './workshop-more-settings.tsx';
import {withGearSurface} from './workshop-surfaces.ts';
import type {WorkshopCatalog, WorkshopState} from './workshop-types.ts';
import {jsonEqual} from '../../forge/json.ts';

// ---- 原版表里的字段各住在哪一节 ----

/** 声音：自己听到的（第一人称）、队友和周围听到的（第三人称）、换弹 / 切枪 / 开镜 / 空仓，最后两个开关。 */
export const SOUND_FIELDS = [
    'WeaponAudio:eventOnSemiFire2D',
    'WeaponAudio:eventOnBurstFire2D',
    'WeaponAudio:eventOnBurstFireOneShot2D',
    'WeaponAudio:eventOnAutoFireStart2D',
    'WeaponAudio:eventOnAutoFireEnd2D',
    'WeaponAudio:eventOnChargeup2D',
    'WeaponAudio:eventOnChargeupEnd2D',
    'WeaponAudio:eventOnCooldown2D',
    'WeaponAudio:eventOnCooldownEnd2D',
    'WeaponAudio:eventOnSemiFire3D',
    'WeaponAudio:eventOnBurstFire3D',
    'WeaponAudio:eventOnAutoFireStart3D',
    'WeaponAudio:eventOnAutoFireEnd3D',
    'WeaponAudio:eventOnSyncedBurstFirePerShot3D',
    'WeaponAudio:eventOnSyncedAutoFirePerShot3D',
    'WeaponAudio:eventOnChargeup3D',
    'WeaponAudio:eventOnChargeupEnd3D',
    'WeaponAudio:eventOnCooldown3D',
    'WeaponAudio:eventOnCooldownEnd3D',
    'WeaponAudio:eventReload',
    'Item:audioEventEquip',
    'WeaponAudio:eventZoomIn',
    'WeaponAudio:eventZoomOut',
    'WeaponAudio:eventClick',
    'WeaponAudio:TriggerBurstAudioForEachShot',
    'WeaponAudio:TriggerAutoAudioForEachShot',
    'MeleeSFX:InitialFoley',
    'MeleeSFX:SwishRegularLeft',
    'MeleeSFX:SwishRegularRight',
    'MeleeSFX:SwishRegularDelay',
    'MeleeSFX:SwishHeavy',
    'MeleeSFX:ShoveHit',
    'MeleeSFX:Charge',
    'MeleeSFX:Charged',
    'MeleeSFX:ChargedCancelWarning',
    'MeleeSFX:PlayerCancelCharge',
    'MeleeSFX:FeedbackMeleeHitNormal',
    'MeleeSFX:FeedbackMeleeHitHard'
] as const;
export const HANDLING_FIELDS = ['ItemFPSSettings:canAim', 'Item:canMoveQuick'] as const;
export const FEEL_FIELDS = [
    'Item:crosshair',
    'ItemFPSSettings:ItemCameraFOVDefault',
    'ItemFPSSettings:ItemCameraFOVZoom',
    'ItemFPSSettings:LookCameraFOVZoom',
    'ItemFPSSettings:SwayAmount',
    'GearSightPartProperties:WorldFovZoom',
    'GearSightPartProperties:ZoomSensitivityModifier'
] as const;
/** 第一人称持枪位置：开镜、腰射、放松三个姿态；预览里的「开镜 / 腰射 / 放松」视角直接画这几项。 */
export const AIM_FIELDS = (['localPosZoom', 'localRotZoom', 'localPosHip', 'localPosRelaxed'] as const).flatMap(base =>
    ['x', 'y', 'z'].map(axis => `ItemFPSSettings:${base}.${axis}`)
);
export const MELEE_FIELDS = [
    'MeleeAnimationSet:FPAttackHitLeft.AttackLengthFrameTime',
    'MeleeAnimationSet:FPAttackChargeUpHitLeft.AttackLengthFrameTime',
    'MeleeAnimationSet:FPAttackPush.AttackLengthFrameTime',
    'MeleeAnimationSet:HoldToChargeTime',
    'MeleeAnimationSet:MaxDamageChargeTime'
] as const;
export const MELEE_ADVANCED_FIELDS = [
    'MeleeAnimationSet:AutoAttackTime',
    'MeleeAnimationSet:AutoAttackWarningTime',
    'MeleeAnimationSet:FPAttackMissLeft.DamageStartFrameTime',
    'MeleeAnimationSet:FPAttackMissLeft.DamageEndFrameTime',
    'MeleeAnimationSet:FPAttackMissLeft.ComboEarlyFrameTime',
    'MeleeAnimationSet:FPAttackChargeUpReleaseLeft.DamageStartFrameTime',
    'MeleeAnimationSet:FPAttackChargeUpReleaseLeft.DamageEndFrameTime',
    'MeleeAnimationSet:FPAttackChargeUpReleaseLeft.ComboEarlyFrameTime',
    'MeleeArchetype:LightAttackStaminaCost.baseStaminaCostOutOfCombat',
    'MeleeArchetype:ChargedAttackStaminaCost.baseStaminaCostOutOfCombat',
    'MeleeArchetype:PushStaminaCost.baseStaminaCostOutOfCombat',
    ...(['LightAttack', 'ChargedAttack', 'Push'] as const).flatMap(name =>
        ['resetRestingTimerInCombat', 'resetRestingTimerOutOfCombat'].map(member => `MeleeArchetype:${name}StaminaCost.${member}`)
    )
] as const;
/** 手持与界面的高级项：弹药显示、终端登记、放松与开镜过渡。 */
export const HANDLING_ADVANCED_FIELDS = [
    'Item:GUIShowAmmoClip',
    'Item:GUIShowAmmoPack',
    'Item:GUIShowAmmoTotalRel',
    'Item:GUIShowAmmoInfinite',
    'Item:registerInTerminalSystem',
    'Item:terminalItemShortName',
    'Item:terminalItemLongName',
    'ItemFPSSettings:canRelax',
    'ItemFPSSettings:customDelayUntilRelax',
    'ItemFPSSettings:onlyStartAimOnPressed',
    'ItemFPSSettings:transitionToAim'
] as const;
export const FLASHLIGHT_FIELDS = ['FlashlightSettings:intensity', 'FlashlightSettings:range', 'FlashlightSettings:angle', 'FlashlightSettings:color'] as const;
export const TOOL_ITEM_FIELDS = ['Item:ClassAmmoCostFactor', 'Item:BlockToolAmmoRefill'] as const;
/** 检查器上能改的全部原版表字段（`块:path`）：上面各节的并集。 */
export const EDITABLE_NATIVE_FIELDS: ReadonlySet<string> = new Set([
    ...SOUND_FIELDS,
    ...HANDLING_FIELDS,
    ...FEEL_FIELDS,
    ...AIM_FIELDS,
    ...MELEE_FIELDS,
    ...MELEE_ADVANCED_FIELDS,
    ...HANDLING_ADVANCED_FIELDS,
    ...FLASHLIGHT_FIELDS,
    ...TOOL_ITEM_FIELDS
]);
/** 不给作者改的数：旧版侦测只为兼容原版存档。 */
export const HIDDEN_STATS: ReadonlySet<string> = new Set(['Sentry_LegacyEnemyDetection']);

// ---- 作品上的纯函数：出厂样子、改动 ----

export const templateOf = (catalog: WorkshopCatalog, state: WorkshopState) => catalog.templates.find(item => item.id === state.templateId);

/** 模板出厂的样子，每个模板只算一次：改动与恢复都拿它比。 */
export function originals(catalog: WorkshopCatalog) {
    const cache = new Map<number, WorkshopState>();
    return (state: WorkshopState) => {
        let value = cache.get(state.templateId);
        if (!value) {
            try {
                value = createState(catalog, state.templateId);
            } catch {
                return state;
            }
            cache.set(state.templateId, value);
        }
        return value;
    };
}

/** 改部件的一笔编辑：换了弹匣时，游戏里的弹匣容量与换弹时间保持不变。 */
export function keepMagazine(catalog: WorkshopCatalog, before: WorkshopState, after: WorkshopState): WorkshopState {
    const template = templateOf(catalog, before);
    return template && template.id === after.templateId ? keepMagazineValues(catalog, template, before, after) : after;
}

/** 一条改动：读者看得懂的名字、现在与原版各是什么、怎么恢复、跳过去的地方。 */
export interface WeaponChange {
    id: string;
    label: string;
    value: string;
    original: string;
    reset: (current: WorkshopState) => WorkshopState;
    target: {object: string | null; field: string};
}

export function weaponChanges(catalog: WorkshopCatalog, state: WorkshopState, original: WorkshopState): WeaponChange[] {
    const template = templateOf(catalog, state);
    if (!template) return [];
    const list: WeaponChange[] = [],
        slots = templateSlots(catalog, template);
    const partName = (value: unknown) => partFor(catalog, value)?.name ?? t('workshop.ui.emptySlot');
    for (const slot of slots) {
        if ((state.parts[slot.key] ?? null) !== (original.parts[slot.key] ?? null))
            list.push({
                id: 'part-' + slot.key,
                target: {object: slot.key, field: 'part:' + slot.key},
                label: slotLabel(slot),
                value: partName(state.parts[slot.key]),
                original: partName(original.parts[slot.key]),
                reset: current => keepMagazine(catalog, current, {...current, parts: {...current.parts, [slot.key]: original.parts[slot.key] ?? null}})
            });
        if (gearPartTransformFor(state, slot.component))
            list.push({
                id: 'pose-' + slot.key,
                target: {object: slot.key, field: 'pose:' + slot.key},
                label: slotLabel(slot) + ' · ' + t('workshop.transform.title'),
                value: t('workshop.diff.adjusted'),
                original: t('workshop.diff.nativePose'),
                reset: current => withGearPartTransform(current, slot.component, null)
            });
        if (state.surfaces?.parts?.[slot.key])
            list.push({
                id: 'surface-' + slot.key,
                target: {object: slot.key, field: 'surface:' + slot.key},
                label: slotLabel(slot) + ' · ' + t('workshop.surface.title'),
                value: t('workshop.diff.adjusted'),
                original: t('workshop.surface.vanilla'),
                reset: current => withGearSurface(current, slot.key, undefined)
            });
    }
    if (state.surfaces?.whole)
        list.push({
            id: 'surface-whole',
            target: {object: null, field: 'surface'},
            label: t('workshop.surface.whole'),
            value: t('workshop.diff.adjusted'),
            original: t('workshop.surface.vanilla'),
            reset: current => withGearSurface(current, null, undefined)
        });
    for (const [index, extra] of (state.extraParts ?? []).entries())
        list.push({
            id: 'extra-' + extra.id,
            target: {object: extraSlotKey(extra.id), field: 'part:' + extraSlotKey(extra.id)},
            label: extraPartLabel(index),
            value: partName(extra.part),
            original: t('workshop.extra.none'),
            reset: current => withExtraPart(current, extra.id, () => null)
        });
    for (const [index, attachment] of (state.modelAttachments ?? []).entries())
        list.push({
            id: 'model-' + attachment.id,
            target: {object: attachment.id, field: 'modelAttachments'},
            label: t('workshop.modelAttachment.changeLabel', {index: index + 1}),
            value: modelAttachmentSourceName(attachment.source),
            original: t('workshop.extra.none'),
            reset: current => withWeaponModelAttachment(current, attachment.id, () => null)
        });
    if (template.kind === 'melee') {
        const style = (project: WorkshopState) => {
            const id = meleeAnimationSetOf(template, project),
                found = meleeStyles(catalog).find(item => item.animationSet === id);
            return found ? t('workshop.melee.styles.' + found.name, {defaultValue: found.name}) : '—';
        };
        if (meleeAnimationSetOf(template, state) !== meleeAnimationSetOf(template, original))
            list.push({
                id: 'stat-meleeStyle',
                target: {object: null, field: 'stat:meleeStyle'},
                label: t('workshop.melee.style'),
                value: style(state),
                original: style(original),
                reset: current => ({...current, meleeAnimationSet: original.meleeAnimationSet})
            });
    }
    // 弹匣容量与换弹时间按游戏里的数比：换弹匣时基础值跟着换算，游戏里的数没变就不算改动。
    const magazine =
        template.kind === 'weapon'
            ? {now: weaponCalculationContext(catalog, state, template), before: weaponCalculationContext(catalog, original, template)}
            : null;
    if (magazine && !magazine.now.error && !magazine.before.error)
        for (const key of ['DefaultClipSize', 'DefaultReloadTime'] as const) {
            const raw = state.stats[key],
                vanilla = original.stats[key];
            if (typeof raw !== 'number' || typeof vanilla !== 'number') continue;
            const clip = key === 'DefaultClipSize',
                multiplier = clip ? magazine.now.clipMultiplier : magazine.now.reloadMultiplier,
                vanillaMultiplier = clip ? magazine.before.clipMultiplier : magazine.before.reloadMultiplier;
            const shown = clip ? gameClipSize(raw, multiplier) : Math.round(raw * multiplier * 1e6) / 1e6,
                vanillaShown = clip ? gameClipSize(vanilla, vanillaMultiplier) : Math.round(vanilla * vanillaMultiplier * 1e6) / 1e6;
            if (shown === vanillaShown) continue;
            list.push({
                id: 'stat-' + key,
                target: {object: null, field: 'stat:' + key},
                label: t(`workshop.stat.${key}`),
                value: String(shown),
                original: String(vanillaShown),
                reset: current => {
                    const now = weaponCalculationContext(catalog, current, template);
                    if (now.error) return current;
                    return {
                        ...current,
                        stats: {
                            ...current.stats,
                            [key]: clip ? baseClipSize(vanillaShown, now.clipMultiplier) : baseReloadTime(vanillaShown, now.reloadMultiplier)
                        }
                    };
                }
            });
        }
    for (const field of statDefinitions()) {
        if (magazine && !magazine.now.error && !magazine.before.error && (field.key === 'DefaultClipSize' || field.key === 'DefaultReloadTime')) continue;
        const value = state.stats[field.key],
            base = original.stats[field.key];
        if (!Object.hasOwn(state.stats, field.key) || value === base || (Number.isNaN(value) && Number.isNaN(base))) continue;
        const shown = (item: unknown) =>
            field.type === 'boolean' ? t(item ? 'workshop.diff.on' : 'workshop.diff.off') : field.type === 'enum' ? statOptionLabel(field, item) : String(item);
        list.push({
            id: 'stat-' + field.key,
            target: {object: null, field: 'stat:' + field.key},
            label: statLabel(field),
            value: shown(value),
            original: shown(base),
            reset: current => ({...current, stats: {...current.stats, [field.key]: base}})
        });
    }
    // 枪声噪声半径、工具数值与原版表：只存改过的项，每一项就是一条改动，恢复就是去掉那一项。
    for (const path of fireNoisePaths) {
        const value = state.fireNoise?.[path],
            base = vanillaWeaponField(template.id, 'weapon.forge.fireNoise.' + path)?.value;
        if (value !== undefined && value !== base)
            list.push({
                id: 'fire-noise-' + path,
                target: {object: null, field: 'fireNoise'},
                label: t(`workshop.fireNoise.${path}`),
                value: String(value),
                original: String(base),
                reset: current => ({...current, fireNoise: withFireNoiseDefault(template.id, current.fireNoise, path, undefined)})
            });
    }
    if (state.thermalSight?.Enabled)
        list.push({
            id: 'thermal-sight',
            target: {object: null, field: 'part:sight'},
            label: weaponFieldText(weaponField('weapon.forge.thermalSight.Enabled')),
            value: t('workshop.diff.on'),
            original: t('workshop.diff.off'),
            reset: current => {
                const {thermalSight: _, ...rest} = current as WorkshopState;
                return rest as typeof current;
            }
        });
    for (const [block, fields] of Object.entries(state.toolFields ?? {}))
        for (const [path, value] of Object.entries(fields)) {
            const base = vanillaToolField(template.baseItem.persistentID, block, path)?.value;
            const field = toolBlocksFor(equipmentBehavior(template).key)
                .find(row => row.block === block)
                ?.fields.find(row => row.path === path);
            const shown = (item: unknown) =>
                Array.isArray(item)
                    ? item.join(' / ')
                    : field && (typeof item === 'number' || typeof item === 'string')
                      ? String(toolFieldShown(field, item))
                      : item === undefined
                        ? t('workshop.panels.pendingVanilla')
                        : (colorText(item) ?? JSON.stringify(item));
            if (jsonEqual(value, base)) continue;
            list.push({
                id: `tool-${block}-${path}`,
                target: {object: null, field: `tool:${block}:${path}`},
                label: field ? weaponToolLabel(block, path) : t('workshop.validation.unknownField', {key: `${block}.${path}`}),
                value: shown(value),
                original: shown(base),
                reset: current => {
                    const {toolFields: _old, ...rest} = current,
                        toolFields = withToolValue(current.toolFields, block, path, undefined);
                    return toolFields ? {...rest, toolFields} : rest;
                }
            });
        }
    // 借来的手电光斑在下面按「借用」列一条，不把资源路径写进改动表；动画帧数按秒写。
    for (const [block, fields] of Object.entries(state.nativeTables ?? {}))
        for (const [path, value] of Object.entries(fields)) {
            const table = weaponNativeTable(block),
                field = table?.fields.find(row => row.path === path);
            if (field?.borrowed) continue;
            const row = table ? weaponNativeOriginal(catalog, template, state, table) : undefined;
            const base = row ? weaponNativePathValue(row, (table?.pathPrefix ? table.pathPrefix + '.' : '') + path) : undefined;
            const vanilla = field ? weaponNativeShownValue(field, base) : base;
            if (weaponNativeValuesEqual(value, vanilla)) continue;
            const shown = (input: unknown) => {
                if (input === undefined) return t('workshop.tool.gameValueUnavailable');
                if (Array.isArray(input)) return input.join(', ');
                if (field?.type === 'boolean') return t(input ? 'workshop.diff.on' : 'workshop.diff.off');
                if (field?.type === 'color') return weaponNativeColorText(input) ?? t('workshop.tool.gameValueUnavailable');
                const option = field?.definition?.editor.options?.find(option => option.value === input);
                if (option) return weaponOptionText(option);
                return field?.frames && typeof input === 'number' ? String(Math.round((input / weaponNativeFrameRate) * 1e6) / 1e6) : String(input);
            };
            list.push({
                id: `native-${block}-${path}`,
                target: {object: null, field: `native:${block}:${path}`},
                label: weaponNativeLabel(block, path),
                value: shown(value),
                original: shown(vanilla),
                reset: current => {
                    const next = structuredClone(current.nativeTables ?? {});
                    delete next[block]?.[path];
                    if (next[block] && !Object.keys(next[block]).length) delete next[block];
                    const {nativeTables: _old, ...rest} = current;
                    return Object.keys(next).length ? {...rest, nativeTables: next} : rest;
                }
            });
        }
    const recoil = originalRecoil(catalog, template);
    for (const [path, value] of Object.entries(state.recoil ?? {}))
        list.push({
            id: 'recoil-' + path,
            target: {object: null, field: 'recoil:' + path},
            label: weaponRecoilLabel(path),
            value: String(value),
            original: String(weaponRecoilValue(recoil, path) ?? '—'),
            reset: current => ({...current, recoil: withRecoilValue(current.recoil, path, undefined)})
        });
    for (const {key} of borrowKinds) {
        const donor = borrowDonor(catalog, state, key);
        if (donor)
            list.push({
                id: 'borrow-' + key,
                target: {object: null, field: 'borrow:' + key},
                label: t(`workshop.borrow.${key}`),
                value: donor.name,
                original: template.name,
                reset: current => withoutBorrow(current, key)
            });
    }
    const ownHands = gunOwnHands(state.parts);
    for (const side of ['left', 'right'] as const) {
        const shape = state.handShapes?.[side],
            labelOf = (anim: string) => handShapeOptions(catalog, side).find(row => row.value === anim)?.label ?? anim;
        if (shape !== undefined)
            list.push({
                id: 'hand-shape-' + side,
                target: {object: null, field: 'handShape:' + side},
                label: t('workshop.handShape.' + side),
                value: labelOf(shape),
                original: labelOf(ownHands[side]),
                reset: current => withHandShape(current, side, undefined)
            });
    }
    const cookie = flashlightCookie(catalog, template, state);
    if (cookie && cookie.current !== cookie.original)
        list.push({
            id: 'borrow-flashlight',
            target: {object: null, field: 'borrow:flashlight'},
            label: t('workshop.borrow.flashlight'),
            value: flashlightCookieOptions(catalog, template, state).find(row => row.value === cookie.current)?.label ?? cookie.current,
            original: template.name,
            reset: current => withoutBorrow(current, 'flashlight')
        });
    if (state.description !== undefined)
        list.push({
            id: 'description',
            target: {object: null, field: 'description'},
            label: t('workshop.description.label'),
            value: state.description,
            original: t('workshop.description.vanilla'),
            reset: current => {
                const {description: _removed, ...rest} = current;
                return rest;
            }
        });
    return list;
}
