import {isMapEquipmentField} from '../review/map-equipment-problems.ts';
import {useMemo, useSyncExternalStore} from 'react';
import {getLanguage, onLanguageChange, t} from '../../../shared/i18n/i18n.ts';
import {EditorShell} from '../../../shared/editor/shell.tsx';
import type {EditorDefinition} from '../../../shared/editor/definition.ts';
import {useEditorDocumentSource} from '../../../shared/editor/document.ts';
import {groupExpeditionsByTier} from '../../../forge/map/map-rundown.ts';
import type {RundownPage} from '../../../forge/page-routes.ts';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import {useMapStore, type MapState} from '../state/map-state.ts';
import {MapShellSync} from '../shell/map-shell-sync.tsx';
import {useMapExportDefinition} from '../export/map-export.tsx';
import {useEnemyMapLibrary} from '../../enemy-editor/enemy-map-library.ts';
import {useMapNativeWaveProblems} from '../review/use-map-native-wave-problems.ts';
import {useMapRoomDecorationProblems} from '../review/use-map-room-decoration-problems.ts';
import {openRundownProblem, rundownProblemField} from '../review/map-problem-navigation.ts';
import {useMapSentryToolLibrary} from '../review/map-sentry-tools.ts';
import {RundownCheck, RundownViewport} from './rundown-page.tsx';
import {RundownSummary} from './rundown-overview.tsx';

/** Rundown 页没有左栏：内容是四个页签（概况、关卡、装备、玩家）；顶栏「检查」在右栏打开整份 Rundown 的问题。没有底部状态栏：统计只在概况的头图里出现一次。 */
export function RundownEditor({state, documentKey, page}: {state: MapState; documentKey: string; page: RundownPage}) {
    const language = useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    useMapStore(state, s => [s.doc.nativeTemplates] as const);
    const templates = state.doc.nativeTemplates,
        enemyLibrary = useEnemyMapLibrary(),
        sentryTools = useMapSentryToolLibrary(state.doc.rundown);
    const nativeWaveProblems = useMapNativeWaveProblems(state, documentKey, language, undefined, enemyLibrary, sentryTools);
    const exportDefinition = useMapExportDefinition(state, documentKey, enemyLibrary, undefined, nativeWaveProblems);
    const source = useEditorDocumentSource(() => state.editorSource(documentKey, null), [state, documentKey]);
    const decorationProblems = useMapRoomDecorationProblems(state);
    const definition = useMemo<EditorDefinition<MapRundown>>(
        () => ({
            kind: 'rundown',
            label: t('common.kind.rundown'),
            back: {label: t('map.backParent'), run: state.openProjects},
            name: rundown => rundown.name,
            document: source,
            check: rundown =>
                [
                    ...exportDefinition.blockers(rundown),
                    ...nativeWaveProblems.all(rundown).filter(row => !('exportOnly' in row && row.exportOnly)),
                    ...decorationProblems
                ].map(problem => {
                    const entry = rundown.expeditions.find(entry => problem.id.startsWith(entry.id + ':'));
                    return entry
                        ? {
                              ...problem,
                              where: [entry.project.name, problem.where].filter(Boolean).join(' · '),
                              field: problem.field ? rundownProblemField(entry.id, problem.field) : undefined
                          }
                        : problem;
                }),
            describe: (rundown, id) => {
                const group = groupExpeditionsByTier(rundown).find(row => row.entries.some(({entry}) => entry.id === id));
                const slot = group?.entries.find(({entry}) => entry.id === id);
                return slot ? {type: t('common.kind.level'), name: slot.entry.project.name, facts: [slot.slot]} : null;
            },
            library: [],
            inspector: () => [],
            overview: context => <RundownSummary state={state} rundown={context.document} problems={nativeWaveProblems} />,
            fieldPanel: (field, context) => {
                if (isMapEquipmentField(field)) {
                    state.openRundownPage('equipment');
                    return null;
                }
                openRundownProblem(state, context.document, field);
                return null;
            },
            viewport: () => (
                <>
                    <MapShellSync state={state} selection={false} />
                    <RundownViewport state={state} page={page} nativeWaveProblems={nativeWaveProblems} />
                </>
            ),
            checkTools: context => <RundownCheck state={state} context={context} enemyLibrary={enemyLibrary} nativeWaveProblems={nativeWaveProblems} />,
            export: exportDefinition
        }),
        [
            state,
            source,
            page,
            templates,
            language,
            enemyLibrary.library,
            enemyLibrary.loading,
            enemyLibrary.error,
            enemyLibrary.refresh,
            sentryTools.library,
            sentryTools.loading,
            sentryTools.error,
            nativeWaveProblems,
            decorationProblems,
            exportDefinition
        ]
    );
    return <EditorShell definition={definition} className="map-rundown-editor" />;
}
