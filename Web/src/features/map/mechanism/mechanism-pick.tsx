import {mapObjectChoiceSpec, mapObjectChoices} from '../../../forge/map/map-object-choices.ts';
import {roomTitle} from '../../../forge/map/map-room-title.ts';
import type {LevelObjectSpec} from '../../../forge/map/map-level-objects.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {levelObjectSelection} from '../../../forge/map/map-selection.ts';
import {useMapStore, type MapState} from '../state/map-state.ts';

/** 机关面板里所有可选对象：房间用地图上显示的名字（作者起的名；没起名按「环境 · 用途」）。 */
export const mechanismObjectChoices = (store: MapState) =>
    mapObjectChoices(store.doc.project!, {roomName: room => roomTitle(store.doc.project!, room, store.doc.nativeTemplates)});

/** 在地图上点一个对象填进格子：一次性拾取。平面图点亮能填的对象，点中一个就返回它；取消或换了作品返回 null。
 *  拾取期间调用方把自己的弹窗收起来（状态留在调用方的组件里），状态条由 `MapSlotPickBar` 画。 */
export function pickMechanismObject(store: MapState, label: string, accepts: readonly string[]): Promise<LevelObjectSpec | null> {
    const project = store.doc.project;
    if (!project) return Promise.resolve(null);
    const candidates = mechanismObjectChoices(store)
        .filter(row => accepts.includes(row.category))
        .map(mapObjectChoiceSpec);
    const lit = candidates.flatMap(spec => {
        const selection = levelObjectSelection(project, spec);
        return selection ? [selection] : [];
    });
    return new Promise(resolve => {
        const finish = (spec: LevelObjectSpec | null) => {
            off();
            store.view.setHostPick(null);
            store.view.setSlotPick(null);
            resolve(spec);
        };
        const off = store.subscribe(() => {
            if (store.closed) {
                finish(null);
                return;
            }
            const selection = store.sel.selection,
                spec = selection ? store.selectionSpec(selection) : null;
            const hit = spec && candidates.find(row => row.category === spec.category && row.target === spec.target);
            if (hit) finish(hit);
        });
        store.view.setSlotPick({label, cancel: () => finish(null)});
        store.view.setHostPick(lit);
        void store.clearSelection();
    });
}

/** 拾取时的提示条：说明点什么，旁边一个取消。 */
export function MapSlotPickBar({store}: {store: MapState}) {
    const [pick] = useMapStore(store, s => [s.view.slotPick] as const);
    if (!pick) return null;
    return (
        <div
            role="status"
            data-slot-pick=""
            className="fixed inset-x-0 top-16 z-[60] mx-auto flex w-fit max-w-[90vw] items-center gap-3 rounded-control border border-line bg-panel px-3 py-2 shadow-lg"
        >
            <span className="min-w-0 text-ui-sm text-fg-1 [overflow-wrap:anywhere]">{t('mapFeatures.pickStatus', {slot: pick.label})}</span>
            <Button size="sm" variant="ghost" data-slot-pick-cancel="" onClick={pick.cancel}>
                {t('mapFeatures.pickCancel')}
            </Button>
        </div>
    );
}
