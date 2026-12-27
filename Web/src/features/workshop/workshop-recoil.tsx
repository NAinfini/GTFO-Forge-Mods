/** 原版后坐力：这把枪原版引用的后坐力表逐项可改（力度范围、方向、回正、准星、屏幕震动）。每一项是「操控」一节里的一行，
 *  悬停可单独恢复。只存改过的项；「操控」页的后坐倍率再乘在这些值上，
 *  导出只有一块（`workshop-data.ts` 的 `customRecoil`）。 */
import {PanelWarning} from '../../shared/ui/panel-section.tsx';
import {PropertyRow} from '../../shared/ui/property-row.tsx';
import {t} from '../../shared/i18n/i18n.ts';
import {editorField} from '../../shared/editor/inspector.tsx';
import {weaponField, weaponFieldHelp, weaponUnitText} from '../../forge/equipment/weapon-fields.ts';
import {
    weaponRecoilFields,
    weaponRecoilLabel,
    weaponRecoilValue,
    weaponRecoilValueProblem,
    withRecoilValue,
    type WeaponRecoilField
} from '../../forge/equipment/weapon-recoil-fields.ts';
import {templateRecoil} from '../../forge/equipment/workshop-data.ts';
import type {WorkshopCatalog, WorkshopState, WorkshopTemplate} from './workshop-types.ts';
import {StatNumber, useCommitNumber} from './workshop-number.tsx';
import {formatNumber} from '../../shared/i18n/format.ts';

const number = (value: number | undefined) => (value === undefined ? '—' : formatNumber(value, {useGrouping: false, maximumSignificantDigits: 9}));
const FORMAT: Intl.NumberFormatOptions = {useGrouping: false, maximumSignificantDigits: 9};

/** 这把枪原版引用的后坐力表；不是射击武器或引用不到就是 undefined。与校验用的是同一个查找。 */
export const originalRecoil = (catalog: WorkshopCatalog, template: WorkshopTemplate): Record<string, unknown> | undefined => templateRecoil(catalog, template);

type Props = {catalog: WorkshopCatalog; template: WorkshopTemplate; state: WorkshopState; disabled: boolean; onChange: (next: WorkshopState) => void};

/** 「操控」一节里的后坐力各项：一项一行；不是射击武器或引用不到原版后坐力表就不画。 */
export function RecoilFields({catalog, template, state, disabled, onChange}: Props) {
    const original = originalRecoil(catalog, template);
    if (!original) return null;
    return (
        <>
            {weaponRecoilFields().map(field => (
                <RecoilRow
                    key={field.path}
                    field={field}
                    value={state.recoil?.[field.path]}
                    base={weaponRecoilValue(original, field.path)}
                    disabled={disabled}
                    onCommit={value =>
                        onChange({
                            ...state,
                            recoil: withRecoilValue(state.recoil, field.path, value === weaponRecoilValue(original, field.path) ? undefined : value)
                        })
                    }
                />
            ))}
        </>
    );
}

/** 一项后坐力：失焦或回车提交；清空或改回原版值就去掉这一项。提示与越界问题进问题列表，这里只标出存不下的数。 */
function RecoilRow({
    field,
    value,
    base,
    disabled,
    onCommit
}: {
    field: WeaponRecoilField;
    value: number | undefined;
    base: number | undefined;
    disabled: boolean;
    onCommit: (value: number | undefined) => void;
}) {
    const label = weaponRecoilLabel(field.path),
        writable = weaponField('weapon.Recoil.' + field.path).editor.writable;
    const input = useCommitNumber(value ?? base, onCommit, next => (next === undefined ? undefined : weaponRecoilValueProblem(field, next)));
    return (
        <div data-recoil={field.path} {...editorField('recoil:' + field.path)} className="min-w-0">
            <PropertyRow
                label={label}
                help={weaponFieldHelp(weaponField('weapon.Recoil.' + field.path))}
                changed={value !== undefined}
                original={number(base)}
                restoreLabel={t('workshop.diff.resetField', {field: label})}
                restoreDisabled={disabled || !writable}
                onRestore={() => onCommit(undefined)}
            >
                <StatNumber
                    id={'recoil-' + field.path.replace(/\W+/g, '-')}
                    value={input.value}
                    onValueChange={input.onValueChange}
                    onValueCommitted={input.onValueCommitted}
                    pending={input.pending}
                    refused={input.refused}
                    invalid={!!input.problem}
                    disabled={disabled || !writable}
                    unit={weaponUnitText(weaponField('weapon.Recoil.' + field.path).unit)}
                    format={FORMAT}
                />
            </PropertyRow>
            {input.problem && <PanelWarning tone="danger">{input.problem}</PanelWarning>}
        </div>
    );
}
