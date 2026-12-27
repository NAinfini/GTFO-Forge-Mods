/** 右栏检查器的统一骨架：头部（`map-inspector-header.tsx`）加三页——设置、触发、关联。
 *
 *  设置：这个对象自己的字段。要反复微调的值（位置、朝向、缩放、颜色、亮度）和只有一两项的设置直接放在页里，
 *  画布与 3D 预览跟着变；只有成表的内容（区域里的东西、终端指令、日志）和全部原版参数才是一行摘要、点开弹窗。
 *  触发：给这个对象挂行为的唯一入口（`map-trigger-page.tsx`）。关联：它连着谁、谁用到了它（`map-relations-page.tsx`），
 *  没有关联时这一页不出现。选中多项时只有一页「已选 N 项」（`map-multi-selection.tsx`）。
 *  没选中东西时外壳画关卡概览，不经过这里。 */
import {useEffect, useSyncExternalStore} from 'react';
import {ChevronRight, Leaf, RefreshCw} from 'lucide-react';
import {getLanguage, onLanguageChange, t} from '../../../shared/i18n/i18n.ts';
import type {InspectorPage} from '../../../shared/editor/inspector.tsx';
import {PanelBody, PanelSection} from '../../../shared/ui/panel-section.tsx';
import {SummaryGroup} from '../../../shared/ui/summary-row.tsx';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {nativeObjects} from '../../../forge/map/map-native-values.ts';
import type {MapZone} from '../../../forge/map/map-types.ts';
import {authoringFields, useMapStore, type MapState} from '../state/map-state.ts';
import {inspectorKind, inspectorSettingsPages} from './map-inspector.tsx';
import {useMapSpawnData} from '../state/map-panel-data.ts';
import {zoneSections} from '../outline/map-placement-panel.tsx';
import {PlacedModelPanel} from './map-placed-model-panel.tsx';
import {ZoneMoreSettings} from './map-more-settings.tsx';
import {levelRowOf} from './map-inspector-slot.ts';
import {ObjectRow} from './map-object-row.tsx';
import {MapZoneAppearance, MapZoneEnvironment, MapZoneRespawnAndScans} from '../map-zone-summary.tsx';
import {MapTriggerPage, interactionAppearanceModel, mapTriggerCount} from './map-trigger-page.tsx';
import {MapRelationsPage, mapRelationCount} from './map-relations-page.tsx';
import {MapMultiSelection, multiSelections} from './map-multi-selection.tsx';

/** `keys` 是外壳的选中键（`encodeSelection`）；多于一项时是「已选 N 项」。 */
export function mapInspectorPages(store: MapState, keys: readonly string[] = []): InspectorPage[] {
    const project = store.doc.project,
        selection = store.sel.selection;
    if (!project || !selection) return [];
    if (multiSelections(keys).length > 1) return [{id: 'settings', render: () => <MapMultiSelection store={store} />}];
    const triggers: InspectorPage = {
        id: 'triggers',
        count: mapTriggerCount(store),
        render: () => (
            <Live store={store}>
                <MapTriggerPage store={store} />
            </Live>
        )
    };
    // 关卡清单里的一行：场景扫描只有它自己的行为；增援波次是设置加行为。
    if (selection.type === 'level-row') {
        if (levelRowOf(selection, 'scans') !== null) return [triggers];
        const wave = project.waves?.some(row => row.id === levelRowOf(selection, 'reinforcements'));
        return [{id: 'settings', render: () => <MapSettingsPage store={store} />}, ...(wave ? [triggers] : [])];
    }
    const relations = mapRelationCount(store);
    return [
        {id: 'settings', render: () => <MapSettingsPage store={store} />},
        triggers,
        ...(relations
            ? [
                  {
                      id: 'relations' as const,
                      count: relations,
                      render: () => (
                          <Live store={store}>
                              <MapRelationsPage store={store} />
                          </Live>
                      )
                  }
              ]
            : [])
    ];
}

/** 页随工程、选中和语言重画。 */
function Live({store, children}: {store: MapState; children: React.ReactNode}) {
    useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    useMapStore(store, s => [...authoringFields(s), s.sel.inspectorTab, s.sel.relationKey] as const);
    return children;
}

function MapSettingsPage({store}: {store: MapState}) {
    useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    useMapStore(store, s => [...authoringFields(s), s.sel.inspectorTab, s.view.sectionRequest, s.view.revealSection] as const);
    const project = store.doc.project,
        selection = store.sel.selection;
    if (!project || !selection) return null;
    const kind = inspectorKind(store),
        pages = inspectorSettingsPages(store);
    const zone = selection.type === 'zone' ? project.zones.find(row => row.id === selection.id) : undefined;
    const model = interactionAppearanceModel(store, selection);
    // 字段多的对象（目标、系统对象、触发区）在同一页按任务分组：组名是组的标题，组与组之间只有间距。
    return (
        <PanelBody id="map-inspector" data-map-inspector={kind}>
            {pages.length > 1
                ? pages.map(group =>
                      group.id === 'more' || group.id === 'settings' ? (
                          <div key={group.id} className="grid min-w-0" data-settings-group={group.id}>
                              {group.content}
                          </div>
                      ) : group.id === 'text' ? (
                          <details key={group.id} data-settings-group={group.id}>
                              <summary className="cursor-pointer py-1 text-ui font-semibold text-fg-2 hover:text-fg-1">
                                  {t('mapShell.settingsTabs.text')}
                              </summary>
                              {group.content}
                          </details>
                      ) : (
                          <PanelSection key={group.id} title={t('mapShell.settingsTabs.' + group.id)} data-settings-group={group.id}>
                              {group.content}
                          </PanelSection>
                      )
                  )
                : (pages[0]?.content ?? null)}
            {zone ? <ZoneSettingsRows store={store} zone={zone} /> : null}
            {/* 交互装置的外形是一件摆放模型：位置、朝向、缩放、颜色常要微调，直接在这里改，画布跟着变。 */}
            {model ? (
                <PanelSection variant="card" title={t('mapAdd.appearance')} data-interaction-appearance={model.id}>
                    <PlacedModelPanel store={store} modelId={model.id} />
                </PanelSection>
            ) : null}
        </PanelBody>
    );
}

/** 区域设置：区域内容（敌人、物资、任务物品、终端、触发区域、系统对象各一节，列表直接在页里）、重生与扫描、区域灯光（直接改）、环境（成表，点开）、全部原版参数。 */
function ZoneSettingsRows({store, zone}: {store: MapState; zone: MapZone}) {
    const project = store.doc.project!,
        {data, error} = useMapSpawnData(store);
    useZoneSectionRequest(store);
    const object = zoneTitle(project, zone.id),
        label = (key: string, params?: Record<string, unknown>) => t('mapInspector.objectRow.zone.' + key, params as never);
    const scans = nativeObjects(zone.nativeFields.WorldEventChainedPuzzleDatas).length;
    return (
        <>
            <div className="grid min-w-0 divide-y divide-line border-y border-line">
                {zoneSections(store, zone, data, error).map(row => (
                    <details key={zone.id + '/' + row.id} data-zone-section={row.id} className="group/zone min-w-0">
                        <summary
                            className="flex min-h-9 cursor-pointer list-none items-center gap-2 rounded-control px-1.5 text-ui text-fg-1 hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                            title={row.help}
                            onDragEnter={event => {
                                event.currentTarget.parentElement?.setAttribute('open', '');
                            }}
                        >
                            <row.icon className={'size-4 text-hue-' + row.tone} aria-hidden="true" />
                            <span className="min-w-0 flex-1">{row.title}</span>
                            <span className="text-ui-sm tabular-nums text-fg-3">{row.count ?? '…'}</span>
                            <ChevronRight className="size-3.5 text-fg-3 group-open/zone:rotate-90" aria-hidden="true" />
                        </summary>
                        <div className="grid min-w-0 px-1 pb-2" data-zone-content={row.id}>
                            {row.body}
                        </div>
                    </details>
                ))}
            </div>
            <SummaryGroup>
                <ObjectRow
                    id="zone-native"
                    object={object}
                    icon={RefreshCw}
                    tone="enemy"
                    label={label('respawn')}
                    value={label('respawnValue', {count: scans})}
                >
                    <MapZoneRespawnAndScans store={store} />
                </ObjectRow>
                <ObjectRow
                    id="zone-environment"
                    object={object}
                    icon={Leaf}
                    tone="map"
                    label={label('environment')}
                    value={label('environmentValue', {count: nativeObjects(zone.nativeFields.DisinfectionStationPlacements).length})}
                >
                    <MapZoneEnvironment store={store} />
                </ObjectRow>
            </SummaryGroup>
            <div className="grid min-w-0" data-zone-lighting={zone.id}>
                <MapZoneAppearance store={store} />
            </div>
            <ZoneMoreSettings store={store} zoneId={zone.id} />
        </>
    );
}

/** 已经接住的「打开区域内容」请求号：区域设置页换区域重新挂上时不再打开一次。 */
const handledSectionRequests = new WeakMap<MapState, number>();
/** 接住「打开区域的某类内容」（`openZoneSection`）：区域设置页挂上后滚到那一节。 */
function useZoneSectionRequest(store: MapState) {
    const request = store.view.revealSection,
        section = store.view.sectionRequest;
    useEffect(() => {
        if (!request || handledSectionRequests.get(store) === request) return;
        let frame = 0,
            tries = 0;
        const attempt = () => {
            if (store.view.revealSection !== request) return;
            const target = document.querySelector<HTMLDetailsElement>(`[data-zone-section="${section}"]`);
            if (target) {
                target.open = true;
                target.scrollIntoView({block: 'start', behavior: 'smooth'});
                target.querySelector('summary')?.focus({preventScroll: true});
                handledSectionRequests.set(store, request);
                return;
            }
            if (++tries < 60) frame = requestAnimationFrame(attempt);
        };
        frame = requestAnimationFrame(attempt);
        return () => cancelAnimationFrame(frame);
    }, [store, request, section]);
}
