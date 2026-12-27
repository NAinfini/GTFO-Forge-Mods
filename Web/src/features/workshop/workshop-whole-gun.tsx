import type {WeaponModelAttachment} from '../../forge/model-assembly.ts';
import {wholeGunAttachment, wholeGunExactPreset, wholeGunPreset, type GunPartPoints, type WholeGun} from '../../forge/equipment/whole-gun.ts';
import type {GunVector} from '../../forge/equipment/gun-hold.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {editorField} from '../../shared/editor/inspector.tsx';
import {PanelSection, PanelWarning} from '../../shared/ui/panel-section.tsx';
import {PropertyRow} from '../../shared/ui/property-row.tsx';
import type {XYZValue} from '../../shared/ui/number-field.tsx';
import {BorrowRows, HandShapeRows} from './workshop-borrow.tsx';
import {Switch} from '../../shared/ui/switch.tsx';
import {POSE_FORMAT, PoseRow} from './workshop-parts.tsx';
import {StatNumber} from './workshop-number.tsx';
import type {WorkshopCatalog, WorkshopState} from './workshop-types.ts';

const zero: GunVector = [0, 0, 0];

/**
 * 顶替整把枪的模型附件的「整把枪」一节：这个模型代替原版枪显示，双手用它自己的 `RightHand` / `LeftHand` 插槽和「借用原版 → 握法」
 * 那一行的预设（缺失的左手由规则推导）；作者只在这里微调手（offset / angle）并给模型自身的事实点（模型自己的坐标，米）。
 * 手指样子是手型两行；枪口、瞄准点、抛壳口与手电可不填（用原版枪的）。
 */
export function WholeGunFields({
    catalog,
    state,
    attachment,
    disabled,
    onChange
}: {
    catalog: WorkshopCatalog;
    state: WorkshopState;
    attachment: WeaponModelAttachment;
    disabled: boolean;
    onChange: (next: WorkshopState) => void;
}) {
    const template = catalog.templates.find(row => row.id === state.templateId);
    if (template?.kind !== 'weapon') return null;
    const preset = wholeGunPreset(state.parts),
        whole = state.wholeGun ?? {};
    const set = (next: WholeGun) => onChange({...state, wholeGun: next});
    const unset = t('workshop.wholeGun.unset');
    const point = (key: 'muzzle' | 'sight' | 'shellEject' | 'flashlight') => {
        const label = t('workshop.wholeGun.' + key),
            value = (whole[key] ?? zero) as XYZValue;
        return (
            <PoseRow
                key={key}
                id={'wholeGun.' + key}
                label={label}
                help={t('workshop.wholeGun.' + key + 'Help')}
                value={value}
                step={0.001}
                changed={whole[key] !== undefined}
                original={unset}
                restoreLabel={t('workshop.transform.resetField', {field: label})}
                disabled={disabled}
                onChange={next => set({...whole, [key]: [...next] as GunVector})}
                onRestore={() => {
                    const {[key]: _old, ...rest} = whole;
                    set(rest as WholeGun);
                }}
            />
        );
    };
    const hand = (side: 'right' | 'left') => {
        const row = whole.adjust?.[side],
            offsetLabel = t('workshop.wholeGun.' + side + 'Offset'),
            angleLabel = t('workshop.wholeGun.' + side + 'Angle');
        const write = (next: {offset?: GunVector; angle?: number}) => {
            const kept = {...(next.offset && next.offset.some(Boolean) ? {offset: next.offset} : {}), ...(next.angle ? {angle: next.angle} : {})};
            const adjust = {...whole.adjust, [side]: kept};
            if (!Object.keys(kept).length) delete adjust[side];
            const {adjust: _old, ...rest} = whole;
            set(Object.keys(adjust).length ? {...rest, adjust} : rest);
        };
        return (
            <>
                <PoseRow
                    id={'wholeGun.' + side + 'Offset'}
                    label={offsetLabel}
                    help={t('workshop.wholeGun.offsetHelp')}
                    value={(row?.offset ?? zero) as XYZValue}
                    step={0.001}
                    changed={!!row?.offset}
                    original={unset}
                    restoreLabel={t('workshop.transform.resetField', {field: offsetLabel})}
                    disabled={disabled}
                    onChange={next => write({...row, offset: [...next] as GunVector})}
                    onRestore={() => write({...row, offset: undefined})}
                />
                <PropertyRow
                    data-pose={'wholeGun.' + side + 'Angle'}
                    label={angleLabel}
                    help={t('workshop.wholeGun.angleHelp')}
                    changed={!!row?.angle}
                    original={unset}
                    restoreLabel={t('workshop.transform.resetField', {field: angleLabel})}
                    restoreDisabled={disabled}
                    onRestore={() => write({...row, angle: undefined})}
                >
                    <StatNumber
                        id={'whole-gun-' + side + '-angle'}
                        aria-label={angleLabel}
                        value={row?.angle ?? 0}
                        step={1}
                        format={POSE_FORMAT}
                        unit="°"
                        disabled={disabled}
                        onValueChange={next => write({...row, angle: next ?? undefined})}
                    />
                </PropertyRow>
            </>
        );
    };
    return (
        <PanelSection
            title={t('workshop.wholeGun.title')}
            help={t('workshop.wholeGun.useHelp')}
            data-whole-gun={attachment.id}
            {...editorField('wholeGun:' + attachment.id)}
        >
            <BorrowRows catalog={catalog} template={template} state={state} disabled={disabled} onChange={onChange} kinds={['grip']} />
            <HandShapeRows catalog={catalog} template={template} state={state} disabled={disabled} onChange={onChange} />
            {!wholeGunExactPreset(state.parts) && <PanelWarning>{t('workshop.wholeGun.noPreset')}</PanelWarning>}
            {point('muzzle')}
            {point('sight')}
            {point('shellEject')}
            {point('flashlight')}
            {hand('right')}
            {hand('left')}
        </PanelSection>
    );
}

/** 顶替一个原版零件（如枪管）的模型上的枪口、左手与瞄准点：不填就还是原版的位置；只有一件模型能设。 */
export function PartPointFields({
    state,
    attachment,
    disabled,
    onChange
}: {
    state: WorkshopState;
    attachment: WeaponModelAttachment;
    disabled: boolean;
    onChange: (next: WorkshopState) => void;
}) {
    const points = state.partPoints?.attachment === attachment.id ? state.partPoints : undefined;
    const write = (key: 'muzzle' | 'leftHand' | 'sight', value: GunVector | undefined) => {
        const {[key]: _old, ...kept} = points ?? {attachment: attachment.id};
        const next: GunPartPoints = {...kept, attachment: attachment.id, ...(value ? {[key]: value} : {})};
        const {partPoints: _gone, ...rest} = state;
        onChange(next.muzzle || next.leftHand || next.sight ? {...rest, partPoints: next} : rest);
    };
    return (
        <PanelSection
            title={t('workshop.partPoints.title')}
            help={t('workshop.partPoints.help')}
            data-part-points={attachment.id}
            {...editorField('partPoints:' + attachment.id)}
        >
            {(['muzzle', 'leftHand', 'sight'] as const).map(key => {
                const label = t('workshop.partPoints.' + key),
                    value = points?.[key];
                return (
                    <PoseRow
                        key={key}
                        id={'partPoints.' + key}
                        label={label}
                        help={t('workshop.partPoints.' + key + 'Help')}
                        value={(value ?? zero) as XYZValue}
                        step={0.001}
                        changed={value !== undefined}
                        original={t('workshop.partPoints.native')}
                        restoreLabel={t('workshop.transform.resetField', {field: label})}
                        disabled={disabled}
                        onChange={next => write(key, [...next] as GunVector)}
                        onRestore={() => write(key, undefined)}
                    />
                );
            })}
        </PanelSection>
    );
}

/** 整把枪下的这件模型是否保留显示、跟着所挂的原版节点动（换弹时动的枪栓、弹匣）；不勾就和原版枪一起隐藏。 */
export function FollowNodeField({
    state,
    attachment,
    disabled,
    onChange
}: {
    state: WorkshopState;
    attachment: WeaponModelAttachment;
    disabled: boolean;
    onChange: (next: WorkshopState) => void;
}) {
    if (attachment.replaces !== undefined || !wholeGunAttachment(state.modelAttachments ?? [])) return null;
    const followers = state.gunFollowers ?? [],
        on = followers.includes(attachment.id),
        label = t('workshop.follow.label');
    const set = (next: boolean) => {
        const rows = next ? [...followers, attachment.id] : followers.filter(id => id !== attachment.id),
            {gunFollowers: _old, ...rest} = state;
        onChange(rows.length ? {...rest, gunFollowers: rows} : rest);
    };
    return (
        <PropertyRow data-follow-node={attachment.id} {...editorField('follow:' + attachment.id)} label={label} help={t('workshop.follow.help')}>
            <Switch inline checked={on} disabled={disabled} onCheckedChange={set} />
        </PropertyRow>
    );
}
