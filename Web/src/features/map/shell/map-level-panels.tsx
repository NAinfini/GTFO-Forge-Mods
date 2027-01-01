import type {ReactNode} from 'react';
import {Flag, LayoutGrid, ListChecks, Skull, Sun, Zap, type LucideIcon} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import type {EditorContext} from '../../../shared/editor/definition.ts';
import type {LibraryBadge, LibraryPage} from '../../../shared/editor/library.tsx';
import {problemCounts} from '../../../shared/editor/problems.tsx';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import {planObjectives} from '../../../forge/map/map-objective-zones.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import type {MapState} from '../state/map-state.ts';
import type {MapLevelRow} from '../state/map-view.ts';
import {mapPanels, type MapPanelId} from '../../../forge/page-routes.ts';
import {MapCheckPanel} from '../level/panels/map-check-panel.tsx';
import {MapEnemiesPanel} from '../level/panels/map-enemies-panel.tsx';
import {MapLightingPanel} from '../level/panels/map-lighting-panel.tsx';
import {MapObjectivesPanel} from '../level/panels/map-objectives-panel.tsx';
import {MapSpacePanel} from '../level/panels/map-space-panel.tsx';
import {MapTriggersPanel} from '../level/panels/map-triggers-panel.tsx';

/** 一关编辑器左栏的 6 步关卡流水线：空间 → 目标 → 战备 → 机关 → 氛围 → 检查。 */

const panelIcon: Record<MapPanelId, LucideIcon> = {
    rooms: LayoutGrid,
    objectives: Flag,
    enemies: Skull,
    triggers: Zap,
    environment: Sun,
    check: ListChecks
};
/** 页名：图标条的提示、面板抬头与命令面板里的「打开……」都读它。 */
export const mapPanelTitle = (panel: MapPanelId): string => t('mapShell.panels.' + panel);

interface PanelEnvironment {
    state: MapState;
    project: (context: EditorContext<MapRundown>) => MapProject | null;
    problems: (context: EditorContext<MapRundown>) => ReactNode;
}

function panelBadge(id: MapPanelId, project: MapProject, problems: EditorContext<MapRundown>['problems']): LibraryBadge | null {
    if (id === 'objectives') {
        const missing = Number(!planObjectives(project).some(row => row.context.layer === 0 && !row.context.chainId)) + Number(project.extraction === null);
        return missing ? {count: missing, kind: 'missing', tone: 'warn'} : null;
    }
    if (id === 'check') {
        // 还在读、读失败的检查不是已完成的计数（见 EditorProblem.readState）。
        const counts = problemCounts(problems.filter(problem => !problem.readState)),
            count = counts.blocker + counts.warning;
        return count ? {count, kind: 'problems', tone: counts.blocker ? 'danger' : 'warn'} : null;
    }
    return null;
}

function renderPanel(id: MapPanelId, context: EditorContext<MapRundown>, {state, problems}: PanelEnvironment) {
    switch (id) {
        case 'rooms':
            return <MapSpacePanel store={state} />;
        case 'objectives':
            return <MapObjectivesPanel store={state} />;
        case 'enemies':
            return <MapEnemiesPanel store={state} />;
        case 'triggers':
            return <MapTriggersPanel store={state} />;
        case 'environment':
            return <MapLightingPanel store={state} />;
        case 'check':
            return <MapCheckPanel state={state} context={context} problems={problems(context)} />;
    }
}

export function mapLibraryPages(environment: PanelEnvironment): LibraryPage<EditorContext<MapRundown>>[] {
    return mapPanels.map(id => {
        const Icon = panelIcon[id];
        return {
            id,
            label: mapPanelTitle(id),
            railLabel: t('mapShell.railLabel.' + id),
            icon: <Icon />,
            render: (context: EditorContext<MapRundown>) => renderPanel(id, context, environment),
            badge: context => {
                const project = environment.project(context);
                return project ? panelBadge(id, project, context.problems) : null;
            }
        };
    });
}

/** 字段落在整关的哪一项：问题、运行报告与地址指回整关设置时，按字段找到那一项（`mapLevelRowPanel` 说它在哪一页）。 */
export function levelFieldRow(field: string): MapLevelRow | null {
    if (/elevator-cargo/i.test(field)) return 'cargo';
    if (/global-wave/i.test(field)) return 'global-wave';
    if (/briefing|descriptive|map-level-settings\.name|level-name/i.test(field)) return 'briefing';
    if (/startup|start-ammo|start-vitals|entry-room/i.test(field)) return 'startup';
    if (/goal-exit|extraction|exit-room/i.test(field)) return 'exit';
    if (/objective|goal-/i.test(field)) return 'objectives';
    if (/reinforcement|starting-wave|scout-wave/i.test(field)) return 'waves';
    if (/teleport-area/i.test(field)) return 'teleport';
    if (/expedition-balance|balance\./i.test(field)) return 'balance';
    if (/bot-slot/i.test(field)) return 'bots';
    if (/carry-?on-?back/i.test(field)) return 'carry-on-back';
    if (/^generation/i.test(field)) return 'generation';
    if (/^level-global:/i.test(field)) return 'globals';
    return null;
}
