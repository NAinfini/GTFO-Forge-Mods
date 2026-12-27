import {Backpack, Bot, Cpu, HeartPulse, Package, PlaneLanding, Scale, ScanSearch, UsersRound} from 'lucide-react';
import {t} from '../../../../shared/i18n/i18n.ts';
import {levelSystemObject, systemObjectZoneId} from '../../../../forge/map/map-system-objects.ts';
import {zoneTitle} from '../../../../forge/map/map-zone-alias.ts';
import {authoringFields, useMapStore, type MapState} from '../../state/map-state.ts';
import {LevelSystemObjectEditor, levelSystemObjectHelp} from '../../inspector/map-system-objects.tsx';
import {levelDialogs} from '../../map-summary-dialog.ts';
import {BotSlotsPanel} from '../map-bot-slots.tsx';
import {CarryOnBackPanel} from '../map-carry-on-back.tsx';
import {StartAmmoTable, StartupEntryFields, StartupVitalsFields} from '../map-level-settings.tsx';
import {ExpeditionBalancePanel} from '../map-expedition-balance.tsx';
import {JumpLine, LevelDialogRow, PanelCard, PanelStack} from './map-panel-card.tsx';

const ts = (key: string, params?: Record<string, unknown>) => t('mapShell.' + key, params as never);

/** 「开局与补给」：进关那一刻的状态（出生房间、生命与感染）、开局弹药表、队伍与补给（机器人队员、电梯货物、
 *  补给与平衡的数值），以及摆在关卡里的装置。平衡分析在「检查」里，这里一行跳过去。 */
export function MapStartSupplyPanel({store, nested = false}: {store: MapState; nested?: boolean}) {
    useMapStore(store, authoringFields);
    const project = store.doc.project;
    if (!project) return null;
    const bots = project.botSlots?.length ?? 0,
        carryOnBack = project.carryOnBack?.length ?? 0,
        cargo = levelSystemObject(project, 'elevator-cargo');
    const devices = (project.systemObjects ?? []).filter(object => object.kind !== 'global-wave' && object.kind !== 'elevator-cargo');
    const openAnalysis = () => {
        store.view.setProblemsTab('balance');
        void store.openLibrary('check');
    };
    const cards = (
        <>
            <PanelCard folded={nested} icon={HeartPulse} tone="weapon" title={ts('startup.state')} data-startup-state="">
                <StartupVitalsFields store={store} />
                <StartAmmoTable store={store} />
            </PanelCard>
            <PanelCard folded={nested} {...levelDialogs.row('startup')} icon={PlaneLanding} tone="map" title={ts('startup.entry')}>
                <div {...levelDialogs.dialog('startup')} className="grid min-w-0 gap-2">
                    <StartupEntryFields store={store} />
                </div>
            </PanelCard>
            <PanelCard icon={UsersRound} tone="accent" title={ts('startup.team')}>
                <LevelDialogRow
                    row="bots"
                    icon={Bot}
                    tone="neutral"
                    label={ts('levelRow.bots')}
                    value={bots ? ts('levelRow.botsValue', {count: bots}) : t('mapLevel.botSlotsKeep')}
                    dialogHelp={t('mapLevel.botSlotsHelp')}
                >
                    <BotSlotsPanel store={store} />
                </LevelDialogRow>
                <LevelDialogRow
                    row="carry-on-back"
                    icon={Backpack}
                    tone="neutral"
                    label={ts('levelRow.carryOnBack')}
                    value={carryOnBack ? ts('levelRow.carryOnBackValue', {count: carryOnBack}) : ts('systemObjects.vanilla')}
                    dialogHelp={t('mapLevel.carryOnBack.help')}
                >
                    <CarryOnBackPanel store={store} />
                </LevelDialogRow>
                <LevelDialogRow
                    row="cargo"
                    icon={Package}
                    tone="neutral"
                    label={ts('levelRow.cargo')}
                    value={cargo ? ts('levelRow.set') : ts('systemObjects.vanilla')}
                    dialogHelp={levelSystemObjectHelp('elevator-cargo')}
                >
                    <LevelSystemObjectEditor store={store} kind="elevator-cargo" />
                </LevelDialogRow>
                <LevelDialogRow
                    row="balance"
                    icon={Scale}
                    tone="accent"
                    label={t('mapLevel.doorBalance.title')}
                    value={t('mapLevel.doorBalance.rowValue')}
                    size="xl"
                    flush
                >
                    <ExpeditionBalancePanel store={store} />
                </LevelDialogRow>
                <JumpLine
                    icon={<ScanSearch />}
                    label={ts('startup.analysis')}
                    detail={ts('startup.analysisWhere')}
                    onClick={openAnalysis}
                    data-startup-analysis=""
                />
            </PanelCard>
            {devices.length ? (
                <PanelCard
                    icon={Cpu}
                    tone="mechanism"
                    title={ts('startup.devices')}
                    meta={ts('startup.devicesCount', {count: devices.length})}
                    data-startup-devices=""
                >
                    {devices.map(object => {
                        const zoneId = systemObjectZoneId(project, object);
                        return (
                            <JumpLine
                                key={object.id}
                                icon={<Cpu />}
                                label={object.name}
                                detail={[ts('systemObjects.kinds.' + object.kind), zoneId ? zoneTitle(project, zoneId) : ''].filter(Boolean).join(' · ')}
                                onClick={() =>
                                    void store.focusSelection(
                                        object.roomId
                                            ? {id: object.id, type: 'system-object', roomId: object.roomId}
                                            : {id: object.id, type: 'system-object', zoneId: zoneId ?? undefined}
                                    )
                                }
                            />
                        );
                    })}
                </PanelCard>
            ) : null}
        </>
    );
    return nested ? cards : <PanelStack data-panel="startup">{cards}</PanelStack>;
}
