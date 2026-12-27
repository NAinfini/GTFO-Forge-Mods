import {useEffect, useState} from 'react';
import {onWorkshopSaved} from '../../../shared/lib/workshop-change.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {SummaryRow, PanelWarning} from '../../../shared/ui/panel-section.tsx';
import {openDialog} from '../../../shared/ui/dialog-host.tsx';
import {equipmentReferenceKey, type RundownEquipmentReference} from '../../../forge/rundown-equipment-reference.ts';
import {bindMapFixedItemReference, mapFixedItemConsumable, mapFixedItemEquipmentName, type MapConsumable} from '../../../forge/map/map-consumables.ts';
import type {MapFixedItem, MapRoom} from '../../../forge/map/map-types.ts';
import type {MapState} from '../state/map-state.ts';
import {ListDetail, ListDetailDialog, ListDetailEmpty, ListDetailPane, listDetailDialogClass} from './map-list-detail.tsx';
import {fixedItemEquipmentField} from '../review/map-repair-target.ts';
import {errorMessage} from '../../../forge/json.ts';

/** The author chooses a concrete library document. Names and native item numbers are never identities. */
export function FixedItemSource({store, room, item}: {store: MapState; room: MapRoom; item: Extract<MapFixedItem, {kind: 'item'}>}) {
    const [busy, setBusy] = useState(false),
        [error, setError] = useState('');
    const source = mapFixedItemConsumable(item, store.doc.consumables);
    useEffect(
        () =>
            onWorkshopSaved(() => {
                void store.doc.reloadItemCatalog().catch(reason => setError(errorMessage(reason)));
            }),
        [store]
    );
    const choose = async () => {
        if (busy) return;
        setBusy(true);
        setError('');
        const documentId = store.doc.documentId,
            expeditionId = store.doc.expeditionId;
        const current = () => !store.closed && store.doc.documentId === documentId && store.doc.expeditionId === expeditionId;
        try {
            await store.doc.reloadItemCatalog();
            if (!current()) return;
            const choices = store.doc.consumables.filter(row => JSON.parse(row.item.reference.documentKey)[0] === null);
            const selected = await openDialog<RundownEquipmentReference | null>(
                store.signal,
                finish => <FixedItemSourceDialog choices={choices} initial={item.reference} finish={finish} />,
                {size: 'lg', className: listDetailDialogClass}
            );
            if (!selected || !current()) return;
            await store.doc.reloadItemCatalog();
            if (!current() || !store.doc.drafts.commitAll().ok) return;
            store.editRundown(rundown =>
                bindMapFixedItemReference(
                    rundown,
                    expeditionId!,
                    room.id,
                    item.id,
                    selected,
                    store.doc.consumables.map(row => row.item)
                )
            );
        } catch (reason) {
            if (current()) setError(errorMessage(reason));
        } finally {
            setBusy(false);
        }
    };
    return (
        <>
            <SummaryRow
                data-editor-field={fixedItemEquipmentField}
                data-fixed-item-source=""
                data-fixed-item-equipment-reference={item.reference ? equipmentReferenceKey(item.reference) : ''}
                label={t('mapInspector.itemSource.label')}
                value={
                    mapFixedItemEquipmentName(item, store.doc.consumables) ??
                    t(item.reference ? 'mapInspector.itemSource.missing' : 'mapInspector.itemSource.unbound')
                }
                tone={item.reference && !source ? 'warn' : 'default'}
                onClick={() => void choose()}
                disabled={busy}
            />
            {item.reference && !source ? <PanelWarning>{t('mapInspector.itemSource.missingHelp')}</PanelWarning> : null}
            {error ? <PanelWarning tone="danger">{error}</PanelWarning> : null}
        </>
    );
}
function FixedItemSourceDialog({
    choices,
    initial,
    finish
}: {
    choices: readonly MapConsumable[];
    initial?: RundownEquipmentReference;
    finish: (value: RundownEquipmentReference | null) => void;
}) {
    const [selected, setSelected] = useState(initial ? equipmentReferenceKey(initial) : null);
    const work = choices.find(row => equipmentReferenceKey(row.item.reference) === selected);
    return (
        <ListDetailDialog
            title={t('mapInspector.itemSource.choose')}
            close={() => finish(null)}
            primary={{
                label: t('mapInspector.itemSource.confirm'),
                disabled: !work,
                onClick: () => {
                    if (work) finish(structuredClone(work.item.reference));
                },
                data: {'data-fixed-item-bind': ''}
            }}
        >
            <ListDetail
                label={t('mapInspector.itemSource.choose')}
                searchable
                groups={[
                    {
                        id: 'local',
                        title: t('mapInspector.environmentFields.myConsumables'),
                        rows: choices.map(row => ({
                            id: equipmentReferenceKey(row.item.reference),
                            title: row.state.name,
                            attrs: {'data-fixed-item-source-choice': equipmentReferenceKey(row.item.reference)}
                        }))
                    }
                ]}
                selected={selected}
                onSelect={setSelected}
            >
                {work ? (
                    <ListDetailPane label={t('mapInspector.itemSource.choose')} title={work.state.name}>
                        <a href={'/workshop?' + new URLSearchParams({project: work.item.reference.documentKey})} target="_blank" rel="noopener noreferrer">
                            {t('mapInspector.itemSource.open')}
                        </a>
                        <p>{t('mapInspector.itemSource.selectedHelp')}</p>
                        <details>
                            <summary>{t('mapInspector.itemSource.identity')}</summary>
                            <p className="break-all" data-fixed-item-source-identity="">
                                {work.item.reference.documentKey}
                            </p>
                        </details>
                    </ListDetailPane>
                ) : (
                    <ListDetailEmpty>{t(choices.length ? 'mapInspector.itemSource.select' : 'mapInspector.itemSource.empty')}</ListDetailEmpty>
                )}
            </ListDetail>
        </ListDetailDialog>
    );
}
