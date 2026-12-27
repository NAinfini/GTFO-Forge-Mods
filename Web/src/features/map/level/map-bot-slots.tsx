import {useEffect, useState} from 'react';
import {t} from '../../../shared/i18n/i18n.ts';
import {PropertyGroup, PropertyRow} from '../../../shared/ui/property-row.tsx';
import {SelectField} from '../../../shared/ui/select.tsx';
import {PanelWarning} from '../../../shared/ui/panel-section.tsx';
import {Button} from '../../../shared/ui/button.tsx';
import type {MapState} from '../state/map-state.ts';
import {loadRundownEquipmentCatalog} from '../../../shared/storage/rundown-equipment.ts';
import {officialGearCatalog} from '../../../forge/map/rundown-official-equipment.ts';
import type {WorkshopCatalog} from '../../../forge/equipment/workshop-data.ts';
import {botLoadoutSlots, nativeBotSlotIndices, removeMapBotSlot, setMapBotSlot, type MapBotSlot} from '../../../forge/map/map-bot-slots.ts';
import {errorMessage} from '../../../forge/json.ts';

/** Whole-level settings. Omitted choices retain the native lobby values. */
export function BotSlotsPanel({store}: {store: MapState}) {
    const [catalog, setCatalog] = useState<WorkshopCatalog | null>(null),
        [error, setError] = useState(''),
        [attempt, setAttempt] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        void loadRundownEquipmentCatalog(controller.signal)
            .then(value => {
                if (!controller.signal.aborted) setCatalog(value);
            })
            .catch(cause => {
                if (!controller.signal.aborted) setError(errorMessage(cause));
            });
        return () => controller.abort();
    }, [attempt]);
    const project = store.doc.project;
    if (!project) return null;
    const gears = catalog ? officialGearCatalog(catalog) : [];
    const update = (setting: MapBotSlot) => store.change(next => setMapBotSlot(next, setting));
    const unchanged = t('mapLevel.botSlotsKeep');
    // 标题与说明在弹窗标题上，正文只有各队员位置。
    return (
        <div className="grid w-full min-w-0 gap-2" data-level-section="bot-slots">
            {error ? (
                <>
                    <PanelWarning tone="danger">{t('mapLevel.botSlotsCatalogMissing') + ' ' + error}</PanelWarning>
                    <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                            setError('');
                            setAttempt(value => value + 1);
                        }}
                    >
                        {t('mapLevel.botSlotsRetry')}
                    </Button>
                </>
            ) : null}
            {nativeBotSlotIndices.map(slot => {
                const row = project.botSlots?.find(setting => setting.slot === slot);
                const label = t('mapLevel.botSlotsPosition', {number: slot + 1});
                return (
                    <PropertyGroup
                        key={slot}
                        data-bot-slot={slot}
                        head={
                            <PropertyRow label={label}>
                                <SelectField
                                    inline
                                    label={label}
                                    value={row ? (row.bot ? 'bot' : 'disabled') : 'keep'}
                                    items={[
                                        {value: 'keep', label: unchanged},
                                        {value: 'bot', label: t('mapLevel.botSlotsBot')},
                                        {value: 'disabled', label: t('mapLevel.botSlotsDisabled')}
                                    ]}
                                    onValueChange={value =>
                                        value === 'keep'
                                            ? store.change(next => removeMapBotSlot(next, slot))
                                            : update(value === 'bot' ? {slot, bot: true} : {slot, bot: false})
                                    }
                                />
                            </PropertyRow>
                        }
                    >
                        {row?.bot ? (
                            <>
                                <PropertyRow label={t('mapLevel.botSlotsCharacter')}>
                                    <SelectField
                                        inline
                                        label={t('mapLevel.botSlotsCharacter')}
                                        value={row.character === undefined ? 'keep' : String(row.character)}
                                        items={[
                                            {value: 'keep', label: unchanged},
                                            ...nativeBotSlotIndices.map(index => ({
                                                value: String(index),
                                                label: t('mapLevel.botSlotsCharacterNumber', {number: index + 1})
                                            }))
                                        ]}
                                        onValueChange={value => {
                                            const next = {...row};
                                            if (value === 'keep') delete next.character;
                                            else next.character = Number(value);
                                            update(next);
                                        }}
                                    />
                                </PropertyRow>
                                {botLoadoutSlots.map(gearSlot => {
                                    const title = t('mapLevel.botSlotsGear.' + gearSlot),
                                        selected = row.loadout?.[gearSlot];
                                    const choices = gears.filter(gear => gear.slot === gearSlot).map(gear => ({value: String(gear.id), label: gear.name}));
                                    if (selected !== undefined && !choices.some(choice => choice.value === String(selected)))
                                        choices.push({value: String(selected), label: t('mapLevel.botSlotsMissingGear', {id: selected})});
                                    return (
                                        <PropertyRow key={gearSlot} label={title} data-bot-loadout={gearSlot}>
                                            <SelectField
                                                inline
                                                searchable
                                                disabled={!catalog}
                                                label={title}
                                                value={selected === undefined ? 'keep' : String(selected)}
                                                items={[{value: 'keep', label: unchanged}, ...choices]}
                                                onValueChange={value => {
                                                    const loadout = {...row.loadout};
                                                    if (value === 'keep') delete loadout[gearSlot];
                                                    else loadout[gearSlot] = Number(value);
                                                    const next = {...row};
                                                    if (Object.keys(loadout).length) next.loadout = loadout;
                                                    else delete next.loadout;
                                                    update(next);
                                                }}
                                            />
                                        </PropertyRow>
                                    );
                                })}
                            </>
                        ) : null}
                    </PropertyGroup>
                );
            })}
        </div>
    );
}
