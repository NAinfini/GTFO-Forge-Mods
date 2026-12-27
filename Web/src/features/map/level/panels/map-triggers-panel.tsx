import {Flag, Plus, Radar, Scan, Variable, Waves, Workflow} from 'lucide-react';
import {t} from '../../../../shared/i18n/i18n.ts';
import {Button} from '../../../../shared/ui/button.tsx';
import {planObjectives} from '../../../../forge/map/map-objective-zones.ts';
import {nativeObjects, nativeString} from '../../../../forge/map/map-native-values.ts';
import {zoneTitle} from '../../../../forge/map/map-zone-alias.ts';
import {authoringFields, useMapStore, type MapState} from '../../state/map-state.ts';
import type {MapSelection} from '../../state/map-selection.ts';
import {MapObjectBehaviors} from '../../inspector/map-behavior-mounts.tsx';
import {levelDialogs} from '../../map-summary-dialog.ts';
import {levelGlobalsSummary, openLevelGlobals} from '../map-level-globals.tsx';
import {TeleportAreasSection} from '../map-teleport-areas.tsx';
import {objectiveLayerName, objectiveTypeName} from '../map-objective-layers.tsx';
import {MapBehaviorLedger} from './map-behavior-ledger.tsx';
import {MechanismListCard} from '../../mechanism/mechanism-panel.tsx';
import {openAdd} from '../../place/map-add-context.ts';
import {JumpLine, PanelCard, PanelStack} from './map-panel-card.tsx';

const ts = (key: string, params?: Record<string, unknown>) => t('mapShell.' + key, params as never);

/** 「触发与变量」：挂在整关和全体玩家身上的行为；资源（目标、波次、扫描）的触发入口；整关变量；传送落点。
 *  要找挂在某个对象上的行为，看那个对象自己的「触发」页。 */
export function MapTriggersPanel({store}: {store: MapState}) {
    useMapStore(store, authoringFields);
    const project = store.doc.project,
        level = store.levelSpec(),
        players = store.playerSpec();
    if (!project || !level || !players) return null;
    const when = (selection: MapSelection) =>
        void store.setSelection(selection).then(ok => {
            if (ok) store.openInspectorTab('when');
        });
    const objectives = planObjectives(project);
    const scans = project.zones.flatMap(zone =>
        nativeObjects(zone.nativeFields.WorldEventChainedPuzzleDatas).flatMap((scan, index) => {
            const id = nativeString(scan.authorId);
            return id ? [{id, zoneId: zone.id, label: ts('triggers.scan', {zone: zoneTitle(project, zone.id), n: index + 1})}] : [];
        })
    );
    return (
        <PanelStack data-panel="triggers">
            <div role="group" aria-label={ts('triggers.quickCreateTitle')} className="grid grid-cols-2 gap-1" data-trigger-quick-create="">
                <Button size="sm" onClick={() => openAdd(store, {category: 'mechanism'})} data-triggers-add-mechanism="">
                    <Plus />
                    {ts('triggers.quickCreateMechanism')}
                </Button>
                <Button size="sm" variant="secondary" onClick={() => store.view.setDrawer(true, 'connections')} data-triggers-open-connections="">
                    <Workflow />
                    {ts('triggers.quickOpenConnections')}
                </Button>
            </div>
            <MapBehaviorLedger store={store} />
            <MechanismListCard store={store} />
            <PanelCard icon={Workflow} tone="behavior" title={ts('triggers.level')}>
                <MapObjectBehaviors store={store} spec={level} />
                <MapObjectBehaviors store={store} spec={players} />
            </PanelCard>
            <PanelCard icon={Radar} tone="behavior" title={ts('triggers.resources')} data-trigger-resources="">
                {objectives.map(row => (
                    <JumpLine
                        key={row.key}
                        icon={<Flag />}
                        label={objectiveTypeName(row.type)}
                        detail={objectiveLayerName(row.context.layer)}
                        onClick={() => when({type: 'objective', id: row.key})}
                    />
                ))}
                {(project.waves ?? []).map(wave => (
                    <JumpLine
                        key={wave.id}
                        icon={<Waves />}
                        label={wave.name}
                        detail={ts('triggers.wave')}
                        onClick={() => when({type: 'level-row', id: 'reinforcements/' + wave.id})}
                    />
                ))}
                {scans.map(scan => (
                    <JumpLine
                        key={scan.id}
                        icon={<Scan />}
                        label={scan.label}
                        onClick={() => when({type: 'level-row', id: 'scans/' + scan.id, zoneId: scan.zoneId})}
                    />
                ))}
                {!objectives.length && !project.waves?.length && !scans.length ? (
                    <p className="m-0 px-1 text-ui-sm text-fg-3">{ts('triggers.resourcesEmpty')}</p>
                ) : null}
            </PanelCard>
            <PanelCard {...levelDialogs.row('globals')} icon={Variable} tone="behavior" title={ts('levelRow.globals')}>
                <JumpLine
                    icon={<Variable />}
                    label={levelGlobalsSummary(project)}
                    detail={ts('triggers.globalsEdit')}
                    onClick={() => openLevelGlobals(store)}
                    data-level-globals=""
                />
            </PanelCard>
            {/* 传送区域自己带标题、数量与 ＋，外面只加卡的边框，不再叠一层卡头。 */}
            <section {...levelDialogs.row('teleport')} className="min-w-0">
                <div {...levelDialogs.dialog('teleport')} className="grid min-w-0 gap-2">
                    <TeleportAreasSection store={store} />
                </div>
            </section>
        </PanelStack>
    );
}
