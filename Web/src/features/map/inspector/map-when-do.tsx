/** 「当…时做…」：对象「触发」页唯一的一张表（门、终端、区域与其他设备共用）。每个时机一行，「＋」挨着那一行：
 *  原版时机的「＋」直接打开这个时机的原版效果编辑（写进原生事件表）；对象自己的标准时机（`MapObjectTimingRows`）的「＋」
 *  给出常用效果、模板、已有行为与空白，走行为编辑器的同一路径。时机只是同一套 Trigger / Event / Target 的入口，不另起一套触发系统。 */
import type {ReactNode} from 'react';
import {Plus, Zap, type LucideIcon} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {IconButton} from '../../../shared/ui/button.tsx';
import {openDialog} from '../../../shared/ui/dialog-host.tsx';
import {LoadingCard} from '../../../shared/ui/loading-state.tsx';
import {FieldHelp} from '../../../shared/ui/field-help.tsx';
import {DialogShellBody} from '../../../shared/editor/dialog-shell.tsx';
import {effectDialogClass} from './map-zone-event-dialog.tsx';
import {blockFor} from '../../../forge/map/map-native-lookup.ts';
import type {NativeDataBlock, NativeEditingDocument, NativeGameData} from '../../../forge/map/map-native-types.ts';
import {useMapStore, type MapState} from '../state/map-state.ts';
import {useMapSpawnData, useNativePanel} from '../state/map-panel-data.ts';
import {MapPanelSection} from '../map-info.tsx';
import {MapEffectHostContext, useMapEffectHostValue} from './map-effect-host.tsx';
import type {NativeMutate} from './map-native-editor-model.ts';

/** 弹窗里一个宿主的原生上下文：编辑视图、游戏数据与一笔原生改动。 */
export interface WhenDoContext {
    view: NativeEditingDocument;
    data: NativeGameData;
    mutate: NativeMutate;
    finish: () => void;
}
/** 表里的一行原版时机：`compose` 是它的效果编辑器，`effects` 是这个时机上已有的效果。 */
export interface WhenDoTrigger {
    id: string;
    label: string;
    icon: LucideIcon;
    /** 不阻断的状态（例如门上还没有扫描时，扫描时机不会发生）：进行旁的 ⓘ。 */
    hint?: string;
    compose: (context: WhenDoContext) => ReactNode;
    effects?: ReactNode;
}

/** 一个区域的原生落点：绑定、布局编号与布局块。 */
export function zoneNative(
    view: NativeEditingDocument,
    data: NativeGameData,
    zoneId: string
): {index: number; layoutId: number; layout: NativeDataBlock} | null {
    const binding = view.bindings.zones[zoneId],
        layoutId = binding ? view.bindings.layouts[binding.layoutId]?.id : undefined;
    const layout = layoutId === undefined ? undefined : blockFor(view, data, 'LevelLayout', layoutId);
    return binding && layoutId !== undefined && layout ? {index: binding.index, layoutId, layout} : null;
}

/** 表里的一行：时机名（不阻断的状态在 ⓘ 里）、挨着它的「＋」，下面是挂在这个时机上的东西。 */
export function WhenRow({
    icon: Icon = Zap,
    label,
    hint,
    add,
    children,
    ...data
}: {icon?: LucideIcon; label: string; hint?: string; add?: ReactNode; children?: ReactNode} & Record<`data-${string}`, string | undefined>) {
    return (
        <div className="grid min-w-0 gap-1.5 rounded-control border border-line bg-raised p-1.5" {...data}>
            <div className="flex min-w-0 items-center gap-2">
                <Icon aria-hidden="true" className="size-4 shrink-0 text-hue-behavior" />
                <span className="min-w-0 flex-1 text-ui font-medium text-fg-1 [overflow-wrap:anywhere]">{label}</span>
                {hint ? <FieldHelp text={hint} /> : null}
                {add}
            </div>
            {children}
        </div>
    );
}

/** 原版时机的效果编辑弹窗：只有这一个时机，直接是「做什么」。 */
function openWhenDo(store: MapState, trigger: () => WhenDoTrigger | undefined): void {
    void openDialog(store.signal, finish => <WhenDoDialog store={store} trigger={trigger} finish={() => finish(null)} />, {
        size: 'lg',
        className: effectDialogClass
    });
}

function WhenDoDialog({store, trigger, finish}: {store: MapState; trigger: () => WhenDoTrigger | undefined; finish: () => void}) {
    useMapStore(store, s => [s.doc.project] as const);
    const {view, data, error, mutate} = useNativePanel(store),
        host = useMapEffectHostValue(store, data, finish);
    const chosen = trigger();
    return (
        <MapEffectHostContext.Provider value={host}>
            <DialogShellBody
                title={chosen ? t('mapInspector.whenDo.titleWhen', {when: chosen.label}) : t('mapInspector.triggerList')}
                help={chosen?.hint}
                flush
            >
                <div className="flex min-h-0 flex-1 flex-col" data-when-do="compose">
                    {error ? (
                        <p role="alert" className="m-0 px-5 py-3 text-ui-sm text-danger-ink">
                            {error}
                        </p>
                    ) : !chosen ? (
                        <p role="alert" className="m-0 px-5 py-3 text-ui-sm text-danger-ink">
                            {t('map.changedProject')}
                        </p>
                    ) : view && data ? (
                        chosen.compose({view, data, mutate, finish})
                    ) : (
                        <LoadingCard label={t('mapInspector.loadingEvents')} />
                    )}
                </div>
            </DialogShellBody>
        </MapEffectHostContext.Provider>
    );
}

/** 触发页的那张表：原版时机各一行（`triggers`），再是对象自己的标准时机（`own`），最后是不属于任何一行的（`children`）。
 *  列表里改效果时也经同一个宿主保存。 */
export function WhenDoSection({
    store,
    count,
    triggers,
    own,
    children,
    ...props
}: {store: MapState; count: number; triggers: () => WhenDoTrigger[]; own?: ReactNode; children?: ReactNode} & Record<`data-${string}`, string | undefined>) {
    const {data} = useMapSpawnData(store, true),
        host = useMapEffectHostValue(store, data);
    return (
        <MapEffectHostContext.Provider value={host}>
            <MapPanelSection title={t('mapInspector.triggerList')} icon={<Zap />} count={count || undefined} {...props}>
                <div className="grid min-w-0 gap-1.5" data-when-table="">
                    {triggers().map(row => (
                        <WhenRow
                            key={row.id}
                            icon={row.icon}
                            label={row.label}
                            hint={row.hint}
                            data-when-row={row.id}
                            add={
                                <IconButton
                                    size="icon-xs"
                                    variant="secondary"
                                    icon={<Plus />}
                                    label={t('mapInspector.whenDo.addAt', {when: row.label})}
                                    data-when-do-add={row.id}
                                    onClick={() => openWhenDo(store, () => triggers().find(item => item.id === row.id))}
                                />
                            }
                        >
                            {row.effects ? (
                                <div className="map-zone-event-list" data-map-trigger-list="">
                                    {row.effects}
                                </div>
                            ) : null}
                        </WhenRow>
                    ))}
                    {own}
                    {children}
                </div>
            </MapPanelSection>
        </MapEffectHostContext.Provider>
    );
}
