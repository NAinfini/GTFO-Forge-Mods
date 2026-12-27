import {weaponField, weaponFieldText, weaponFieldHelp} from '../../forge/equipment/weapon-fields.ts';
import {SelectField, type SelectItem} from '../../shared/ui/select.tsx';
import {type XYZValue} from '../../shared/ui/number-field.tsx';
import {PanelSection} from '../../shared/ui/panel-section.tsx';
import {PropertyRow} from '../../shared/ui/property-row.tsx';
import {t} from '../../shared/i18n/i18n.ts';
import {readGearPartExtraPose} from '../../forge/equipment/gear-part-transforms.ts';
import type {WorkshopExtraPart} from '../../forge/equipment/workshop-data.ts';
import {partFor, poseDefaults, PoseRows, slotLabel} from './workshop-parts.tsx';
import type {WorkshopCatalog, WorkshopSlot, WorkshopState} from './workshop-types.ts';

/** 改一件新加部件；返回 null 就删掉它。列表空了连字段一起删，工程里不留空数组。 */
export function withExtraPart(state: WorkshopState, id: string, change: (extra: WorkshopExtraPart) => WorkshopExtraPart | null): WorkshopState {
    const list = (state.extraParts ?? []).flatMap(extra => {
        if (extra.id !== id) return [extra];
        const next = change(extra);
        return next ? [next] : [];
    });
    const {extraParts: _extraParts, ...rest} = state;
    return list.length ? {...rest, extraParts: list} : rest;
}

/** 这件新加部件是否被挪过（姿态不是单位姿态）。 */
export function extraPosed(extra: WorkshopExtraPart) {
    const {pose} = readGearPartExtraPose(extra, extra.id);
    return pose.localPosition.some(value => value !== 0) || pose.localEulerAngles.some(value => value !== 0) || pose.localScale.some(value => value !== 1);
}

interface PanelProps {
    catalog: WorkshopCatalog;
    state: WorkshopState;
    slots: readonly WorkshopSlot[];
    extra: WorkshopExtraPart;
    index: number;
    disabled: boolean;
    onChange: (next: WorkshopState) => void;
}

/** 新加部件挂在哪：装备根，或这件装备装着的某个部件（跟着那个部件的位置和朝向走）。 */
export function ExtraParentRow({catalog, state, slots, extra, disabled, onChange}: Omit<PanelProps, 'index'>) {
    const parentField = weaponField('weapon.forge.gearPartCustomization.Block.ParentType');
    const parents: SelectItem[] = [
        {value: 'root', label: t('workshop.extra.parentRoot')},
        ...slots.flatMap(slot => {
            const installed = partFor(catalog, state.parts[slot.key]);
            return (installed && !installed.empty) || slot.component === extra.parent
                ? [{value: String(slot.component), label: slotLabel(slot), disabled: !installed || installed.empty}]
                : [];
        })
    ];
    return (
        <PropertyRow label={weaponFieldText(parentField)} help={weaponFieldHelp(weaponField('weapon.forge.gearPartCustomization.Block.AddedParts'))}>
            <SelectField
                inline
                id="extra-parent"
                name="extraParent"
                label={weaponFieldText(parentField)}
                items={parents}
                disabled={disabled || !parentField.editor.writable}
                value={extra.parent === null ? 'root' : String(extra.parent)}
                onValueChange={value => onChange(withExtraPart(state, extra.id, current => ({...current, parent: value === 'root' ? null : Number(value)})))}
            />
        </PropertyRow>
    );
}

/** 新加部件的「位置与朝向」：三行是它在父节点下的本地绝对值，模组按同一组数写；视口里的把手改的也是这三行。 */
export function ExtraPoseFields({state, extra, index, disabled, onChange}: Omit<PanelProps, 'catalog' | 'slots'>) {
    const {pose} = readGearPartExtraPose(extra, extra.id);
    return (
        <PanelSection title={t('workshop.transform.title')} help={t('workshop.extra.poseHelp')} id={'transform-extra-' + extra.id} data-extra-index={index}>
            <PoseRows
                disabled={disabled}
                value={key => pose[key]}
                original={key => t('workshop.extra.defaultPose', {value: poseDefaults()[key].join(' / ')})}
                restoreLabel={field => t('workshop.extra.resetField', {field})}
                onChange={(key, next) =>
                    onChange(withExtraPart(state, extra.id, current => ({...current, [key]: next ?? ([...poseDefaults()[key]] as XYZValue)})))
                }
            />
        </PanelSection>
    );
}
