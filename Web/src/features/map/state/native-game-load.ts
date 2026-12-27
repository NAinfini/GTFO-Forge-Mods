import {loadRoomComponentCatalog} from '../../../forge/room/room-component-catalog.ts';
import {loadEditorGameData} from '../../../forge/map/editor-game-data.ts';
import type {NativeGameCatalog, NativeGameData} from '../../../forge/map/map-native-types.ts';

/** The build-locked vanilla game data. The editor and the check worker each read it themselves, so no copy crosses the thread boundary. */
export async function loadNativeGameData(signal?: AbortSignal): Promise<{catalog: NativeGameCatalog; data: NativeGameData}> {
    // An authored room's size and middle are its parts' bounds (blankRoomBounds), so the map's layout checks read the component catalog.
    const [game] = await Promise.all([loadEditorGameData(signal), loadRoomComponentCatalog(signal)]);
    return game;
}
