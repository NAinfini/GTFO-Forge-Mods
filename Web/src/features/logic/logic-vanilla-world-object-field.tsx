import {useContext, useEffect, useState} from 'react';
import {HostLevelContext} from './logic-address-field.tsx';
import {savedLevels, vanillaTriggerChoices} from './logic-vanilla-world-objects.ts';
import {mapObjectReferenceKey} from '../../forge/map-object-address.ts';
import type {MapProject} from '../../forge/map/map-types.ts';
import type {VanillaWorldObjectKind} from '../../forge/map/map-vanilla-world-objects.ts';
import {SelectField} from '../../shared/ui/select.tsx';
import {PanelWarning} from '../../shared/ui/panel-section.tsx';
import {FieldRow} from './logic-structured-fields.tsx';
import {t} from '../../shared/i18n/i18n.ts';
import type {MenuAction} from '../../shared/ui/menu.tsx';

export function VanillaWorldObjectField({
    kind,
    value,
    label,
    disabled,
    onChange,
    onError,
    help,
    menu = []
}: {
    kind: VanillaWorldObjectKind;
    value: unknown;
    label: string;
    disabled: boolean;
    onChange: (value: string | undefined, project?: MapProject) => void;
    onError: (error: unknown) => void;
    help?: string;
    menu?: readonly MenuAction[];
}) {
    const host = useContext(HostLevelContext),
        [levels, setLevels] = useState<MapProject[]>([]);
    useEffect(() => {
        if (host) return;
        let live = true;
        savedLevels().then(
            found => {
                if (live) setLevels(found);
            },
            error => {
                if (live) onError(error);
            }
        );
        return () => {
            live = false;
        };
    }, [host, onError]);
    const options = vanillaTriggerChoices(kind, levels, host);
    const selected = typeof value === 'string' ? options.find(row => mapObjectReferenceKey(row.value) === mapObjectReferenceKey(value)) : undefined;
    const missing = value !== undefined && value !== '' && !selected;
    return (
        <>
            <FieldRow label={label} help={help} menu={menu}>
                <SelectField
                    inline
                    label={label}
                    disabled={disabled}
                    value={selected?.value ?? (missing ? 'missing' : '')}
                    onValueChange={value =>
                        onChange(value === '' ? undefined : value, options.find(row => row.value === value)?.project ?? selected?.project ?? host ?? undefined)
                    }
                    items={[
                        {value: '', label: t('logic.vanillaTrigger.none')},
                        ...options,
                        ...(missing ? [{value: 'missing', label: t('logic.vanillaTrigger.unavailable'), disabled: true}] : [])
                    ]}
                />
            </FieldRow>
            {missing && <PanelWarning tone="danger">{t('logic.vanillaTrigger.missing')}</PanelWarning>}
            {!options.length && <PanelWarning>{t('logic.vanillaTrigger.noneInLevel')}</PanelWarning>}
        </>
    );
}
