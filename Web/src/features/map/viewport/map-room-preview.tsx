import {readPublicData} from '../../../forge/public-data.ts';
import {useEffect, useRef, useState} from 'react';
import {t} from '../../../shared/i18n/i18n.ts';
import {assetPaths} from '../../../forge/asset-paths.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {loadNativeRoom} from '../../../shared/api/native-room-detail.ts';
import type {RoomPickerTemplate} from '../canvas/map-room-picker-model.ts';
import {errorMessage} from '../../../forge/json.ts';

/** The existing room renderer is loaded only after an explicit preview request. */
export function RoomPreview({template, doorwayId}: {template: RoomPickerTemplate; doorwayId?: string}) {
    const host = useRef<HTMLDivElement>(null),
        [error, setError] = useState(''),
        [attempt, setAttempt] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        let viewer: ReturnType<(typeof import('../../../shared/render/map-room-viewer.ts'))['mountRoomViewer']> | undefined;
        setError('');
        void (async () => {
            const needsRoom = !template.project && !template.room?.items;
            if (needsRoom && !template.geometryHash) throw Error('Missing room preview identity');
            const [{mountRoomViewer}, models, loaded] = await Promise.all([
                import('../../../shared/render/map-room-viewer.ts'),
                readPublicData<readonly unknown[]>(`${assetPaths.catalogs}/low-models.json`, controller.signal),
                needsRoom ? loadNativeRoom({...template, geometryHash: template.geometryHash!}) : null
            ]);
            if (controller.signal.aborted || !host.current) return;
            viewer = mountRoomViewer(host.current, models, {immersive: true, preview: true});
            await viewer.show(loaded ? {...template, room: loaded.room} : template, doorwayId);
        })().catch(value => {
            if (!controller.signal.aborted) setError(errorMessage(value));
        });
        return () => {
            controller.abort();
            viewer?.dispose();
        };
    }, [template, doorwayId, attempt]);
    return (
        <>
            <div ref={host} className="map-room-preview-scene min-h-0 flex-1" />
            {error ? (
                <div role="alert" className="relative m-auto flex flex-wrap items-center gap-2 bg-panel p-3 text-danger-ink">
                    <span>{t('mapRoomViewer.previewFailed')}</span>
                    <span>{error}</span>
                    <Button variant="secondary" onClick={() => setAttempt(value => value + 1)}>
                        {t('forge.retry')}
                    </Button>
                </div>
            ) : null}
        </>
    );
}
