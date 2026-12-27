import type {JsonValue} from '../../../forge/contracts.ts';
import {nativeObjects, nativeNumber, nativeString} from '../../../forge/map/map-native-values.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {LoadingCard} from '../../../shared/ui/loading-state.tsx';
import {SummaryRow} from '../../../shared/ui/panel-section.tsx';
import {Combobox} from '../../../shared/ui/combobox.tsx';
import {zoneEntryRoom} from '../../../forge/map/map-room-topology.ts';
import {openZoneEventDialog} from './map-zone-event-dialog.tsx';
import {useNativePanel} from '../state/map-panel-data.ts';
import {enemyDisplayName} from '../map-wave-roster.tsx';
import type {NativeSelection} from './map-native-editor-model.ts';
import {eventNameKeys} from './map-native-editor-model.ts';
import type {MapState} from '../state/map-state.ts';

import {nativeZoneListDestination} from '../../../forge/map/map-native-zone-lists.ts';

/** Native lists with an existing owner open that exact owner's controls; no second writer is introduced. */
export function NativeZoneListRoute({
    store,
    zoneId,
    path,
    owner,
    basePath,
    label,
    value,
    write,
    close
}: {
    store: MapState;
    zoneId: string;
    path: readonly string[];
    owner: NativeSelection;
    basePath: (string | number)[];
    label: string;
    value: JsonValue | undefined;
    write: (value: JsonValue) => boolean;
    close: () => void;
}) {
    const destination = nativeZoneListDestination(path),
        {view, data, error} = useNativePanel(store);
    const project = store.doc.project,
        zone = project?.zones.find(row => row.id === zoneId);
    if (!project || !zone) return <p role="alert">{t('map.changedProject')}</p>;
    const door = zone.entryDoorId ? project.doors.find(row => row.id === zone.entryDoorId) : null;
    const open = async () => {
        if (destination === 'door') {
            if (door && (await store.setSelection({type: 'door', id: door.id, roomId: zoneEntryRoom(project, zoneId)?.id}))) {
                store.openInspectorTab('lockPuzzle');
                close();
            }
        } else if (await store.setSelection({type: 'zone', id: zoneId})) {
            if (destination === 'enemies' || destination === 'systems') store.openZoneSection(destination);
            else store.openInspectorTab('when');
            close();
        }
    };
    if (destination === 'excluded') {
        if (error) return <p role="alert">{error}</p>;
        if (!view || !data) return <LoadingCard label={t('mapInspector.moreSettings.loading')} className="min-h-0 py-2" />;
        const excluded = Array.isArray(value) ? value : [];
        const items = [...new Map([...(data.Enemy?.Blocks ?? []), ...(view.blocks.Enemy ?? [])].map(row => [row.persistentID, row])).keys()].map(id => ({
            value: String(id),
            label: enemyDisplayName(view, data, id)
        }));
        for (const entry of excluded)
            if (typeof entry === 'number' && !items.some(item => item.value === String(entry)))
                items.push({value: String(entry), label: t('mapInspector.moreSettings.unknownValue') + ' · ' + entry});
        return (
            <div className="col-span-full" data-native-list-destination={destination}>
                <Combobox
                    multiple
                    label={label}
                    placeholder={t('mapNativeTuning.respawnExcludeAdd')}
                    emptyText={t('mapNativeTuning.respawnExcludeNoMatch')}
                    clearLabel={t('mapNativeTuning.respawnExcludeClear')}
                    openLabel={t('mapNativeTuning.respawnExcludeShow')}
                    removeLabel={t('mapNativeTuning.respawnExcludeRemove')}
                    items={items}
                    value={excluded.filter((entry): entry is number => typeof entry === 'number').map(String)}
                    onValueChange={next => write([...excluded.filter(entry => typeof entry !== 'number'), ...next.map(Number)])}
                />
            </div>
        );
    }
    if (destination === 'scans') {
        return (
            <section className="col-span-full grid gap-2" data-native-list-destination={destination}>
                <SummaryRow
                    label={label}
                    value={t('map.moreSettings.list.edit')}
                    onClick={() =>
                        void store.setSelection({type: 'zone', id: zoneId}).then(ok => {
                            if (ok) close();
                        })
                    }
                />
            </section>
        );
    }
    if (destination === 'events') {
        const events = nativeObjects(value),
            name = path[0];
        return (
            <section className="col-span-full grid gap-2" aria-label={label} data-native-list-destination={destination}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="m-0 text-ui font-semibold">{label}</h3>
                    <Button
                        size="sm"
                        variant="secondary"
                        disabled={name === 'EventsOnOpenDoor' && !door}
                        onClick={() => {
                            if (name === 'EventsOnEnter') {
                                void open();
                                return;
                            }
                            if (!store.doc.drafts.commitAll().ok) return;
                            close();
                            openZoneEventDialog(store, zoneId, {
                                trigger: name as 'EventsOnPortalWarp' | 'EventsOnOpenDoor' | 'EventsOnBossDeath' | 'EventsOnTrigger'
                            });
                        }}
                    >
                        {t('map.addEvent')}
                    </Button>
                </div>
                {name === 'EventsOnOpenDoor' && !door ? (
                    <p role="status" className="m-0 text-ui-sm text-fg-3">
                        {t('mapInspector.boundaryDoorMissing')}
                    </p>
                ) : null}
                {events.map((event, index) => (
                    <SummaryRow
                        key={nativeString(event.authorId) ?? index}
                        label={t(name === 'EventsOnEnter' ? 'mapNativeAudio.enterZone' : (eventNameKeys[nativeNumber(event.Type) ?? 0] ?? 'mapShell.event'))}
                        value={t('map.moreSettings.list.openEditor')}
                        onClick={() =>
                            void store
                                .setSelection({type: 'native-event', id: JSON.stringify([owner.type, owner.id, [...basePath, ...path, index]]), zoneId})
                                .then(ok => {
                                    if (ok) close();
                                })
                        }
                    />
                ))}
            </section>
        );
    }
    if (destination === 'door' && !door)
        return (
            <section className="col-span-full grid gap-1" data-native-list-destination={destination}>
                <h3 className="m-0 text-ui font-semibold">{label}</h3>
                <p role="status" className="m-0 text-ui-sm text-fg-3">
                    {t('mapInspector.boundaryDoorMissing')}
                </p>
            </section>
        );
    return (
        <SummaryRow
            label={label}
            value={t('map.moreSettings.list.openEditor')}
            data-native-list-destination={destination ?? undefined}
            onClick={() => void open()}
        />
    );
}
