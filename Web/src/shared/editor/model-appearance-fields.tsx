import {useState, type ReactNode} from 'react';
import {modelSlotLook, type ModelPartAppearance, type ModelSurfaceLook} from '../../forge/composed-model.ts';
import {t} from '../i18n/i18n.ts';
import {ColorField} from '../ui/color-field.tsx';
import {NumberField} from '../ui/number-field.tsx';
import {PropertyRow} from '../ui/property-row.tsx';
import {SelectField} from '../ui/select.tsx';
import {Switch} from '../ui/switch.tsx';

type Rgb = [number, number, number];
type Row = 'tint' | 'glowColor' | 'glowBrightness' | 'invisible';
const WHITE: Rgb = [1, 1, 1];
const NUMBER_FORMAT: Intl.NumberFormatOptions = {maximumFractionDigits: 3, useGrouping: false};
// A channel is any finite number from 0 up: the game reads a float colour (ForgeEngine `NativeModelContracts.Colour` refuses only negatives), so above 1 is a brighter HDR colour.
const validColor = (value: number[]) => value.length >= 3 && value.slice(0, 3).every(channel => Number.isFinite(channel) && channel >= 0);

/** 把写下来的三项收成最简：什么都没有就是没写（回到原版或沿用上一级）。 */
function compactSurface(look: ModelSurfaceLook): ModelSurfaceLook {
    const next: ModelSurfaceLook = {};
    if (look.tint) next.tint = [...look.tint];
    if (look.glow) next.glow = {color: [...look.glow.color], brightness: look.glow.brightness};
    if (look.invisible !== undefined) next.invisible = look.invisible;
    return next;
}

/** 把一件的外观（含各材质槽）收成最简；没写的槽去掉，全空就是 `undefined`。 */
function compactModelLook(look: ModelPartAppearance): ModelPartAppearance | undefined {
    const next: ModelPartAppearance = compactSurface(look);
    const slots = (look.slots ?? [])
        .map(slot => ({index: slot.index, ...compactSurface(slot)}))
        .filter(slot => Object.keys(slot).length > 1)
        .sort((a, b) => a.index - b.index);
    if (slots.length) next.slots = slots;
    return Object.keys(next).length ? next : undefined;
}

/**
 * 一个对象（零件、放置的模型、敌人的一个部位）的颜色、发光与隐形：四个工坊共用这一个面板，直接在侧边栏里改。
 * 没有自己的值时控件里显示 `inherited`（上一级的外观，例如整把枪、整只敌人）的值，行上不带改动标记；
 * 自己设过的行带改动标记，行上的还原按钮把它交还给上一级。隐形只有开关两态：开着不画身体，影子照样投、照样受击。
 * `slots` 是这一件的材质槽数：给了就多一行「材质槽」，选中某个槽时下面几行只改这个槽，没写的项沿用整件。
 * 发光的颜色与亮度是一对，写下其中一项另一项取当前显示的值；还原发光两行都回到沿用。
 */
export function ModelLookFields({
    look,
    inherited,
    onChange,
    restoreLabel,
    fieldId,
    whole,
    slots
}: {
    look: ModelPartAppearance | undefined;
    inherited?: ModelSurfaceLook;
    onChange: (next: ModelPartAppearance | undefined) => void;
    restoreLabel: (field: string) => string;
    /** `editorField` 的 id 后缀，问题列表按它定位到这一行。 */
    fieldId?: (row: Row) => Record<string, string>;
    /** 整只敌人：颜色与隐形（整只没有自己的发光，它的发光是默认发光色；整只隐形是连肉瘤都只剩影子，挂件照画）。 */
    whole?: boolean;
    /** 这一件的材质槽数（原版零件的 `selection.materialSlots`、导入模型的描述符材质数）；没有或只有一个槽时不显示槽选择。 */
    slots?: number;
}) {
    const [chosen, setChosen] = useState(-1);
    const slot = slots !== undefined && chosen < slots ? chosen : -1;
    const {slots: _slots, ...wholeLook} = look ?? {};
    // 选中一个槽时：这一槽自己的项是「自己的」，整件（及上一级）的值是「沿用」。
    const own: ModelSurfaceLook | undefined = slot < 0 ? wholeLook : look?.slots?.find(row => row.index === slot);
    const base: ModelSurfaceLook | undefined = slot < 0 ? inherited : {...inherited, ...modelSlotLook(wholeLook, slot)};
    const ownTint = own?.tint,
        ownGlow = own?.glow;
    const tint: Rgb | undefined = ownTint ?? base?.tint;
    const glowColor: Rgb = ownGlow?.color ?? base?.glow?.color ?? WHITE,
        glowLevel = ownGlow?.brightness ?? base?.glow?.brightness ?? 0;
    const commit = (next: ModelSurfaceLook) => {
        if (slot < 0) {
            onChange(compactModelLook({...next, ...(look?.slots ? {slots: look.slots} : {})}));
            return;
        }
        const rows = (look?.slots ?? []).filter(row => row.index !== slot);
        onChange(compactModelLook({...wholeLook, slots: [...rows, {index: slot, ...next}]}));
    };
    const write = (patch: ModelSurfaceLook) => commit({...own, ...patch});
    const drop = (key: 'tint' | 'glow' | 'invisible') => {
        const {[key]: _removed, ...rest} = own ?? {};
        commit(rest);
    };
    const tintLabel = t('modelWorkshop.tint'),
        colorLabel = t('modelWorkshop.glowColor'),
        levelLabel = t('modelWorkshop.glowBrightness');
    const row = (id: Row, label: string, isOwn: boolean, restore: () => void, control: ReactNode, help?: string) => (
        <PropertyRow
            key={id}
            label={label}
            help={help}
            width="wide"
            changed={isOwn}
            restoreLabel={restoreLabel(label)}
            onRestore={restore}
            data-look-row={id}
            data-look-source={isOwn ? 'own' : 'inherited'}
            {...fieldId?.(id)}
        >
            {control}
        </PropertyRow>
    );
    const slotLabel = t('modelWorkshop.materialSlot');
    const slotRow =
        slots !== undefined && slots > 1 ? (
            <PropertyRow key="slot" label={slotLabel} width="wide" data-look-row="slot">
                <SelectField
                    inline
                    label={slotLabel}
                    value={String(slot)}
                    onValueChange={value => setChosen(Number(value))}
                    items={[
                        {value: '-1', label: t('modelWorkshop.materialSlotWhole')},
                        ...Array.from({length: slots}, (_, index) => ({value: String(index), label: t('modelWorkshop.materialSlotN', {n: index + 1})}))
                    ]}
                />
            </PropertyRow>
        ) : null;
    const tintRow = row(
        'tint',
        tintLabel,
        !!ownTint,
        () => drop('tint'),
        <ColorField
            label={tintLabel}
            value={tint ? [...tint] : undefined}
            edited={!!ownTint}
            valid={validColor}
            onCommit={next => write({tint: [next[0]!, next[1]!, next[2]!]})}
        />
    );
    const invisibleLabel = t('modelWorkshop.invisible');
    const invisibleRow = row(
        'invisible',
        invisibleLabel,
        own?.invisible !== undefined,
        () => drop('invisible'),
        <Switch inline checked={(own?.invisible ?? base?.invisible) === true} onCheckedChange={on => write({invisible: on})} />,
        t('modelWorkshop.invisibleHelp')
    );
    if (whole)
        return (
            <>
                {tintRow}
                {invisibleRow}
            </>
        );
    return (
        <>
            {slotRow}
            {tintRow}
            {row(
                'glowColor',
                colorLabel,
                !!ownGlow,
                () => drop('glow'),
                <ColorField
                    label={colorLabel}
                    value={[...glowColor]}
                    edited={!!ownGlow}
                    hdr={false}
                    valid={validColor}
                    onCommit={next => write({glow: {color: [next[0]!, next[1]!, next[2]!], brightness: (ownGlow?.brightness ?? glowLevel) || 1}})}
                />
            )}
            {row(
                'glowBrightness',
                levelLabel,
                !!ownGlow,
                () => drop('glow'),
                <NumberField
                    inline
                    value={glowLevel}
                    min={0}
                    step={0.1}
                    smallStep={0.01}
                    largeStep={1}
                    unit="×"
                    format={NUMBER_FORMAT}
                    onValueChange={next => {
                        if (next !== null && Number.isFinite(next)) write({glow: {color: glowColor, brightness: next}});
                    }}
                />
            )}
            {invisibleRow}
        </>
    );
}
