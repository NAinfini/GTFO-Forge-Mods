import * as React from 'react';
import {readStoredRunForWork, type StoredRun} from '../storage/pack-test-results.ts';
import {t} from '../i18n/i18n.ts';

/** stale：只有别的版本的结果，结论不算这件作品当前导出的版本。 */
export type StoredRunView =
    | {kind: 'loading' | 'empty' | 'failed'}
    | {kind: 'found'; stored: StoredRun}
    | {kind: 'stale'; stored: StoredRun; exportedVersion: string | undefined};

/** The latest imported script result of one work (by the key its package identity is stored under), read again on `refresh`. */
export function useStoredRun(identityKey: string): {view: StoredRunView; refresh: () => void} {
    const [version, setVersion] = React.useState(0);
    const [state, setState] = React.useState<{identityKey: string; version: number; view: StoredRunView}>();
    React.useEffect(() => {
        let live = true;
        void readStoredRunForWork(identityKey).then(
            work =>
                live &&
                setState({
                    identityKey,
                    version,
                    view: !work ? {kind: 'empty'} : work.kind === 'current' ? {kind: 'found', stored: work.stored} : {...work, kind: 'stale'}
                }),
            error => {
                console.error('Script result could not be read', error);
                if (live) setState({identityKey, version, view: {kind: 'failed'}});
            }
        );
        return () => {
            live = false;
        };
    }, [identityKey, version]);
    const view: StoredRunView = state?.identityKey === identityKey && state.version === version ? state.view : {kind: 'loading'};
    return {view, refresh: () => setVersion(value => value + 1)};
}

/** 只有旧结果时的说明：结果是哪一版、哪份内容测的，这件作品导出的是哪一版。 */
export const staleRunText = (view: Extract<StoredRunView, {kind: 'stale'}>) =>
    t(view.exportedVersion ? 'packTest.run.stale' : 'packTest.run.staleNotExported', {
        version: view.stored.version || '—',
        hash: view.stored.sha256.slice(0, 8) || '—',
        current: view.exportedVersion ?? ''
    });
