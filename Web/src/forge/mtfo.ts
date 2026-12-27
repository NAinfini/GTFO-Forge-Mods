import type {NativeDataBlock, NativeDataFile} from './map/map-native-types.ts';

export const mtfoSetupPath = 'GameData/GameData_GameSetupDataBlock_bin.json';
export const mtfoRowPath = (type: string, id: number) => 'GameData/GameData_' + type + 'DataBlock/' + id + '.json';

export function mtfoRowAt(path: string) {
    const match = /^GameData\/GameData_([A-Za-z][A-Za-z0-9]*)DataBlock\/([1-9][0-9]*)\.json$/.exec(path);
    return match && match[1] !== 'GameSetup' ? {type: match[1]!, id: Number(match[2])} : null;
}

// GameSetup 1 is the game's Default boot record. Screen 3 opens the game with the listed Rundowns.
export function mtfoGameSetup(rundownId: number): NativeDataFile {
    return {
        Headers: [],
        Blocks: [{RundownIdsToLoad: [rundownId], StartupScreenToLoad: 3, name: 'Default', internalEnabled: true, persistentID: 1}],
        LastPersistentID: 1
    };
}

export function mtfoTables(pack: string, rundownId: number, blocks: Record<string, NativeDataBlock[]>) {
    const files: Record<string, string> = {};
    function write(path: string, value: NativeDataFile | NativeDataBlock) {
        const installed = 'BepInEx/GameData/' + pack + '/' + path.slice('GameData/'.length);
        if (Object.hasOwn(files, installed)) throw Error('MTFO duplicate: ' + path);
        files[installed] = JSON.stringify(value) + '\n';
    }
    write(mtfoSetupPath, mtfoGameSetup(rundownId));
    for (const [type, added] of Object.entries(blocks)) for (const row of added) write(mtfoRowPath(type, row.persistentID), row);
    return files;
}
