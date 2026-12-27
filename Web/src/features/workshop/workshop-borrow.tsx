import {weaponField, weaponFieldText} from '../../forge/equipment/weapon-fields.ts';
/** 「外观」里的借用原版：枪声、枪口火光、弹壳、握法从任一把原版枪借，手电光斑从任一把原版枪的手电借。
 *  借用只是把引用指到那把枪的同一行（`workshop-data.ts` 的 `borrowKinds`），光斑写进这把枪自己的手电设置；界面不出现资源路径。 */
import {SelectField} from '../../shared/ui/select.tsx';
import {PropertyRow} from '../../shared/ui/property-row.tsx';
import {t} from '../../shared/i18n/i18n.ts';
import {editorField} from '../../shared/editor/inspector.tsx';
import {
    borrowDonor,
    borrowDonors,
    borrowKinds,
    componentValues,
    defaultEquipmentType,
    equipmentTypes,
    weaponNativeOriginal,
    type BorrowKind
} from '../../forge/equipment/workshop-data.ts';
import {gunHandShapes, gunOwnHands, withHandShape, type HandSide} from '../../forge/equipment/gun-hand-shapes.ts';
import {equipmentTypeLabel} from './equipment-copy.ts';
import {weaponNativeTable} from '../../forge/equipment/weapon-native-tables.ts';
import type {WorkshopCatalog, WorkshopState, WorkshopTemplate} from './workshop-types.ts';

const FLASHLIGHT_COMPONENT = 25;

/** 原版射击模板各自手电的光斑：光斑图 → 用它的那几把枪。 */
function flashlightCookies(catalog: WorkshopCatalog): Map<string, string[]> {
    const rows = (catalog.exportBlocks as Record<string, {Blocks?: Record<string, unknown>[]} | undefined>).FlashlightSettings?.Blocks ?? [];
    const cookies = new Map<string, string[]>();
    for (const template of catalog.templates.filter(item => item.kind === 'weapon')) {
        const part = componentValues(template.gear).find(row => row.c === FLASHLIGHT_COMPONENT)?.v;
        const id = part === undefined ? undefined : catalog.flashlightSettings[String(part)];
        const cookie = rows.find(row => row.persistentID === id)?.cookie;
        if (typeof cookie !== 'string') continue;
        cookies.set(cookie, [...(cookies.get(cookie) ?? []), template.name]);
    }
    return cookies;
}
const cookieLabel = (names: readonly string[]) =>
    names.length > 2
        ? t('workshop.borrow.andMore', {names: names.slice(0, 2).join(t('workshop.export.listSeparator'))})
        : names.join(t('workshop.export.listSeparator'));

/** 这件装备此刻的手电光斑（改过的或原版的）与原版的；没有手电就是 null。 */
function flashlightCookie(catalog: WorkshopCatalog, template: WorkshopTemplate, state: WorkshopState) {
    const table = weaponNativeTable('FlashlightSettings');
    const original = table && weaponNativeOriginal(catalog, template, state, table)?.cookie;
    if (typeof original !== 'string') return null;
    const edited = state.nativeTables?.FlashlightSettings?.cookie;
    return {original, current: typeof edited === 'string' ? edited : original};
}

function withCookie(state: WorkshopState, cookie: string | undefined): WorkshopState {
    const tables = structuredClone(state.nativeTables ?? {}),
        fields = {...tables.FlashlightSettings};
    if (cookie === undefined) delete fields.cookie;
    else fields.cookie = cookie;
    if (Object.keys(fields).length) tables.FlashlightSettings = fields;
    else delete tables.FlashlightSettings;
    return {...state, nativeTables: Object.keys(tables).length ? tables : undefined};
}

/** 借了什么、从哪把枪借的：预览下方的「已借用」与改动列表都读这一份。 */
export function borrowedSummary(catalog: WorkshopCatalog, template: WorkshopTemplate, state: WorkshopState): {what: string; from: string}[] {
    const list = borrowKinds.flatMap(({key}) => {
        const donor = borrowDonor(catalog, state, key);
        return donor ? [{what: t(`workshop.borrow.${key}`), from: donor.name}] : [];
    });
    const cookie = flashlightCookie(catalog, template, state);
    if (cookie && cookie.current !== cookie.original)
        list.push({
            what: weaponFieldText(weaponField('weapon.FlashlightSettings.cookie')),
            from: cookieLabel(flashlightCookies(catalog).get(cookie.current) ?? [])
        });
    return list;
}
/** 恢复一项借用。 */
export function withoutBorrow(state: WorkshopState, kind: BorrowKind | 'flashlight'): WorkshopState {
    if (kind === 'flashlight') return withCookie(state, undefined);
    const {[kind]: _removed, ...rest} = state.borrow ?? {};
    return {...state, borrow: Object.keys(rest).length ? rest : undefined};
}

/** 能借的原版枪按装备用途分组（主武器、副武器……），组的先后跟装备用途的顺序走。 */
function donorItems(catalog: WorkshopCatalog, kind: BorrowKind, own: number) {
    const typeOf = (donor: WorkshopTemplate) => {
        try {
            return defaultEquipmentType(donor).key;
        } catch {
            return undefined;
        }
    };
    const order = (key: string | undefined) => {
        const index = equipmentTypes.findIndex(type => type.key === key);
        return index < 0 ? equipmentTypes.length : index;
    };
    return borrowDonors(catalog, kind)
        .filter(donor => donor.id !== own)
        .map(donor => ({donor, type: typeOf(donor)}))
        .sort((a, b) => order(a.type) - order(b.type))
        .map(({donor, type}) => ({value: String(donor.id), label: donor.name, ...(type ? {group: equipmentTypeLabel(type)} : {})}));
}

type Props = {catalog: WorkshopCatalog; template: WorkshopTemplate; state: WorkshopState; disabled: boolean; onChange: (next: WorkshopState) => void};

export type BorrowRowKind = BorrowKind | 'flashlight';

/** 这件装备在 `kinds` 里有几行借用可画：分节没有行就不画。 */
export function borrowRowsPresent(catalog: WorkshopCatalog, template: WorkshopTemplate, state: WorkshopState, kinds: readonly BorrowRowKind[]): number {
    return kinds.filter(kind => (kind === 'flashlight' ? !!flashlightCookie(catalog, template, state) : template.kind === 'weapon')).length;
}

/** 借用的几行（`kinds` 决定画哪几种、按什么顺序）：每种一行下拉，改过的行标出原版（用自己的）并能恢复。外面的分节由调用方给。 */
export function BorrowRows({catalog, template, state, disabled, onChange, kinds}: Props & {kinds: readonly BorrowRowKind[]}) {
    const guns = template.kind === 'weapon';
    const cookie = flashlightCookie(catalog, template, state);
    const choose = (kind: BorrowKind, value: string) => {
        const id = Number(value);
        onChange(value === '' || id === template.id ? withoutBorrow(state, kind) : {...state, borrow: {...state.borrow, [kind]: id}});
    };
    const own = t('workshop.borrow.own');
    return (
        <>
            {kinds.map(key => {
                if (key === 'flashlight') {
                    if (!cookie) return null;
                    const cookies = flashlightCookies(catalog),
                        cookieName = weaponFieldText(weaponField('weapon.FlashlightSettings.cookie'));
                    return (
                        <PropertyRow
                            key={key}
                            data-borrow="flashlight"
                            {...editorField('borrow:flashlight')}
                            label={cookieName}
                            changed={cookie.current !== cookie.original}
                            original={own}
                            restoreLabel={t('workshop.diff.resetField', {field: cookieName})}
                            restoreDisabled={disabled}
                            onRestore={() => onChange(withCookie(state, undefined))}
                        >
                            <SelectField
                                inline
                                id="workshop-borrow-flashlight"
                                label={cookieName}
                                value={cookie.current === cookie.original ? '' : cookie.current}
                                disabled={disabled}
                                onValueChange={next => onChange(withCookie(state, next === '' || next === cookie.original ? undefined : next))}
                                items={[
                                    {value: '', label: own},
                                    ...[...cookies]
                                        .filter(([path]) => path !== cookie.original)
                                        .map(([path, names]) => ({value: path, label: cookieLabel(names)}))
                                ]}
                            />
                        </PropertyRow>
                    );
                }
                if (!guns) return null;
                const value = state.borrow?.[key],
                    label = t(`workshop.borrow.${key}`);
                return (
                    <PropertyRow
                        key={key}
                        data-borrow={key}
                        {...editorField('borrow:' + key)}
                        label={label}
                        help={key === 'grip' ? t('workshop.borrow.gripNote') : undefined}
                        changed={value !== undefined}
                        original={own}
                        restoreLabel={t('workshop.diff.resetField', {field: label})}
                        restoreDisabled={disabled}
                        onRestore={() => onChange(withoutBorrow(state, key))}
                    >
                        <SelectField
                            inline
                            searchable
                            id={'workshop-borrow-' + key}
                            label={label}
                            value={value === undefined ? '' : String(value)}
                            disabled={disabled}
                            onValueChange={next => choose(key, next)}
                            items={[{value: '', label: own}, ...donorItems(catalog, key, template.id)]}
                        />
                    </PropertyRow>
                );
            })}
        </>
    );
}

/** 手型下拉的一项：手型的类别 · 用这个手型的原版枪。 */
export function handShapeOptions(catalog: WorkshopCatalog, side: HandSide) {
    return gunHandShapes[side].map(row => {
        const names = row.gears.flatMap(id => catalog.templates.find(template => template.id === id)?.name ?? []);
        return {value: row.anim, label: `${t('workshop.handShape.family.' + row.family)} · ${cookieLabel(names)}`};
    });
}

/** 左右手的手型：列出原版枪的手型，选了只换手指的样子，手贴枪的位置不变。 */
export function HandShapeRows({catalog, template, state, disabled, onChange}: Props) {
    if (template.kind !== 'weapon') return null;
    const own = gunOwnHands(state.parts);
    return (
        <>
            {(['left', 'right'] as const).map(side => {
                const label = t('workshop.handShape.' + side),
                    value = state.handShapes?.[side];
                return (
                    <PropertyRow
                        key={side}
                        data-hand-shape={side}
                        {...editorField('handShape:' + side)}
                        label={label}
                        help={t('workshop.handShape.help')}
                        changed={value !== undefined}
                        original={t('workshop.borrow.own')}
                        restoreLabel={t('workshop.diff.resetField', {field: label})}
                        restoreDisabled={disabled}
                        onRestore={() => onChange(withHandShape(state, side, undefined))}
                    >
                        <SelectField
                            inline
                            searchable
                            id={'workshop-hand-shape-' + side}
                            label={label}
                            value={value ?? own[side]}
                            disabled={disabled}
                            onValueChange={next => onChange(withHandShape(state, side, next))}
                            items={handShapeOptions(catalog, side)}
                        />
                    </PropertyRow>
                );
            })}
        </>
    );
}
