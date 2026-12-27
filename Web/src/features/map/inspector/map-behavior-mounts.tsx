import {mapGroupProps} from '../../../forge/map/map-fields.ts';
/** 检查器（和关卡设置里整关、全体玩家）的「行为」卡：武器、敌人、地图对象共用的行为面板（`glance/behavior-panel.tsx`）。
 *  行是挂在这个对象上的行为，点开在行为覆盖层里改；标题栏一个「+」：新建（锁定到这个对象）、从官方模板新建、
 *  挂上已有的行为。终端另有每条指令的「效果」。规则与读写都在 map-behavior-host.ts 与 store 里，这里只画。 */
import {lazy, Suspense, useMemo, useState} from 'react';
import type {BehaviorInputDefinition, GraphDocument} from '../../../forge/graph-document.ts';
import type {LevelVariableChoice} from '../../../forge/map/map-variables.ts';
import {Info, Link2, Unlink, UsersRound, Zap} from 'lucide-react';
import type {LevelObjectSpec} from '../../../forge/map/map-level-objects.ts';
import {mapMountHostAllowed, mountInputValue} from '../../../forge/map/map-mounts.ts';
import {mapFeatureOfMount} from '../../../forge/map/map-features.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {Popover, PopoverContent, PopoverTitle, PopoverTrigger} from '../../../shared/ui/popover.tsx';
import {BehaviorAddButton, BehaviorRowList, type BehaviorAddActions, type BehaviorPanelRow} from '../../glance/behavior-panel.tsx';
import {documentSentence} from '../../../forge/behavior-summary.ts';
import {behaviorDisplayName} from '../../../forge/behavior-name.ts';
import type {MapState} from '../state/map-state.ts';
import {mountHostName, mountProblem} from '../../../forge/map/map-mounts.ts';
import {addressable, mountedBehaviors, type MountedBehavior} from '../map-behavior-host.ts';
import {terminalCommands} from '../../../forge/map/map-level-objects.ts';
import {objectAddress} from '../../../forge/map/map-object-host.ts';
import {openBehaviorPicker, openTemplatePicker} from './map-behavior-picker.tsx';
import {MapFieldHeading, MapPanelSection} from '../map-info.tsx';
import {errorMessage} from '../../../forge/json.ts';

const tr = (key: string, params?: Record<string, unknown>) => t('map.' + key, params as never);

const behaviorRows = (store: MapState, spec: LevelObjectSpec, mounted: MountedBehavior[]): BehaviorPanelRow[] =>
    mounted.map(row => {
        const document = row.document;
        const owner = row.feature ? mapFeatureOfMount(store.doc.project!, row.mount.id) : null;
        const detail = row.command
            ? t('mapInspector.behaviorHostCommand', {command: row.command})
            : (row.event ?? (owner ? t('mapFeatures.belongsTo', {name: owner.name}) : row.feature ? t('mapInspector.behaviorHostFeature') : undefined));
        return {
            key: row.mount.id,
            name: behaviorDisplayName(row),
            summary: document ? documentSentence(document) : t('glance.behavior.missingDefinition'),
            detail,
            problem: (document ? mountProblem(spec, document) : null) ?? undefined,
            open: document ? () => void store.openObjectBehavior(spec, {documentId: document.id}) : undefined,
            remove: row.feature
                ? undefined
                : () => void store.undoableDelete(tr('deletedNamed', {name: behaviorDisplayName(row)}), () => store.unmountBehavior(row.mount.id))
        };
    });

export const mapBehaviorCount = (store: MapState, spec: LevelObjectSpec) => mountedBehaviors(store.doc.project!, spec).length;

/** 给这个对象加行为的三种入口（新建、从模板新建、挂上已有的）；对象挂不了行为时三项都没有。
 *  「当…时做…」的添加弹窗和关卡设置里的行为卡共用这一份。 */
export function behaviorAddActions(store: MapState, spec: LevelObjectSpec): BehaviorAddActions {
    if (spec.category === 'zone' || !mapMountHostAllowed(spec.category)) return {};
    const project = store.doc.project!,
        located = addressable(spec.category) ? objectAddress(project, spec) : null;
    const address = located && 'address' in located ? located.address : null,
        level = spec.category === 'level';
    return {
        create: address || level ? () => void store.openObjectBehavior(spec) : undefined,
        template: address || level ? () => openTemplatePicker(store, spec) : undefined,
        pick: () => openBehaviorPicker(store, spec)
    };
}
function MapBehaviorAdd({store, spec}: {store: MapState; spec: LevelObjectSpec}) {
    const actions = behaviorAddActions(store, spec);
    if (!actions.create && !actions.template && !actions.pick) return null;
    return <BehaviorAddButton host={mountHostName(spec)} size="icon-xs" actions={actions} />;
}

/** 与原版事件共用一张列表时，保留行为自己的打开、卸下和阻断信息；带「要填的空」的行为，这处挂载的值就填在它那一行下面。 */
export function MapBehaviorTriggerRows({store, spec, filter}: {store: MapState; spec: LevelObjectSpec; filter?: (row: MountedBehavior) => boolean}) {
    const all = mountedBehaviors(store.doc.project!, spec),
        mounted = filter ? all.filter(filter) : all,
        rows = behaviorRows(store, spec, mounted);
    return (
        <>
            {rows.length ? (
                <div className="map-saved-effects" data-behavior-rows={rows.length} data-map-object-behaviors={spec.category}>
                    {rows.map(row => (
                        <section className="map-saved-effect" data-behavior-row={row.key} data-problem={row.problem ? '' : undefined} key={row.key}>
                            <div className="map-saved-effect-row">
                                <button type="button" disabled={!row.open} data-behavior-open={row.open ? row.key : undefined} onClick={row.open}>
                                    <span className="map-saved-effect-timing">{row.detail ?? tr('behaviorHostTitle')}</span>
                                    <strong>{row.name}</strong>
                                    <span>{row.summary}</span>
                                </button>
                                {row.remove ? (
                                    <IconButton
                                        variant="destructive-ghost"
                                        size="icon-xs"
                                        label={t('glance.behavior.remove', {name: row.name})}
                                        icon={<Unlink />}
                                        data-behavior-remove={row.key}
                                        onClick={row.remove}
                                    />
                                ) : null}
                            </div>
                            {row.problem ? (
                                <button
                                    type="button"
                                    disabled={!row.open}
                                    onClick={row.open}
                                    className="m-0 cursor-pointer rounded-key pb-2 text-left text-ui-sm text-warn underline decoration-dotted underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-warn disabled:cursor-default"
                                    data-behavior-problem=""
                                >
                                    {row.problem}
                                </button>
                            ) : null}
                            {mapFeatureOfMount(store.doc.project!, row.key) ? (
                                <Button
                                    type="button"
                                    size="xs"
                                    variant="ghost"
                                    className="mb-1 justify-self-start"
                                    data-mechanism-open={row.key}
                                    onClick={() => store.view.openMechanism(mapFeatureOfMount(store.doc.project!, row.key)!.id)}
                                >
                                    {t('mapFeatures.openMechanism')}
                                </Button>
                            ) : null}
                            <MapMountInputs store={store} rows={mounted.filter(item => item.mount.id === row.key)} />
                        </section>
                    ))}
                </div>
            ) : null}
        </>
    );
}

/** 挂在这里、带「要填的空」的行为：每个空在这处挂载上各填各的值，字段控件与行为画布里同一个，值只写进这条挂载。
 *  字段控件随行为编辑器一起按需加载。 */
const MountInputFields = lazy(async () => {
    const [{BehaviorInputField}, {HostLevelContext}, {LevelVariableBinderContext}] = await Promise.all([
        import('../../logic/logic-inspector.tsx'),
        import('../../logic/logic-address-field.tsx'),
        import('../../logic/logic-variable-field.tsx')
    ]);
    return {
        default: function MountInputFields({store, rows}: {store: MapState; rows: MountedBehavior[]}) {
            const project = store.doc.project!;
            // 行为里的关卡变量名在这里选：登记写进这一关（同一份行为挂在几处时，几处共用这条登记）。
            const binder = useMemo(
                () => ({
                    project,
                    bind: (document: GraphDocument, node: string, choice: LevelVariableChoice) => {
                        try {
                            store.bindBehaviorVariable(document.id, node, choice);
                        } catch (error) {
                            store.report(error);
                        }
                    }
                }),
                [project, store]
            );
            return (
                <HostLevelContext.Provider value={project}>
                    <LevelVariableBinderContext.Provider value={binder}>
                        {rows.map(({mount, document}) => {
                            if (!document?.inputs?.length) return null;
                            const field = (input: BehaviorInputDefinition) => (
                                <div key={input.id} className="grid gap-1" data-mount-input={input.id}>
                                    <BehaviorInputField
                                        document={document}
                                        input={input}
                                        value={mountInputValue(document, mount, input)}
                                        disabled={false}
                                        onChange={value => store.setMountInput(mount.id, input.id, value)}
                                        onError={error => store.message('refused', {detail: errorMessage(error)})}
                                    />
                                    {mount.inputs && Object.hasOwn(mount.inputs, input.id) ? (
                                        <Button
                                            type="button"
                                            size="xs"
                                            variant="destructive-ghost"
                                            className="justify-self-start"
                                            data-mount-input-reset={input.id}
                                            onClick={() => store.setMountInput(mount.id, input.id, undefined)}
                                        >
                                            {t('mapInspector.mountInputReset')}
                                        </Button>
                                    ) : null}
                                </div>
                            );
                            const tuning = document.inputs.filter(input => input.advanced);
                            return (
                                <div key={mount.id} className="grid gap-1" data-mount-inputs={mount.id}>
                                    {document.inputs.filter(input => !input.advanced).map(field)}
                                    {tuning.length ? (
                                        <Popover>
                                            <PopoverTrigger
                                                render={
                                                    <IconButton
                                                        size="icon-xs"
                                                        variant="ghost"
                                                        className="justify-self-start"
                                                        label={t('mapInspector.mountInputTuning')}
                                                        icon={<Info />}
                                                        data-mount-input-tuning={mount.id}
                                                    />
                                                }
                                            />
                                            <PopoverContent side="left" align="start" className="grid max-h-[70vh] gap-1 overflow-y-auto p-2">
                                                <PopoverTitle>{t('mapInspector.mountInputTuning')}</PopoverTitle>
                                                {tuning.map(field)}
                                            </PopoverContent>
                                        </Popover>
                                    ) : null}
                                </div>
                            );
                        })}
                    </LevelVariableBinderContext.Provider>
                </HostLevelContext.Provider>
            );
        }
    };
});
function MapMountInputs({store, rows}: {store: MapState; rows: MountedBehavior[]}) {
    const filled = rows.filter(row => row.document?.inputs?.length);
    if (!filled.length) return null;
    return (
        <Suspense fallback={null}>
            <MountInputFields store={store} rows={filled} />
        </Suspense>
    );
}

export function MapObjectBehaviors({store, spec, triggerList = false}: {store: MapState; spec: LevelObjectSpec; triggerList?: boolean}) {
    const [addingWave, setAddingWave] = useState(false);
    const project = store.doc.project!;
    const mounted = mountedBehaviors(project, spec);
    const located = addressable(spec.category) ? objectAddress(project, spec) : null;
    const address = located && 'address' in located ? located.address : null;
    const commands = spec.category === 'terminal' ? terminalCommands(project, spec.target) : [];
    if (!mapMountHostAllowed(spec.category)) return null;
    const players = spec.category === 'player',
        level = spec.category === 'level';
    const help = level
        ? t('mapInspector.behaviorHostLevelHelp')
        : players
          ? t('mapInspector.behaviorHostPlayersHelp')
          : address
            ? t('mapInspector.behaviorHostHelp')
            : located && 'reason' in located
              ? located.reason
              : tr('behaviorHostLibraryOnly');
    const rows = behaviorRows(store, spec, mounted);
    // 全体玩家和整关并排放在关卡设置里：标题说出宿主，免得两个都叫「行为」。
    return (
        <MapPanelSection
            title={
                triggerList ? t('mapInspector.triggerList') : level ? t('common.kind.level') : tr(players ? 'behaviorHostPlayersTitle' : 'behaviorHostTitle')
            }
            icon={triggerList ? <Zap /> : players ? <UsersRound /> : <Link2 />}
            help={triggerList ? t('mapInspector.triggerListHelp') : help}
            count={level || players ? mounted.length : mounted.length || undefined}
            data-map-object-behaviors={spec.category}
            actions={<MapBehaviorAdd store={store} spec={spec} />}
        >
            {spec.category === 'trigger_zone' && triggerList ? (
                <div className="grid gap-1 py-2" data-trigger-wave-shortcut="">
                    <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        className="justify-self-start"
                        disabled={addingWave}
                        data-trigger-wave-quick=""
                        onClick={() => {
                            setAddingWave(true);
                            void store.quickTriggerWave(spec).finally(() => setAddingWave(false));
                        }}
                    >
                        {t('mapInspector.quickTriggerWave')}
                    </Button>
                    <p className="m-0 text-ui-sm text-fg-3">{t('mapInspector.quickTriggerWaveSource')}</p>
                </div>
            ) : null}
            {triggerList ? (
                <div className="map-zone-event-list" data-map-trigger-list="">
                    <MapBehaviorTriggerRows store={store} spec={spec} />
                </div>
            ) : (
                (rows.length > 0 || (!level && !players)) && <BehaviorRowList rows={rows} empty={t('mapInspector.behaviorHostEmpty')} />
            )}
            {triggerList && !mounted.length && !commands.length ? <p className="map-panel-empty">{t('mapInspector.triggerListEmpty')}</p> : null}
            {triggerList ? null : <MapMountInputs store={store} rows={mounted} />}
            {address && commands.length ? (
                <div className="grid gap-1" data-behavior-commands>
                    <MapFieldHeading {...mapGroupProps('mapInspector.behaviorHostCommands')} />
                    <ul className="map-row-list">
                        {commands.map(command => (
                            <li key={command}>
                                <span className="map-row-main">
                                    <code>{command}</code>
                                </span>
                                <span className="map-row-actions">
                                    <Button
                                        size="sm"
                                        variant="secondary"
                                        data-behavior-command={command}
                                        onClick={() => void store.openObjectBehavior(spec, {command})}
                                    >
                                        {t('mapInspector.behaviorHostEffect')}
                                    </Button>
                                </span>
                            </li>
                        ))}
                    </ul>
                </div>
            ) : null}
        </MapPanelSection>
    );
}
