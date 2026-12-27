import {useEffect, useState} from 'react';
import {getEnemyBirthReference, levelUsesEnemy, type EnemyBirthData} from '../../forge/enemy/enemy-birth-cap.ts';
import {loadGameCatalog, loadNativeTable} from '../../forge/map/editor-game-data.ts';
import {loadNativeSchema} from '../../forge/map/native-schema.ts';
import type {MapProject} from '../../forge/map/map-types.ts';
import type {MapRundown} from '../../forge/map/map-document.ts';
import {readSavedRundowns, type SavedRundown} from '../../shared/storage/document-library.ts';

export interface EnemyBirthLevels {
    status: 'loading' | 'ready' | 'unavailable';
    levels: {id: string; name: string; project: MapProject}[];
    data: EnemyBirthData;
}

async function loadBirthData(signal: AbortSignal): Promise<EnemyBirthData> {
    const catalog = await loadGameCatalog(signal);
    if (catalog.source.sha256 !== getEnemyBirthReference().files['resources.assets']) throw Error('Enemy birth data version mismatch');
    const entries = await Promise.all(
        ['Enemy', 'EnemyGroup', 'EnemyPopulation'].map(async type => [type, await loadNativeTable(catalog, type, {signal})] as const)
    );
    return Object.fromEntries(entries);
}

/** Read-only: refresh on returning from MAP, without keeping a second level/cap setting in the enemy work. */
export function useEnemyBirthLevels(enemyId: string, revision: number): EnemyBirthLevels {
    const [value, setValue] = useState<EnemyBirthLevels>({status: 'loading', levels: [], data: {}});
    useEffect(() => {
        if (!enemyId) {
            setValue({status: 'unavailable', levels: [], data: {}});
            return;
        }
        const lifetime = new AbortController();
        let ticket = 0;
        // The saved rundowns as last read, and the levels of each that use this enemy: a re-read only opens the rundowns that changed.
        let saved: SavedRundown[] = [];
        const found = new WeakMap<MapRundown, EnemyBirthLevels['levels']>();
        const reload = async (first: boolean) => {
            const current = ++ticket;
            if (first) setValue({status: 'loading', levels: [], data: {}});
            try {
                await loadNativeSchema();
                const read = await readSavedRundowns(saved);
                if (read.unreadable.length) throw Error('Unreadable saved level');
                saved = read.saved;
                const levels = saved.flatMap(({key, rundown}) => {
                    let rows = found.get(rundown);
                    if (!rows) {
                        rows = rundown.expeditions
                            .filter(level => levelUsesEnemy(level.project, enemyId))
                            .map(level => ({id: key + ':' + level.id, name: rundown.name + ' / ' + level.project.name, project: level.project}));
                        found.set(rundown, rows);
                    }
                    return rows;
                });
                const data = levels.length ? await loadBirthData(lifetime.signal) : {};
                // A re-read that found the same levels keeps the value, so nothing downstream re-renders.
                if (!lifetime.signal.aborted && ticket === current)
                    setValue(previous =>
                        previous.status === 'ready' &&
                        previous.levels.length === levels.length &&
                        previous.levels.every((level, index) => level === levels[index])
                            ? previous
                            : {status: 'ready', levels, data}
                    );
            } catch {
                if (!lifetime.signal.aborted && ticket === current) setValue({status: 'unavailable', levels: [], data: {}});
            }
        };
        void reload(true);
        // Returning from MAP: saving a rundown announces nothing, so the window coming back to the front is the signal.
        const refocus = () => void reload(false);
        window.addEventListener('focus', refocus);
        return () => {
            lifetime.abort();
            ticket++;
            window.removeEventListener('focus', refocus);
        };
    }, [enemyId, revision]);
    return value;
}
