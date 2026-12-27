import {useMemo} from 'react';
import {useAssistantLink} from '../../../shared/editor/assistant/assistant-host.ts';
import type {MapState} from '../state/map-state.ts';
import {createMapAssistant} from './map-assistant.ts';

/** Hands the open work of the map workshop to the page commands. */
export function MapAssistantLink({store}: {store: MapState}) {
    const workshop = useMemo(() => createMapAssistant(store), [store]);
    useAssistantLink(workshop);
    return null;
}
