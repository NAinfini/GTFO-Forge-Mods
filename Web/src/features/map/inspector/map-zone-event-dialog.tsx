import {useNativePanel} from '../state/map-panel-data.ts';
import {useState, useRef} from 'react';
import {t} from '../../../shared/i18n/i18n.ts';
import {openDialog} from '../../../shared/ui/dialog-host.tsx';
import {DialogShellBody} from '../../../shared/editor/dialog-shell.tsx';
import {blockFor} from '../../../forge/map/map-native-lookup.ts';
import {nativeNumber, nativeObject} from '../../../forge/map/map-native-values.ts';
import {doorTriggers, zoneTriggers} from '../../../forge/map/map-native-audio.ts';
import {TerminalCommandEditor, type NativeEditorScope} from './map-native-zone.tsx';
import {MapEffectHostContext, useMapEffectHostValue} from './map-effect-host.tsx';
import type {MapState} from '../state/map-state.ts';
import {errorMessage} from '../../../forge/json.ts';
/** 区域里一个原生时机的事件：终端指令（`terminal`，给一台终端加指令或给某条指令追加效果）、区域入口门的时机或区域自己的时机。
 *  时机已经选定，弹窗里只挑效果。 */
export type ZoneEventTarget = (
    | {trigger: 'terminal'; terminalIndex: number; appendTo?: string}
    | {trigger: (typeof doorTriggers)[number][0] | (typeof zoneTriggers)[number][0]; sourceChoices?: readonly string[]}
) & {targetZoneId?: string; action?: 'open-door' | 'lights-zone' | 'fog'};
function EffectDialog({store, zoneId, target, finish}: {store: MapState; zoneId: string; target: ZoneEventTarget; finish: () => void}) {
    const {view, data, error, mutate} = useNativePanel(store),
        [taskError, setTaskError] = useState(''),
        state = useRef({}),
        host = useMapEffectHostValue(store, data, finish);
    const binding = view?.bindings.zones[zoneId],
        layoutId = binding ? view?.bindings.layouts[binding.layoutId]?.id : undefined;
    const layout = view && data && layoutId !== undefined ? blockFor(view, data, 'LevelLayout', layoutId) : null;
    const targetBinding = target.targetZoneId ? view?.bindings.zones[target.targetZoneId] : undefined;
    const invalidTarget =
        target.targetZoneId !== undefined &&
        (!targetBinding || targetBinding.layoutId !== binding?.layoutId || (target.action === 'open-door' && targetBinding.index === 0));
    const fogId =
        target.action === 'fog'
            ? nativeNumber(nativeObject(view?.level.Expedition)?.FogSettings) ||
              data?.FogSettings?.Blocks.find(block => block.internalEnabled !== false && block.persistentID > 0)?.persistentID
            : undefined;
    const initialEffect = target.action
        ? {
              action: target.action,
              targetZone: targetBinding?.index,
              ...(target.action === 'lights-zone' ? {enabled: true, seconds: 0} : {}),
              ...(fogId ? {fogId} : {})
          }
        : undefined;
    const scope: NativeEditorScope | undefined = binding
        ? target.trigger === 'terminal'
            ? {zoneIndex: binding.index, terminalIndex: target.terminalIndex, appendTo: target.appendTo, triggers: ['terminal'], initialEffect}
            : {zoneIndex: binding.index, triggers: [target.trigger], sourceChoices: target.sourceChoices, initialEffect}
        : undefined;
    const timing = target.trigger === 'terminal' ? null : [...doorTriggers, ...zoneTriggers].find(row => row[0] === target.trigger)!;
    const title = timing ? t(timing[1]) : t(target.trigger === 'terminal' && target.appendTo !== undefined ? 'mapShell.addEffect' : 'mapShell.addCommand');
    const noDoor = doorTriggers.some(([key]) => key === target.trigger) && binding?.index === 0;
    return (
        <MapEffectHostContext.Provider value={host}>
            <DialogShellBody title={title} flush>
                {error || taskError || noDoor || invalidTarget ? (
                    <p role="alert" className="m-0 px-5 py-3 text-ui-sm text-danger-ink">
                        {error || taskError || (noDoor ? t('mapGameUi.theTargetZoneHasNoEntranceSecurityDoor') : t('mapCanvas.nativeTargetSameLayer'))}
                    </p>
                ) : null}
                {view && data && layout && layoutId !== undefined && scope && !noDoor && !invalidTarget ? (
                    <TerminalCommandEditor
                        project={store.doc.project!}
                        game={view}
                        data={data}
                        layoutId={layoutId}
                        layout={layout}
                        scope={scope}
                        state={state.current}
                        onCancel={finish}
                        onSaved={finish}
                        run={run => {
                            try {
                                run();
                            } catch (error) {
                                setTaskError(errorMessage(error));
                            }
                        }}
                        mutate={edit => {
                            const ok = mutate(edit);
                            if (ok) finish();
                            return ok;
                        }}
                    />
                ) : null}
            </DialogShellBody>
        </MapEffectHostContext.Provider>
    );
}
/** 「做什么」弹窗的外框：全站那一个标题栏，正文是效果编辑器自己的左右两栏和保存条。 */
export const effectDialogClass = 'map-effect-dialog flex w-full flex-col gap-0 overflow-hidden p-0';
export const openZoneEventDialog = (store: MapState, zoneId: string, target: ZoneEventTarget) =>
    void openDialog(store.signal, finish => <EffectDialog store={store} zoneId={zoneId} target={target} finish={() => finish(null)} />, {
        size: 'lg',
        className: effectDialogClass
    });
