import type {ReactNode} from 'react';
import {Box, Cpu, KeyRound, Package, Skull, SquareDashed, Terminal, type LucideIcon} from 'lucide-react';
import type {Tone} from '../../../shared/visual/tone.ts';
import {systemObjectsOfZone} from '../../../forge/map/map-system-objects.ts';
import {MapSystemObjectsPanel} from '../inspector/map-system-objects.tsx';
import {t} from '../../../shared/i18n/i18n.ts';
import {nativeObjects} from '../../../forge/map/map-native-values.ts';
import {type NativeGameData} from '../../../forge/map/map-native-types.ts';
import type {MapZone} from '../../../forge/map/map-types.ts';
import type {MapState, MapZoneSection} from '../state/map-state.ts';
import {MapZonePanel, zoneSpawnCount} from './map-zone-panel.tsx';
import {MapInteractionPanel} from '../inspector/map-authoring-panels.tsx';
import {zoneInteractionPoints, zoneTriggerAreas} from '../inspector/map-interaction-panels.tsx';

export interface ZoneSection {
    id: MapZoneSection;
    icon: LucideIcon;
    tone: Tone;
    title: string;
    help: string;
    /** `null`：物资和任务物品要等原版数据到了才数得清，算作还没有内容。 */
    count: number | null;
    body: ReactNode;
}

/** 一个区域的内容：区域检查器「设置」里「区域内容」一类一行，点开是它的列表。 */
export function zoneSections(store: MapState, zone: MapZone, data: NativeGameData | null, error: string): ZoneSection[] {
    const project = store.doc.project!;
    return [
        {
            id: 'enemies',
            icon: Skull,
            tone: 'enemy',
            title: t('mapOutline.enemiesPanel'),
            help: t('mapOutline.enemiesPanelHelp'),
            count: zoneSpawnCount(store, zone, data, 'enemies'),
            body: <MapZonePanel store={store} panel="enemies" zone={zone} data={data} error={error} />
        },
        {
            id: 'resources',
            icon: Package,
            tone: 'neutral',
            title: t('mapOutline.resourcesPanel'),
            help: t('mapOutline.spawnPanelHelp'),
            count: data ? zoneSpawnCount(store, zone, data, 'resources') : null,
            body: <MapZonePanel store={store} panel="resources" zone={zone} data={data} error={error} />
        },
        {
            id: 'objects',
            icon: KeyRound,
            tone: 'mechanism',
            title: t('mapOutline.objectsPanel'),
            help: t('mapOutline.missionItemsHelp'),
            count: data ? zoneSpawnCount(store, zone, data, 'objects') : null,
            body: <MapZonePanel store={store} panel="objects" zone={zone} data={data} error={error} />
        },
        {
            id: 'models',
            icon: Box,
            tone: 'neutral',
            title: t('mapOutline.modelsPanel'),
            help: t('mapOutline.modelsPanelHelp'),
            count: zoneSpawnCount(store, zone, data, 'models'),
            body: <MapZonePanel store={store} panel="models" zone={zone} data={data} error={error} />
        },
        {
            id: 'terminals',
            icon: Terminal,
            tone: 'mechanism',
            title: t('mapOutline.terminalsPanel'),
            help: t('mapOutline.terminalsPanelHelp'),
            count: nativeObjects(zone.nativeFields.TerminalPlacements).length,
            body: <MapInteractionPanel store={store} panel="terminals" zoneId={zone.id} />
        },
        {
            id: 'triggers',
            icon: SquareDashed,
            tone: 'behavior',
            title: t('mapOutline.triggerAreas'),
            help: t('mapOutline.triggerAreasHelp'),
            count: zoneTriggerAreas(project, zone.id).length + zoneInteractionPoints(project, zone.id).length,
            body: <MapInteractionPanel store={store} panel="triggers" zoneId={zone.id} />
        },
        {
            id: 'systems',
            icon: Cpu,
            tone: 'mechanism',
            title: t('mapShell.systemObjects.sectionTitle'),
            help: t('mapShell.systemObjects.sectionHelp'),
            count: systemObjectsOfZone(project, zone.id).length,
            body: <MapSystemObjectsPanel store={store} zoneId={zone.id} />
        }
    ];
}
