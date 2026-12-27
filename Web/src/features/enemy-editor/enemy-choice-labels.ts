// 攻击方式、外观定制与脚步声的选项文字：每个选项都是原版敌人真的用过的值，按「谁在用」来称呼，
// 属性栏的下拉框和检查面板的差异表共用这一份。
import {
    agentAbilityName,
    CUSTOMIZATION_SHAPE,
    soundField,
    soundOptions,
    customizationOptions,
    referenceEnemy,
    enemyReference,
    vanillaAbilityOptions,
    type VanillaChoice
} from '../../forge/enemy/enemy-authoring-fields.ts';
import type {NativeEnemyAbility} from '../../forge/enemy/enemy-authoring-reference.ts';
import type {JsonValue} from '../../forge/contracts.ts';
import type {ProfileParameter, ProfilePrototype, ProfileVariant} from '../../forge/enemy/enemy-editor-model.ts';
import {enemyMaterialChoices, nativeParameterChoices, type EnemyProfile} from '../../forge/enemy/enemy-editor-model.ts';
import {nativeEnemyField, enemyOptionText} from '../../forge/enemy/enemy-fields.ts';
import {enemyGroupName} from '../../forge/community-groups.ts';
import {getLanguage, t, localized, localizedOr} from '../../shared/i18n/i18n.ts';
import {officialEnemyName} from '../../forge/map/map-enemy-candidates.ts';
import type {EnemyVisualEntry} from '../../forge/enemy/enemy-visual-library.ts';

/** 原版敌人模板的名字：原型 id 就是家族 id，按当前语言取官方名表（白皮、菜花、大壮……，`map-enemy-names.json`，
 *  地图工坊与装备工坊用的同一份）；名表缺的原型才显示游戏里的英文名。 */
export const prototypeName = (prototype: Pick<ProfilePrototype, 'id' | 'displayName'>) => localizedOr(enemyGroupName(prototype.id)) ?? prototype.displayName;

/** 多只原版敌人共用同一种命中材质，按真实材质合并，选中值保存重开后不会跳到另一个来源名。 */
export function hitMaterialOptions(profile: EnemyProfile): Array<{value: string; label: string; description?: string}> {
    const groups = new Map<number, Set<string>>();
    for (const row of enemyMaterialChoices(profile)) {
        const prototype = profile.prototypes.find(
            item => String(item.native.primaryEnemyIdText) === row.enemyId || item.variants.some(variant => variant.enemyIdText === row.enemyId)
        );
        const names = groups.get(row.material) ?? new Set<string>();
        names.add(prototype ? prototypeName(prototype) : row.name);
        groups.set(row.material, names);
    }
    // 选中后框里只放得下一个名字和总数：第一行写第一个和总数，下拉里第二行用小字写全。
    return [...groups].map(([value, names]) => {
        const all = [...names].join(t('enemy.listSeparator'));
        return names.size > MATERIAL_SHOWN
            ? {
                  value: String(value),
                  label: t('enemy.choiceMore', {names: [...names].slice(0, MATERIAL_SHOWN).join(t('enemy.listSeparator')), count: names.size}),
                  description: all
              }
            : {value: String(value), label: all};
    });
}
const MATERIAL_SHOWN = 1;

/** 一只原版敌人的版本叫法（休眠、刷怪……），与地图里的敌人名同一张名表（`officialEnemyName`）；家族只有一只原版敌人时为 null。 */
export function enemyVersionLabel(enemyId: string | null | undefined): string | null {
    const version = officialEnemyName(enemyId)?.version;
    return version ? localized(version) : null;
}
/** 版本没有叫法，或几版共用一个叫法时，按原版列表的位置区分；不显示内部块名，也不猜玩法。 */
export function variantVersionLabel(prototype: Pick<ProfilePrototype, 'variants'>, variant: Pick<ProfileVariant, 'name' | 'enemyIdText'>): string {
    const index = prototype.variants.findIndex(entry => entry.enemyIdText === variant.enemyIdText);
    if (index < 0) return t('enemy.originalVariantUnavailable');
    const state = enemyVersionLabel(variant.enemyIdText);
    return state && prototype.variants.filter(entry => enemyVersionLabel(entry.enemyIdText) === state).length === 1
        ? state
        : t('enemy.originalVariant', {index: index + 1});
}
/** 一只原版敌人的某个原版版本：「白皮（休眠）」或「大姐（原版版本 2）」。 */
export function variantName(
    prototype: Pick<ProfilePrototype, 'id' | 'displayName' | 'variants'>,
    variant: Pick<ProfileVariant, 'name' | 'enemyIdText'>
): string {
    return t('enemy.basedOnState', {name: prototypeName(prototype), state: variantVersionLabel(prototype, variant)});
}

const SHOWN_USERS = 3;
/** 一个原版敌人块在玩家眼里的名字：「白皮（休眠）」；档案里找不到这个块时才退回游戏里的块名。 */
export function enemyBlockName(id: string, profile?: EnemyProfile): string {
    for (const prototype of profile?.prototypes ?? []) {
        const variant = prototype.variants.find(entry => entry.enemyIdText === id);
        if (!variant) continue;
        const state = enemyVersionLabel(id);
        return state ? t('enemy.basedOnState', {name: prototypeName(prototype), state}) : prototypeName(prototype);
    }
    return referenceEnemy(id)?.name ?? id;
}
/** 原版敌人名单：同名的只算一次，最多列三个，其余用「等 N 个」收尾。 */
function enemyNames(ids: readonly string[], profile?: EnemyProfile): string {
    const names = [...new Set(ids.map(id => enemyBlockName(id, profile)))];
    return names.length > SHOWN_USERS
        ? t('enemy.choiceMore', {names: names.slice(0, SHOWN_USERS).join(t('enemy.listSeparator')), count: names.length})
        : names.join(t('enemy.listSeparator'));
}
export function abilitySlotLabel(type: number): string {
    const name = agentAbilityName(type);
    return name ? t(`enemy.abilitySlot.${name}`) : String(type);
}
/** 来源版本与原生列表中的位置一起区分不同预制件，不用重复的家族名掩盖差异。 */
function abilitySourceLabel(id: string, profile?: EnemyProfile): string {
    const prototype = profile?.prototypes.find(row => row.variants.some(variant => variant.enemyIdText === id));
    const variant = prototype?.variants.find(row => row.enemyIdText === id);
    return prototype && variant && prototype.variants.length > 1 ? variantName(prototype, variant) : enemyBlockName(id, profile);
}
export function abilityLabel(type: number, users: readonly string[], profile?: EnemyProfile, prefab?: string): string {
    const representative = users[0];
    if (!representative) return abilitySlotLabel(type);
    const base = `${abilitySlotLabel(type)} · ${abilitySourceLabel(representative, profile)}`;
    const siblings = [
        ...new Set(
            referenceEnemy(representative)
                ?.abilities.filter(row => row.AbilityType === type)
                .map(row => row.AbilityPrefab)
        )
    ];
    return prefab && siblings.length > 1 ? t('enemy.abilityOriginalIndex', {name: base, index: siblings.indexOf(prefab) + 1}) : base;
}
/** 外观库的模型使用同一份官方敌人名表。 */
export function appearanceModelName(entry: Pick<EnemyVisualEntry, 'actorId' | 'name'>, profile: EnemyProfile): string {
    const prototype = profile.prototypes.find(row => row.rig.actorId === entry.actorId);
    return prototype ? prototypeName(prototype) : entry.name;
}

/** 声音引用按声音块找原版来源；共享声音不能按模板遍历顺序借用最后一个使用者的名字。 */
function soundChoiceName(parameterId: string, value: JsonValue, profile: EnemyProfile): string | null {
    if (parameterId === 'enemyData.EnemySpottedDialogId')
        return value === 0 ? t('enemy.choiceNone') : value === 51 ? t('enemy.scoutSpottedDialogue') : t('enemy.soundNameUnavailable');
    if (parameterId !== 'enemyData.SFXDataId') return null;
    const sound = enemyReference().sfx.find(row => row.id === value);
    if (!sound) return t('enemy.soundNameUnavailable');
    const normalize = (name: string) =>
        name
            .toLowerCase()
            .replace(/_(?:hibernate|wave(?:_fast)?|patrol)$/, '')
            .replaceAll('_', '');
    const canonical = enemyReference().enemies.find(row => normalize(row.name) === normalize(sound.name));
    const prototype = canonical ? profile.prototypes.find(row => row.variants.some(variant => variant.enemyIdText === canonical.id)) : undefined;
    if (prototype) return prototypeName(prototype);
    const owners = profile.prototypes.filter(row => row.variants.some(variant => referenceEnemy(variant.enemyIdText)?.sfxId === sound.id)).map(prototypeName);
    return [...new Set(owners)].join(t('enemy.listSeparator')) || t('enemy.soundNameUnavailable');
}

/** 外观定制或脚步声的全部选项；不是这两类字段时为 null。 */
export function choiceOptions(
    parameter: Pick<ProfileParameter, 'id' | 'valueShape'>,
    profile?: EnemyProfile
): Array<{value: string; label: string; detail: string}> | null {
    const label = (row: VanillaChoice<string | number>) => (row.users.length ? enemyNames(row.users, profile) : row.blocks.join(t('enemy.listSeparator')));
    const options = nativeEnemyField(parameter.id)?.editor.options;
    if (options) return options.map(option => ({value: option.value, label: enemyOptionText(option), detail: ''}));
    if (nativeEnemyField(parameter.id)?.editor.optionsSource === 'vanilla' && profile)
        return nativeParameterChoices(profile, parameter.id).map(row => ({
            value: String(row.value),
            label: soundChoiceName(parameter.id, row.value, profile) ?? prototypeName(profile.prototypes.find(prototype => prototype.id === row.prototypeId)!),
            detail: ''
        }));
    // 选项按「谁在用」称呼；资源路径与声音编号是游戏内部的写法，不给玩家看。
    if (parameter.valueShape === CUSTOMIZATION_SHAPE)
        return customizationOptions().map(row => ({value: row.value, label: row.value ? label(row) : t('enemy.choiceNone'), detail: ''}));
    const field = soundField(parameter.id);
    return field ? soundOptions(field).map(row => ({value: String(row.value), label: row.value ? label(row) : t('enemy.choiceSilent'), detail: ''})) : null;
}

/** 差异表里的一格：能力列表写成「槽位 · 谁在用」，选项写成它的名字。 */
export function choiceValueText(parameter: Pick<ProfileParameter, 'id' | 'valueShape'>, value: JsonValue | undefined, profile?: EnemyProfile): string | null {
    if (Array.isArray(value)) {
        const abilities = value as unknown as NativeEnemyAbility[];
        return abilities.length
            ? abilities
                  .map(row => {
                      const option = vanillaAbilityOptions().find(option => option.type === row.AbilityType && option.prefab === row.AbilityPrefab);
                      return (
                          (option ? abilityLabel(row.AbilityType, option.users, profile, option.prefab) : abilitySlotLabel(row.AbilityType)) +
                          ` (${t(row.Enabled ? 'enemy.value.enabled' : 'enemy.value.disabled')}, ${t('enemy.abilityCooldown')} ${row.Cooldown})`
                      );
                  })
                  .join(t('enemy.listSeparator'))
            : t('enemy.abilityEmpty');
    }
    const options = choiceOptions(parameter, profile);
    if (parameter.valueShape === 'controllers' && options && typeof value === 'number')
        return options
            .filter(row => (value & Number(row.value)) !== 0)
            .map(row => row.label)
            .join(t('enemy.listSeparator'));
    return options ? (options.find(row => row.value === String(value))?.label ?? String(value)) : null;
}
