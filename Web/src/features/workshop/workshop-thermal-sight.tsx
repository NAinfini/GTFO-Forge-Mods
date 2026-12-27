/** 瞄具一栏的热成像镜：一个开关和两个颜色。 */
import {t} from '../../shared/i18n/i18n.ts';
import {fromHex, toHex} from '../../forge/lib/color-value.ts';
import {ColorField} from '../../shared/ui/color-field.tsx';
import {PanelSection, PanelWarning} from '../../shared/ui/panel-section.tsx';
import {PropertyRow} from '../../shared/ui/property-row.tsx';
import {Switch} from '../../shared/ui/switch.tsx';
import {weaponField, weaponFieldHelp, weaponFieldText} from '../../forge/equipment/weapon-fields.ts';
import {thermalSightDefaults, thermalSightFits, type ThermalSightValues} from '../../forge/equipment/weapon-thermal-sight.ts';
import type {WorkshopState} from './workshop-types.ts';

const field = (path: string) => weaponField('weapon.forge.thermalSight.' + path);

export function ThermalSightFields({state, disabled, onChange}: {state: WorkshopState; disabled: boolean; onChange: (next: WorkshopState) => void}) {
    const value = state.thermalSight;
    const write = (next: ThermalSightValues) => onChange({...state, thermalSight: next});
    const color = (path: 'HighColor' | 'LowColor') => {
        const label = weaponFieldText(field(path));
        return (
            <PropertyRow key={path} label={label} help={weaponFieldHelp(field(path))}>
                <ColorField
                    label={label}
                    hdr={false}
                    disabled={disabled}
                    value={[...fromHex(value?.[path] ?? thermalSightDefaults[path])]}
                    edited={!!value?.[path]}
                    valid={() => true}
                    onCommit={next => write({Enabled: true, ...value, [path]: toHex(next).toUpperCase()})}
                />
            </PropertyRow>
        );
    };
    return (
        <PanelSection title={weaponFieldText(field('Enabled'))} data-thermal-sight="">
            <PropertyRow label={weaponFieldText(field('Enabled'))} help={weaponFieldHelp(field('Enabled'))}>
                <Switch
                    inline
                    checked={!!value?.Enabled}
                    disabled={disabled}
                    onCheckedChange={Enabled => {
                        const {thermalSight: _, ...rest} = state;
                        onChange(Enabled ? {...state, thermalSight: {...value, Enabled: true}} : rest);
                    }}
                />
            </PropertyRow>
            {value?.Enabled && color('HighColor')}
            {value?.Enabled && color('LowColor')}
            {value?.Enabled && !thermalSightFits(state.parts.sight) && (
                <PanelWarning tone="info" data-thermal-sight-warning="">
                    {t('workshop.thermalSight.wrongSight')}
                </PanelWarning>
            )}
        </PanelSection>
    );
}
