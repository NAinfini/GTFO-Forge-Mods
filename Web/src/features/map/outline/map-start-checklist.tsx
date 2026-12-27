import type {ReactNode} from 'react';
import {DoorOpen, Flag, Layers3, NotebookText, PlaneLanding, TriangleAlert} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import {layoutIssues} from '../../../forge/map/map-room-layout.ts';
import {mtfoLayoutIssue} from '../../../forge/map/map-room-generation.ts';
import {roomConnectionIssues} from '../../../forge/map/map-room-topology.ts';
import type {MapState} from '../state/map-state.ts';
import {levelStartSteps} from '../library/level-status.ts';

export interface ChecklistItem {
    id: string;
    icon: ReactNode;
    title: string;
    action: string;
    done: boolean;
    open: () => void;
}

export function startChecklist(store: MapState, project: MapProject, nativeOnly: boolean, checkIssue: string | null): ChecklistItem[] {
    const steps = levelStartSteps(project);
    const grid = store.doc.grid() ?? project;
    const layout = nativeOnly ? mtfoLayoutIssue(project) : null;
    const zoneId = layout?.missingZoneId;
    const connected = steps.entry && !layout && !roomConnectionIssues(grid, {complete: true}).length && !layoutIssues(grid, store.doc.roomProfile).length;
    return [
        {
            id: 'entry',
            icon: <PlaneLanding />,
            title: t('mapInspector.checkEntry'),
            action: t('mapInspector.checkEntryAction'),
            done: steps.entry,
            open: store.replaceEntry
        },
        {
            id: 'rooms',
            icon: <Layers3 />,
            title: t('mapInspector.checkRooms'),
            action: layout?.message ?? t('mapInspector.checkRoomConnections'),
            done: connected,
            open: zoneId ? () => void store.addRoomFromLibrary({zoneId}) : store.openCheck
        },
        {
            id: 'objective',
            icon: <Flag />,
            title: t('mapInspector.checkObjective'),
            action: t('mapInspector.checkObjectiveAction'),
            done: steps.objective,
            open: () => void store.openGoal('task')
        },
        {
            id: 'extraction',
            icon: <DoorOpen />,
            title: t('mapInspector.checkExtraction'),
            action: t('mapInspector.checkExtractionAction'),
            done: steps.extraction,
            open: () => void store.openGoal('exit')
        },
        {
            id: 'briefing',
            icon: <NotebookText />,
            title: t('mapInspector.checkBriefing'),
            action: t('mapInspector.checkNameAction'),
            done: !!project.name.trim(),
            open: () => void store.openLevelRow('briefing')
        },
        {
            id: 'checks',
            icon: <TriangleAlert />,
            title: t('mapInspector.checkProblems'),
            action: checkIssue ?? t('mapInspector.checkProblems'),
            done: checkIssue === null,
            open: store.openCheck
        }
    ];
}
