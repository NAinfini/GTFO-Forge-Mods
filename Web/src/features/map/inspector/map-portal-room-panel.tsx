import {useState} from 'react';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {PropertyRow, PropertyText} from '../../../shared/ui/property-row.tsx';
import {portalRoomFact, portalRoomTemplates} from '../../../forge/map/map-portal-rooms.ts';
import {zoneEntryRoom} from '../../../forge/map/map-room-topology.ts';
import type {MapState} from '../state/map-state.ts';
import {MapSelectField} from './map-select-field.tsx';

/** Reuses the replacement transaction, including connection mapping, undo and room-source closure. */
export function MapPortalRoomPanel({store, zoneId}: {store: MapState; zoneId: string}) {
    const [busy, setBusy] = useState(false),
        project = store.doc.project;
    if (!project) return null;
    const room = zoneEntryRoom(project, zoneId),
        fact = portalRoomFact(room?.sourcePrefab);
    const templates = portalRoomTemplates(store.doc.nativeTemplates);
    const choose = async (id: string) => {
        if (!room || busy || !id) return;
        setBusy(true);
        try {
            await store.replaceRoomTemplate(room.id, id);
        } finally {
            setBusy(false);
        }
    };
    const help = t(
        !room ? 'mapNativeLibrary.portalRoomMissing' : room.id === project.entryRoomId ? 'mapNativeLibrary.portalRoomEntry' : 'mapNativeLibrary.portalRoomHelp'
    );
    return (
        <section className="contents" data-map-portal-room={zoneId} aria-busy={busy}>
            <PropertyRow label={t('mapNativeLibrary.portalRoomTitle')} help={help}>
                <MapSelectField
                    inline
                    label={t('mapNativeLibrary.portalRoomTitle')}
                    value={templates.find(row => row.sourcePrefab === room?.sourcePrefab)?.id ?? ''}
                    disabled={busy || !room || room.id === project.entryRoomId}
                    items={[
                        {value: '', label: t('mapNativeLibrary.portalRoomChoose')},
                        ...templates.map(template => ({value: template.id, label: template.name}))
                    ]}
                    onValueChange={id => void choose(id)}
                />
            </PropertyRow>
            {fact ? (
                <>
                    <PropertyRow label={t('mapNativeLibrary.portalRoomDestination')} help={t('mapNativeLibrary.portalRoomFixed')}>
                        <PropertyText>{t('mapNativeLibrary.portalRoomAddress', {dimension: fact.targetDimension, zone: fact.targetZone})}</PropertyText>
                    </PropertyRow>
                    <PropertyRow label={t('mapNativeLibrary.portalRoomDelay')}>
                        <PropertyText>{t('mapNativeLibrary.portalRoomSeconds', {seconds: fact.delaySeconds})}</PropertyText>
                    </PropertyRow>
                    <PropertyRow label={t('mapNativeLibrary.portalRoomScan')}>
                        <PropertyText>{t('mapNativeLibrary.portalRoomScanValue', {id: fact.chainedPuzzle})}</PropertyText>
                    </PropertyRow>
                    <PropertyRow label="">
                        <Button size="sm" variant="secondary" onClick={() => store.openInspectorTab('when')}>
                            {t('mapNativeLibrary.portalRoomEffects')}
                        </Button>
                    </PropertyRow>
                </>
            ) : null}
        </section>
    );
}
