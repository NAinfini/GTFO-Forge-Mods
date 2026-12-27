import {useState} from 'react';
import {Plus} from 'lucide-react';
import {identityModelTransform} from '../../forge/composed-model.ts';
import type {ModelAttachmentSource, WeaponModelAttachment} from '../../forge/model-assembly.ts';
import {gearPartComponentName} from '../../forge/equipment/gear-part-transforms.ts';
import {editorField} from '../../shared/editor/inspector.tsx';
import {t} from '../../shared/i18n/i18n.ts';
import {IconButton} from '../../shared/ui/button.tsx';
import {PanelSection} from '../../shared/ui/panel-section.tsx';
import {PropertyRow} from '../../shared/ui/property-row.tsx';
import {SelectField} from '../../shared/ui/select.tsx';
import {AttachmentTransformFields, ReplacesField, RigidHostPathFields} from '../../shared/editor/model-attachment-fields.tsx';
import {ModelLookFields} from '../../shared/editor/model-appearance-fields.tsx';
import {ModelSourcePicker} from '../../shared/editor/model-source-picker.tsx';
import {partFor, slotLabel} from './workshop-parts.tsx';
import {FollowNodeField, PartPointFields, WholeGunFields} from './workshop-whole-gun.tsx';
import {isConsumableProject, type EquipmentProject} from '../../forge/equipment/workshop-data.ts';
import type {WorkshopCatalog, WorkshopSlot, WorkshopState} from './workshop-types.ts';

/** 零件事实点与跟随节点只留还说得通的：模型还在、还顶替零件；跟随的模型还不顶替东西，且还有整把枪。 */
function withGunPointsKept<T extends EquipmentProject>(state: T): T {
    if (isConsumableProject(state)) return state;
    const rows = state.modelAttachments ?? [],
        {partPoints, gunFollowers, ...rest} = state;
    const followers = rows.some(row => row.replaces === 'BaseItem')
        ? gunFollowers?.filter(id => rows.some(row => row.id === id && row.replaces === undefined))
        : undefined;
    const keepPoints = partPoints && rows.some(row => row.id === partPoints.attachment && row.replaces !== undefined && row.replaces !== 'BaseItem');
    return {...rest, ...(keepPoints ? {partPoints} : {}), ...(followers?.length ? {gunFollowers: followers} : {})} as unknown as T;
}

export function withWeaponModelAttachment<T extends EquipmentProject>(
    state: T,
    id: string,
    change: (value: WeaponModelAttachment) => WeaponModelAttachment | null
): T {
    const rows = (state.modelAttachments ?? []).flatMap(value => {
        if (value.id !== id) return [value];
        const next = change(value);
        return next ? [next] : [];
    });
    const {modelAttachments: _old, ...rest} = state;
    // 没有模型顶替整把枪了，整枪设置跟着走。
    const whole = rest as {wholeGun?: unknown};
    if (!rows.some(row => row.replaces === 'BaseItem')) delete whole.wholeGun;
    return withGunPointsKept((rows.length ? {...rest, modelAttachments: rows} : rest) as T);
}

/**
 * 这件模型顶替原版枪的哪个部件（部件槽位名；`BaseItem` 是整把枪；null 不顶替）：模型挂到那个部件上，原来顶替它的模型让出来。
 * 没有模型顶替整把枪时整枪设置去掉（手仍按模型自己的插槽和持枪预设）。
 */
export function withReplacedPart(state: WorkshopState, id: string, part: string | null): WorkshopState {
    const rows = (state.modelAttachments ?? []).map((row): WeaponModelAttachment => {
        if (row.id !== id && (!part || row.replaces !== part)) return row;
        const {replaces: _old, ...rest} = row;
        return row.id === id && part ? {...rest, replaces: part, host: {kind: 'weapon' as const, part, childPath: []}} : rest;
    });
    const {wholeGun, ...rest} = state;
    return withGunPointsKept({...rest, modelAttachments: rows, ...(wholeGun && rows.some(row => row.replaces === 'BaseItem') ? {wholeGun} : {})});
}

export function addWeaponModelAttachment<T extends EquipmentProject>(state: T, source: ModelAttachmentSource, id = 'model:' + crypto.randomUUID()): T {
    const value: WeaponModelAttachment = {
        id,
        host: {kind: 'weapon', part: 'BaseItem', childPath: []},
        source: structuredClone(source),
        transform: structuredClone(identityModelTransform)
    };
    return {...state, modelAttachments: [...(state.modelAttachments ?? []), value]};
}

function weaponModelHosts(catalog: WorkshopCatalog, state: EquipmentProject, slots: readonly WorkshopSlot[]) {
    return [
        {value: 'BaseItem', label: t('workshop.modelAttachment.weaponRoot')},
        ...(isConsumableProject(state)
            ? []
            : slots.flatMap(slot => {
                  const installed = partFor(catalog, state.parts[slot.key]);
                  return installed && !installed.empty ? [{value: gearPartComponentName(slot.component), label: slotLabel(slot)}] : [];
              }))
    ];
}

/** 选中的一件模型附件：挂在哪个部件上、部件里的子路径、位置旋转缩放（删除在检查器抬头的 ⋯ 里）。 */
export function ModelAttachmentFields<T extends EquipmentProject>({
    catalog,
    state,
    slots,
    attachment,
    disabled,
    onChange
}: {
    catalog: WorkshopCatalog;
    state: T;
    slots: readonly WorkshopSlot[];
    attachment: WeaponModelAttachment;
    disabled: boolean;
    onChange: (next: T) => void;
}) {
    const hosts = weaponModelHosts(catalog, state, slots);
    const update = (change: (value: WeaponModelAttachment) => WeaponModelAttachment | null) =>
        onChange(withWeaponModelAttachment(state, attachment.id, change));
    const current = hosts.some(host => host.value === attachment.host.part)
        ? hosts
        : [...hosts, {value: attachment.host.part, label: t('workshop.modelAttachment.missingHost'), disabled: true}];
    const hostSlot = slots.find(slot => gearPartComponentName(slot.component) === attachment.host.part),
        hostModel = !isConsumableProject(state) && hostSlot ? partFor(catalog, state.parts[hostSlot.key])?.model : null;
    const setLook = (appearance: WeaponModelAttachment['appearance']) =>
        update(value => {
            const {appearance: _old, ...rest} = value;
            return appearance ? {...rest, appearance} : rest;
        });
    // 顶替部件的模型挂在它顶替的部件上（整把枪挂在根上），挂在哪里那两行就不出现。
    const weapon = !isConsumableProject(state),
        replacing = weapon && attachment.replaces !== undefined;
    const replaceItems = [{value: 'BaseItem', label: t('workshop.modelAttachment.wholeGun')}, ...hosts.filter(host => host.value !== 'BaseItem')];
    return (
        <>
            <PanelSection data-model-attachment={attachment.id} {...editorField('modelAttachment:' + attachment.id)}>
                {weapon && (
                    <ReplacesField
                        value={attachment.replaces}
                        parts={replaceItems}
                        fieldId={'modelAttachment:' + attachment.id + '.replaces'}
                        onChange={part => onChange(withReplacedPart(state as WorkshopState, attachment.id, part) as T)}
                    />
                )}
                {weapon && !replacing && (
                    <PropertyRow label={t('workshop.modelAttachment.host')} help={t('workshop.modelAttachment.weaponHostHelp')}>
                        <SelectField
                            inline
                            label={t('workshop.modelAttachment.host')}
                            value={attachment.host.part}
                            items={current}
                            disabled={disabled}
                            onValueChange={part => update(value => ({...value, host: {kind: 'weapon', part, childPath: []}}))}
                        />
                    </PropertyRow>
                )}
                {!replacing && (
                    <RigidHostPathFields
                        path={attachment.host.childPath}
                        indices={attachment.host.childIndices}
                        model={hostModel}
                        disabled={disabled}
                        onChange={(childPath, childIndices) =>
                            update(value => {
                                const {childIndices: _old, ...host} = value.host;
                                return {...value, host: {...host, childPath, ...(childIndices ? {childIndices} : {})}};
                            })
                        }
                    />
                )}
                <AttachmentTransformFields
                    transform={attachment.transform}
                    disabled={disabled}
                    onChange={transform => update(value => ({...value, transform}))}
                />
                {weapon && <FollowNodeField state={state} attachment={attachment} disabled={disabled} onChange={next => onChange(next as T)} />}
            </PanelSection>
            {weapon && attachment.replaces === 'BaseItem' && (
                <WholeGunFields catalog={catalog} state={state} attachment={attachment} disabled={disabled} onChange={next => onChange(next as T)} />
            )}
            {weapon && replacing && attachment.replaces !== 'BaseItem' && (
                <PartPointFields state={state} attachment={attachment} disabled={disabled} onChange={next => onChange(next as T)} />
            )}
            <PanelSection title={t('modelWorkshop.look')} help={t('modelWorkshop.lookHelp')}>
                <ModelLookFields
                    look={attachment.appearance}
                    onChange={setLook}
                    restoreLabel={field => t('modelWorkshop.restoreLook', {field})}
                    fieldId={id => editorField('modelAttachment:' + attachment.id + '.look.' + id)}
                />
            </PanelSection>
        </>
    );
}

/** 来源是原版模型还是组合模型：大纲行与抬头写同一个词。 */
export const modelAttachmentKindLabel = (attachment: WeaponModelAttachment) =>
    t(attachment.source.kind === 'composed' ? 'workshop.modelAttachment.composed' : 'workshop.modelAttachment.vanilla');

/** 大纲「模型附件」组标题上的「＋」：打开模型库选一件，交给 onChoose 加上。 */
export function AddModelAttachment({disabled, label, onChoose}: {disabled: boolean; label: string; onChoose: (source: ModelAttachmentSource) => void}) {
    const [picking, setPicking] = useState(false);
    return (
        <>
            <IconButton size="icon-sm" label={label} icon={<Plus />} disabled={disabled} data-action="add-model-attachment" onClick={() => setPicking(true)} />
            <ModelSourcePicker open={picking} onOpenChange={setPicking} title={t('workshop.modelAttachment.chooseWeapon')} onChoose={onChoose} />
        </>
    );
}
