import {useEffect, useMemo, useState, useSyncExternalStore} from 'react';
import {getLanguage} from '../../../shared/i18n/i18n.ts';
import {useMapStore, type MapState} from '../state/map-state.ts';
import {NativeWaveCheck, type MapProblemReader} from './map-native-wave-check.ts';
import {loadLevelResourceScope, levelResourceScope, subscribeResourceEntries, resourceEntriesVersion} from '../../logic/resource-data.ts';
import {useMapEquipmentLibrary} from './map-equipment-problems.ts';
import type {EnemyMapLibraryState} from '../../enemy-editor/enemy-map-library.ts';
import type {MapSentryToolLibraryState} from './map-sentry-tools.ts';
import type {MapCheckTaskInput} from './map-check-task.ts';
import {mapCheckClientFor} from './map-check-client.ts';
import {settled} from '../../../forge/storage/transaction-settle.ts';
import type {DocumentVerification} from '../../../shared/storage/document-store.ts';

const noSubscription = () => () => {},
    noRevision = () => 0;
const prefetched = new WeakMap<object, {library: unknown; attempt: number}>();

/** All three surfaces consume this one deferred computation, never a render-time validation. */
export function useMapNativeWaveProblems(
    state: MapState,
    documentKey: string,
    language: string,
    expeditionId?: string,
    enemyLibrary?: EnemyMapLibraryState,
    sentryTools?: MapSentryToolLibraryState
): MapProblemReader {
    const [rundown, authoringRundown, native, itemData, activeLevel, revision, partsRevision, templates] = useMapStore(
        state,
        s =>
            [
                s.doc.rundown,
                s.doc.authoringRundown,
                s.doc.native,
                s.doc.itemData,
                s.doc.expeditionId,
                s.doc.revision,
                s.doc.partsRevision,
                s.doc.nativeTemplates
            ] as const
    );
    const nativeRevision = useSyncExternalStore(native?.subscribe ?? noSubscription, native?.getSnapshot ?? noRevision, noRevision);
    const resourceRevision = useSyncExternalStore(subscribeResourceEntries, resourceEntriesVersion, resourceEntriesVersion);
    const {library: equipment} = useMapEquipmentLibrary(state, documentKey);
    const [check] = useState(() => new NativeWaveCheck());
    const [attempt, setAttempt] = useState(0);
    // 作品打开时的完整读取核对在后台线程：没回来时问题列表写「正在检查」并拦住导出，核不过时写出原因。
    const store = state.doc.projectStore;
    const verificationText = useSyncExternalStore(
        store?.subscribe ?? noSubscription,
        () => JSON.stringify(store?.verification(documentKey) ?? 'passed'),
        () => '"passed"'
    );
    const verification = useMemo(() => JSON.parse(verificationText) as DocumentVerification, [verificationText]);
    const input = useMemo(
        () => ({rundown, authoringRundown, native, language}),
        [
            rundown,
            authoringRundown,
            native,
            language,
            documentKey,
            itemData,
            activeLevel,
            revision,
            partsRevision,
            nativeRevision,
            resourceRevision,
            attempt,
            verification,
            templates,
            equipment,
            enemyLibrary?.library,
            enemyLibrary?.loading,
            enemyLibrary?.error,
            sentryTools?.library,
            sentryTools?.loading,
            sentryTools?.error
        ]
    );
    const checkRevision = useSyncExternalStore(check.subscribe, check.getSnapshot, check.getSnapshot);
    const current = () =>
        !state.closed &&
        !state.signal.aborted &&
        state.doc.documentId === documentKey &&
        state.doc.rundown === rundown &&
        state.doc.authoringRundown === authoringRundown &&
        state.doc.native === native &&
        state.doc.itemData === itemData &&
        state.doc.expeditionId === activeLevel &&
        state.doc.revision === revision &&
        state.doc.partsRevision === partsRevision &&
        (native?.getSnapshot() ?? 0) === nativeRevision &&
        resourceEntriesVersion() === resourceRevision &&
        getLanguage() === language;
    const runCheck = async (
        document: Parameters<MapProblemReader['ensure']>[0],
        signal: AbortSignal,
        overrides: Parameters<MapProblemReader['ensure']>[2],
        waitForVerification = false
    ) => {
        signal.throwIfAborted();
        // 导出要的是定论：等后台读取核对回来再检查，不把没核过的放行。
        if (waitForVerification && store) {
            await settled(store.verified(documentKey));
            signal.throwIfAborted();
        }
        const {version: _version, ...equipmentContent} = equipment;
        const stored = store?.verification(documentKey) ?? 'passed';
        const task: MapCheckTaskInput = {
            rundown: document,
            ...(stored === 'passed' ? {} : {stored}),
            language,
            enemyLibrary: enemyLibrary ? {library: enemyLibrary.library, loading: enemyLibrary.loading, error: enemyLibrary.error} : undefined,
            sentryTools: sentryTools ? {library: sentryTools.library, loading: sentryTools.loading, error: sentryTools.error} : undefined,
            equipment: equipmentContent,
            resources: document.expeditions.map(level => {
                const scope = levelResourceScope(level.project);
                return scope?.id === level.id ? {id: scope.id, waves: scope.waves, waveRead: scope.waveRead} : {id: level.id};
            }),
            native: native ? {} : undefined,
            partsRevision,
            readAttempt: attempt,
            ...overrides
        };
        const identity = document.packageSettings?.identity;
        if (task.native && !task.native.packageIdentity && identity) task.native = {...task.native, packageIdentity: identity.team + '-' + identity.name};
        return mapCheckClientFor(state).check(task, AbortSignal.any([signal, state.signal]), state.doc.revision);
    };
    const ensure: MapProblemReader['ensure'] = (document, signal, overrides) => runCheck(document, signal, overrides, true);
    useEffect(() => {
        const controller = new AbortController();
        // 一次编辑只换掉改到的那一关：已经预取过的关卡（同一份工程、同一份房间档案、同一次重试）不再逐份扫描行为。
        if (rundown)
            for (const level of rundown.expeditions) {
                const done = prefetched.get(level.project);
                if (done && done.library === rundown.roomLibrary && done.attempt === attempt) continue;
                void loadLevelResourceScope(rundown, level.id, controller.signal).then(
                    () => {
                        prefetched.set(level.project, {library: rundown.roomLibrary, attempt});
                    },
                    () => {
                        /* 预取：真正用到该关卡资源的检查与选择器会重新读取并自行报告 */
                    }
                );
            }
        return () => controller.abort();
    }, [rundown, attempt]);
    useEffect(() => {
        let stop = () => {};
        const timer = setTimeout(() => {
            stop = check.start(input, (_document, _data, _language, _id, context) => runCheck(rundown!, context?.signal ?? state.signal, undefined), current);
        }, 100);
        return () => {
            clearTimeout(timer);
            stop();
        };
    }, [check, input]);
    return useMemo(
        () =>
            Object.assign((document: Parameters<MapProblemReader>[0], id: string) => check.problems(input, document, id), {
                all: (document: Parameters<MapProblemReader>[0]) => check.all(input, document),
                ensure,
                retry: () => {
                    if (current()) setAttempt(value => value + 1);
                }
            }),
        [check, input, checkRevision]
    );
}
