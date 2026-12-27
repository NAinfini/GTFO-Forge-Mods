import {useState} from 'react';
import {Network} from 'lucide-react';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import type {EditorContext} from '../../../shared/editor/definition.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {DialogShell} from '../../../shared/editor/dialog-shell.tsx';
import {Button} from '../../../shared/ui/button.tsx';
import type {MapState} from '../state/map-state.ts';
import {MapConnectionsPanel} from './map-connections-panel.tsx';

/** The connections page inside the behavior overlay (a button in its tool strip): pick a node to select that object, or a line to open that behavior.
 *  The overlay covers the bottom bar, so the same read-only graph opens in a dialog over it; once something is picked the dialog closes, and
 *  selecting an object also steps back to the map where the selection shows. */
export function OverlayConnections({state, context}: {state: MapState; context: EditorContext<MapRundown>}) {
    const [open, setOpen] = useState(false);
    return (
        <>
            <Button variant="secondary" size="sm" data-behavior-connections-open onClick={() => setOpen(true)}>
                <Network />
                {t('mapLevel.connections.open')}
            </Button>
            <DialogShell open={open} onOpenChange={setOpen} size="lg" title={t('mapLevel.connections.title')}>
                <MapConnectionsPanel
                    store={state}
                    onPicked={what => {
                        setOpen(false);
                        if (what === 'object') context.closeBehavior?.();
                    }}
                />
            </DialogShell>
        </>
    );
}
