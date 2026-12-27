import {graphEnumSets} from '../../../forge/generated/wire.ts';
import {useEffect, useState} from 'react';
import {t} from '../../../shared/i18n/i18n.ts';
import {PropertyGroup, PropertyRow} from '../../../shared/ui/property-row.tsx';
import {SelectField} from '../../../shared/ui/select.tsx';
import {NumberField} from '../../../shared/ui/number-field.tsx';
import {Switch} from '../../../shared/ui/switch.tsx';
import {PanelWarning} from '../../../shared/ui/panel-section.tsx';
import type {MapState} from '../state/map-state.ts';
import {fixedItemName} from '../../../forge/map/map-fixed-placement.ts';
import {carryOnBackDefaults, removeMapCarryOnBack, setMapCarryOnBack, type MapCarryOnBackItem} from '../../../forge/map/map-carry-on-back.ts';
import {errorMessage} from '../../../forge/json.ts';

const keyItems = graphEnumSets.key_code.map(key => ({value: key, label: key.toUpperCase()}));

/** 整关设置：列表里每件大件一个开关，打开才能背；没打开的大件保持游戏原样。 */
export function CarryOnBackPanel({store}: {store: MapState}) {
    const [error, setError] = useState('');
    useEffect(() => {
        if (!store.doc.native) return;
        void store.doc.loadItemCatalog().catch(cause => setError(errorMessage(cause)));
    }, [store, store.doc.rundown, store.doc.itemCatalog]);
    const project = store.doc.project;
    if (!project) return null;
    const update = (setting: MapCarryOnBackItem) => store.change(next => setMapCarryOnBack(next, setting));
    const carried = (store.doc.itemCatalog ?? []).filter(item => item.category === 'carry');
    return (
        <div className="grid w-full min-w-0 gap-2" data-level-section="carry-on-back">
            {error ? <PanelWarning tone="danger">{t('mapInspector.itemCatalogError', {detail: error})}</PanelWarning> : null}
            {carried.map(item => {
                const row = project.carryOnBack?.find(setting => setting.itemId === item.itemId);
                const hold = row?.holdSeconds;
                const toggle = (
                    <PropertyRow label={fixedItemName(item)}>
                        <Switch
                            inline
                            aria-label={fixedItemName(item)}
                            checked={!!row}
                            onCheckedChange={on =>
                                store.change(next => {
                                    if (on) setMapCarryOnBack(next, {itemId: item.itemId, ...carryOnBackDefaults});
                                    else removeMapCarryOnBack(next, item.itemId);
                                })
                            }
                        />
                    </PropertyRow>
                );
                // 没打开的大件只有开关一行；打开后它的按键、速度和按住时间收在它自己的卡片里。
                if (!row)
                    return (
                        <div key={item.itemId} className="min-w-0" data-carry-on-back={item.itemId}>
                            {toggle}
                        </div>
                    );
                return (
                    <PropertyGroup key={item.itemId} data-carry-on-back={item.itemId} head={toggle}>
                        <PropertyRow label={t('mapLevel.carryOnBack.key')}>
                            <SelectField
                                inline
                                searchable
                                label={t('mapLevel.carryOnBack.key')}
                                value={row.key}
                                items={keyItems}
                                onValueChange={key => update({...row, key})}
                            />
                        </PropertyRow>
                        <PropertyRow label={t('mapLevel.carryOnBack.moveSpeed')}>
                            <NumberField
                                inline
                                value={row.moveSpeed * 100}
                                unit="%"
                                min={1}
                                step={5}
                                onValueChange={value => {
                                    if (value !== null) update({...row, moveSpeed: value / 100});
                                }}
                            />
                        </PropertyRow>
                        <PropertyRow label={t('mapLevel.carryOnBack.customHold')}>
                            <Switch
                                inline
                                aria-label={t('mapLevel.carryOnBack.customHold')}
                                checked={hold !== undefined}
                                onCheckedChange={on => {
                                    const next = {...row};
                                    if (on) next.holdSeconds = 1;
                                    else delete next.holdSeconds;
                                    update(next);
                                }}
                            />
                        </PropertyRow>
                        {hold !== undefined ? (
                            <PropertyRow label={t('mapLevel.carryOnBack.holdSeconds')}>
                                <NumberField
                                    inline
                                    value={hold}
                                    unit="s"
                                    min={0}
                                    step={0.5}
                                    onValueChange={value => {
                                        if (value !== null) update({...row, holdSeconds: value});
                                    }}
                                />
                            </PropertyRow>
                        ) : null}
                    </PropertyGroup>
                );
            })}
        </div>
    );
}
