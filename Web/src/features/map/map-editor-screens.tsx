import {useEffect, useMemo} from 'react';
import type {mapLocation} from '../../forge/page-routes.ts';
import {NativeEditorController} from './inspector/map-native-editor.tsx';
import {RundownEditor} from './library/rundown-editor.tsx';
import {useMapStore} from './state/map-state.ts';
import {MapLevelEditor} from './shell/map-level-editor.tsx';

type Props = Omit<Parameters<typeof MapLevelEditor>[0], 'expeditionId'> & {
    owner: {native: NativeEditorController | null};
    location: ReturnType<typeof mapLocation>;
};

export function MapEditorScreens({state, owner, documentKey, location}: Props) {
    // Initialize on the first editor visit; the page still owns disposal and keeps the controller between visits.
    useMemo(() => (state.doc.native = owner.native ??= new NativeEditorController(state)), [state, owner]);
    const {screen, expeditionId, page} = location;
    // 地址里的那一关已经不在这份 Rundown 里（「继续」记着的关被删了）：回到概况，不停在打不开的一页。
    const [gone] = useMapStore(
        state,
        s =>
            [
                screen === 'editor' && s.doc.documentId === documentKey && !!s.doc.rundown && !s.doc.rundown.expeditions.some(row => row.id === expeditionId)
            ] as const
    );
    useEffect(() => {
        if (gone) state.openRundownPage('general');
    }, [gone, state]);
    return screen === 'rundown' || !expeditionId ? (
        <RundownEditor key={documentKey} state={state} documentKey={documentKey} page={page} />
    ) : (
        <MapLevelEditor key={documentKey + ':' + expeditionId} state={state} documentKey={documentKey} expeditionId={expeditionId} />
    );
}
