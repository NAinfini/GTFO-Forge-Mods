import {mapGroupProps} from '../../../forge/map/map-fields.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {Tabs, TabsContent, TabsList, TabsTrigger} from '../../../shared/ui/tabs.tsx';
import {ObjectiveDetail} from '../inspector/map-objective-inspector.tsx';
import {objectiveKey} from '../../../forge/map/map-objective-zones.ts';
import {NativeAuthoring, NativeSidebar} from '../inspector/map-native-editor.tsx';
import {ObjectiveLayersPanel} from './map-objective-layers.tsx';
import {authoringFields, useMapStore, type MapState} from '../state/map-state.ts';
import {MapTaskFlowReturn, MapTaskNeeds} from '../map-task-flow.tsx';
import type {MapGoalTab} from '../state/map-view.ts';

/** 目标与撤离弹窗：两页——做什么任务，任务物放在哪。别处「去设置目标 / 任务物」翻到对应那一页。
 *  「任务」页左右两栏：左边三层和各层的任务列表，右边选中那一项任务的全部设置（和检查器里同一套组件）；窄屏上下排。
 *  编辑都在弹窗里完成，选哪一项只是弹窗自己的当前项（`controller.objectiveTarget`），不动画布与检查器的选中。 */
export function ObjectivesDialogBody({store}: {store: MapState}) {
    useMapStore(store, s => [...authoringFields(s), s.view.goalTab] as const);
    if (!store.doc.project) return null;
    const tab: Exclude<MapGoalTab, 'exit'> = store.view.goalTab === 'placement' ? 'placement' : 'task';
    return (
        <Tabs
            size="sm"
            value={tab}
            onValueChange={value => {
                store.view.goalTab = value as MapGoalTab;
                store.emit();
            }}
            className="min-h-0 min-w-0 flex-1 gap-0"
        >
            <div className="grid shrink-0 gap-2 px-4 pt-2">
                <MapTaskFlowReturn store={store} />
                <TabsList aria-label={t('mapShell.levelRow.objectives')}>
                    <TabsTrigger value="task" data-goal-tab="task">
                        {mapGroupProps('mapLevel.objectivesSection').title}
                    </TabsTrigger>
                    <TabsTrigger value="placement" data-goal-tab="placement">
                        {mapGroupProps('mapLevel.goalPlacement').title}
                    </TabsTrigger>
                </TabsList>
            </div>
            <TabsContent value="task" className="flex min-h-0 flex-1 flex-col">
                <NativeAuthoring store={store}>
                    {({controller}) => (
                        <div className="map-list-detail map-objective-split">
                            <aside className="map-list-detail-list" aria-label={mapGroupProps('mapLevel.objectivesSection').title}>
                                <div
                                    className="map-list-detail-groups grid content-start gap-3 p-3"
                                    data-level-section="objectives"
                                    data-goal-section="task"
                                    data-editor-field="goal-task"
                                >
                                    <ObjectiveLayersPanel store={store} />
                                </div>
                            </aside>
                            <ObjectiveDetail store={store} id={objectiveKey(controller.objectiveTarget)} />
                        </div>
                    )}
                </NativeAuthoring>
            </TabsContent>
            <TabsContent value="placement" className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
                <div className="grid min-w-0 gap-3" data-goal-section="placement">
                    <NativeSidebar store={store} section="objective-placement" />
                    <NativeAuthoring store={store}>{({controller}) => <MapTaskNeeds store={store} target={controller.objectiveTarget} />}</NativeAuthoring>
                </div>
            </TabsContent>
        </Tabs>
    );
}
