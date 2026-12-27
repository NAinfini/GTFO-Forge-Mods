import {Grid3x3, Layers3, Radar, Siren, Skull, Waves} from 'lucide-react';
import {t} from '../../../../shared/i18n/i18n.ts';
import {levelSystemObject} from '../../../../forge/map/map-system-objects.ts';
import {zoneTitle} from '../../../../forge/map/map-zone-alias.ts';
import {authoringFields, useMapStore, type MapState} from '../../state/map-state.ts';
import {LevelSystemObjectEditor, levelSystemObjectHelp} from '../../inspector/map-system-objects.tsx';
import {NativeAuthoring} from '../../inspector/map-native-editor.tsx';
import {levelDialogs} from '../../map-summary-dialog.ts';
import {ReinforcementsEditor} from '../map-reinforcements.tsx';
import {MapStartSupplyPanel} from './map-start-supply-panel.tsx';
import {JumpLine, LevelDialogRow, PanelCard, PanelStack} from './map-panel-card.tsx';

const ts = (key: string, params?: Record<string, unknown>) => t('mapShell.' + key, params as never);

/** 「敌人与波次」：波次清单与刷怪表在画布下方的抽屉里（这里是打开它的入口）和全局波次；开局与触手增援
 *  只从波次清单里挑波次；最后列出每个区域的定点敌人与随机敌人数（没有敌人的区域也列），点一个区域去它的敌人设置。 */
export function MapEnemiesPanel({store}: {store: MapState}) {
    useMapStore(store, authoringFields);
    const project = store.doc.project;
    if (!project) return null;
    const globalWave = levelSystemObject(project, 'global-wave');
    const fixedByZone = new Map<string, number>();
    for (const room of project.rooms) fixedByZone.set(room.zoneId, (fixedByZone.get(room.zoneId) ?? 0) + room.enemySpawns.length);
    const openZone = (zoneId: string) =>
        void store.setSelection({id: zoneId, type: 'zone'}).then(ok => {
            if (ok) store.openZoneSection('enemies');
        });
    return (
        <PanelStack data-panel="enemies">
            <PanelCard icon={Skull} tone="enemy" title={ts('enemies.zones')} data-enemies-zones="">
                {project.zones.map(zone => (
                    <JumpLine
                        key={zone.id}
                        icon={<Layers3 />}
                        label={zoneTitle(project, zone.id)}
                        detail={ts('enemies.zoneDetail', {fixed: fixedByZone.get(zone.id) ?? 0, random: zone.enemies.length})}
                        onClick={() => openZone(zone.id)}
                    />
                ))}
            </PanelCard>
            <PanelCard icon={Waves} tone="enemy" title={ts('enemies.waves')}>
                <JumpLine
                    icon={<Waves />}
                    label={ts('levelRow.waveList')}
                    detail={ts('levelRow.wavesValue', {count: project.waves?.length ?? 0})}
                    onClick={() => store.view.setDrawer(true, 'waves')}
                    data-enemies-open="waves"
                />
                <JumpLine
                    icon={<Grid3x3 />}
                    label={ts('enemies.spawnTable')}
                    detail={ts('enemies.spawnRules', {count: project.zones.reduce((sum, zone) => sum + zone.enemies.length, 0)})}
                    onClick={() => store.view.setDrawer(true, 'spawns')}
                    data-enemies-open="spawns"
                />
                <LevelDialogRow
                    row="global-wave"
                    icon={Radar}
                    tone="enemy"
                    label={ts('levelRow.globalWave')}
                    value={globalWave ? ts('levelRow.set') : ts('systemObjects.vanilla')}
                    dialogHelp={levelSystemObjectHelp('global-wave')}
                >
                    <LevelSystemObjectEditor store={store} kind="global-wave" />
                </LevelDialogRow>
            </PanelCard>
            <PanelCard {...levelDialogs.row('waves')} icon={Siren} tone="enemy" title={ts('levelRow.waves')}>
                <div {...levelDialogs.dialog('waves')} className="grid min-w-0 gap-3" data-level-section="reinforcements">
                    <NativeAuthoring store={store}>
                        {({project: current, game, data}) => <ReinforcementsEditor store={store} project={current} game={game} data={data} />}
                    </NativeAuthoring>
                </div>
            </PanelCard>
            <MapStartSupplyPanel store={store} nested />
        </PanelStack>
    );
}
