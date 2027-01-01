/** 对象自己的标准时机，各一行，排在「当…时做…」表里（`WhenDoSection` 的 `own`）。行上的「＋」展开四组：
 *  常用效果（挂上即生效）、适合这个时机的模板（没有必填空就一下挂上，有就只填必填空）、挂上已有的行为、从空白开始（打开画布）。
 *  每一种都产出同一种锁定到这个对象的普通行为并挂上（`attachBehaviorTo`，一笔撤销），不另设设备专用的行为存储或执行器。 */
import {lazy, Suspense, useEffect, useRef, useState, type FormEvent, type ReactNode} from 'react';
import {Plus} from 'lucide-react';
import {
    addGraphNode,
    behaviorInputTargetValue,
    connectGraphNodes,
    pinGraphBindings,
    readGraphDocument,
    replaceGraphNodeInput,
    setGraphNodeInput,
    writeBehaviorInputValue,
    type GraphDocument
} from '../../../forge/graph-document.ts';
import type {JsonValue} from '../../../forge/contracts.ts';
import {withHostedMessageSender} from '../../logic/logic-message-guidance.ts';
import type {LevelObjectSpec} from '../../../forge/map/map-level-objects.ts';
import {messageIndex} from '../../../forge/map/map-message-index.ts';
import {messageLabel} from '../../../forge/map/map-connection-model.ts';
import {mapObjectChoices} from '../../../forge/map/map-object-choices.ts';
import {singleTextResource} from '../../../forge/text-resource.ts';
import type {ForgeTemplate} from '../../../forge/template-library.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {Input} from '../../../shared/ui/input.tsx';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {FieldHelp} from '../../../shared/ui/field-help.tsx';
import {SelectField} from '../../../shared/ui/select.tsx';
import {templateChoice, type TemplateChoice} from '../../logic/behavior-fit.ts';
import {pickableTemplates} from '../../logic/template-catalog.ts';
import {withArrangedCards} from '../../logic/logic-arrange.ts';
import {behaviorTarget, doorOpenCapability, mountedBehaviors, withEffectTarget} from '../map-behavior-host.ts';
import {hostRequest, objectAddress} from '../../../forge/map/map-object-host.ts';
import {MapBehaviorTriggerRows} from './map-behavior-mounts.tsx';
import {openBehaviorPicker} from './map-behavior-picker.tsx';
import {mapDeviceDeclaresTriggers, mapDeviceMoreTimings, mapDeviceTriggerOptions, mountedTimingIn, type MapDeviceTriggerKind} from './map-device-triggers.ts';
import {WhenRow} from './map-when-do.tsx';
import type {MapState} from '../state/map-state.ts';
import {mapAuthoringLanguage} from '../../../forge/map/map-authoring-language.ts';
import {sameEdition} from '../state/edition.ts';

type TriggerOption = ReturnType<typeof mapDeviceTriggerOptions>[number];
type QuickKind = 'door' | 'message' | 'lighting' | 'signal';
type QuickEffect = {kind: 'door' | 'lighting'; address: string} | {kind: 'message'; text: string};

/** Find the normal execution output after the host's built-in command or pickup gate. */
function hostedContinuation(document: GraphDocument): {node: string; port: string} {
    const trigger = document.layout.host?.trigger;
    if (!trigger) throw Error(t('mapInspector.objectTriggersBuildFailed'));
    let from = {node: trigger, port: 'next'};
    const visited = new Set<string>();
    for (;;) {
        if (visited.has(from.node)) throw Error(t('mapInspector.objectTriggersBuildFailed'));
        visited.add(from.node);
        const edge = document.graph.edges.find(edge => edge.from.node === from.node && edge.from.port === from.port);
        if (!edge) return from;
        const node = document.graph.nodes.find(node => node.id === edge.to.node);
        if (node?.capabilityId !== 'forge.control.flow.branch' || edge.to.port !== 'in') throw Error(t('mapInspector.objectTriggersBuildFailed'));
        from = {node: node.id, port: 'then'};
    }
}

/** A shortcut expands to the selector, action and wires used by the behavior canvas. */
export function withObjectQuickEffect(document: GraphDocument, effect: QuickEffect): GraphDocument {
    const from = hostedContinuation(document);
    if (effect.kind === 'message') {
        const position = document.layout.nodes[from.node];
        let next = addGraphNode(document, 'forge.selector.target.players', '', 'Viewers', {x: (position?.x ?? 80) + 340, y: (position?.y ?? 80) + 220});
        next = addGraphNode(next, 'forge.action.presentation.hud_message', '', 'Effect', {x: (position?.x ?? 80) + 680, y: position?.y ?? 80});
        next = setGraphNodeInput(next, 'Effect', 'text', singleTextResource(effect.text, mapAuthoringLanguage()) as unknown as JsonValue);
        next = connectGraphNodes(next, {from, to: {node: 'Effect', port: 'in'}});
        next = connectGraphNodes(next, {from: {node: 'Viewers', port: 'targets'}, to: {node: 'Effect', port: 'viewers'}});
        return pinGraphBindings(next);
    }
    const capability = effect.kind === 'door' ? doorOpenCapability : 'forge.action.presentation.lighting';
    const before = new Set(document.graph.nodes.map(node => node.id));
    let next = withEffectTarget(document, {address: effect.address, action: capability});
    const action = next.graph.nodes.find(node => !before.has(node.id) && node.capabilityId === capability);
    if (!action) throw Error(t('mapInspector.objectTriggersBuildFailed'));
    const incoming = next.graph.edges.find(edge => edge.to.node === action.id && edge.to.port === 'in');
    if (!incoming) throw Error(t('mapInspector.objectTriggersBuildFailed'));
    next = replaceGraphNodeInput(next, incoming, {from, to: {node: action.id, port: 'in'}});
    const updated = next.graph.nodes.find(node => node.id === action.id)!;
    updated.parameters = {
        ...updated.parameters,
        ...(effect.kind === 'door' ? {operation: 'open', bypass_policy: 'respect'} : {scope: 'zones', mode: 'toggle'})
    };
    return pinGraphBindings(next);
}

/** 这个时机能用的模板：模板锁到这个对象后，锁定的触发卡与输出口正好是这一行。 */
function timingTemplates(store: MapState, spec: LevelObjectSpec, event: TriggerOption): TemplateChoice[] {
    const target = behaviorTarget(store.doc.project!, spec);
    if (!target) return [];
    return pickableTemplates().flatMap(template => {
        const choice = templateChoice(template, target),
            host = choice.document?.layout.host;
        const capability = host && choice.document!.graph.nodes.find(node => node.id === host.trigger)?.capabilityId;
        return !choice.problem && host && capability === event.capabilityId && host.port === event.port ? [choice] : [];
    });
}
/** 模板里还没有值的必填空（对应行为里「要填的空」的 id）。 */
export const missingInputs = (template: ForgeTemplate, document: GraphDocument) =>
    template.parameters
        .filter(parameter => parameter.value === undefined && behaviorInputTargetValue(document, parameter.targets[0]) === undefined)
        .flatMap(
            parameter =>
                document.inputs
                    ?.filter(input => input.targets.some(item => JSON.stringify(item) === JSON.stringify(parameter.targets[0])))
                    .map(input => input.id) ?? []
        );

/** 模板的必填空：字段控件与行为画布里同一个，随行为编辑器按需加载。 */
export const TemplateInputs = lazy(async () => {
    const [{BehaviorInputField}, {HostLevelContext}] = await Promise.all([
        import('../../logic/logic-inspector.tsx'),
        import('../../logic/logic-address-field.tsx')
    ]);
    return {
        default: function TemplateInputs({
            store,
            document,
            ids,
            onChange
        }: {
            store: MapState;
            document: GraphDocument;
            ids: readonly string[];
            onChange: (document: GraphDocument) => void;
        }) {
            return (
                <HostLevelContext.Provider value={store.doc.project}>
                    {document.inputs
                        ?.filter(input => ids.includes(input.id))
                        .map(input => (
                            <div key={input.id} data-template-input={input.id}>
                                <BehaviorInputField
                                    document={document}
                                    input={input}
                                    value={behaviorInputTargetValue(document, input.targets[0])}
                                    disabled={false}
                                    onChange={value => {
                                        const next = structuredClone(document);
                                        for (const item of next.inputs!.find(row => row.id === input.id)!.targets) writeBehaviorInputValue(next, item, value);
                                        onChange(next);
                                    }}
                                    onError={error => store.report(error)}
                                />
                            </div>
                        ))}
                </HostLevelContext.Provider>
            );
        }
    };
});

type TemplateDraft = {choice: TemplateChoice; document: GraphDocument; missing: string[]};
interface AttachProps {
    store: MapState;
    spec: LevelObjectSpec;
    event: TriggerOption;
    busy: boolean;
    attach: (build?: (document: GraphDocument) => GraphDocument, name?: string, blank?: boolean) => void;
    attachDocument: (document: GraphDocument) => void;
}
/** 行上「＋」展开的一块：四组，各一排按钮；选中的那一项只多出它要填的字段与「挂上」。 */
function AttachPanel({store, spec, event, busy, attach, attachDocument}: AttachProps) {
    const project = store.doc.project!;
    const [quick, setQuick] = useState<QuickKind | null>(null),
        [target, setTarget] = useState(''),
        [text, setText] = useState('');
    const [template, setTemplate] = useState<TemplateDraft | null>(null);
    const [templates] = useState(() => timingTemplates(store, spec, event));
    const choices = mapObjectChoices(project);
    // 门自己的时机里不列它自己：「这扇门开了时打开这扇门」不会有任何效果。
    const doors = choices
        .filter(row => row.category === 'door' && !(spec.category === 'door' && row.objectId === spec.target))
        .map(row => ({value: row.address, label: [row.zone, row.name].filter(Boolean).join(' · ')}));
    const zones = choices.filter(row => row.category === 'zone').map(row => ({value: row.address, label: row.zone}));
    const quickLabel = (kind: QuickKind) => t(kind === 'signal' ? 'mapInspector.objectTriggersMessage' : 'mapInspector.objectTriggersEffect.' + kind);
    const quickName = (kind: QuickKind) => t('mapInspector.objectTriggersQuickName', {event: event.label, effect: quickLabel(kind)});
    const ready = quick === 'door' || quick === 'lighting' ? !!target : quick === 'message' || quick === 'signal' ? !!text.trim() : false;
    const submit = (form: FormEvent) => {
        form.preventDefault();
        if (!quick || !ready) return;
        if (quick === 'signal') attach(document => withHostedMessageSender(document, text), quickName(quick));
        else
            attach(
                document => withObjectQuickEffect(document, quick === 'message' ? {kind: 'message', text} : {kind: quick, address: target}),
                quickName(quick)
            );
    };
    const pickTemplate = async (choice: TemplateChoice) => {
        const document = structuredClone(choice.document!),
            missing = missingInputs(choice.template, document);
        if (!missing.length) {
            attachDocument(await withArrangedCards(readGraphDocument(document)));
            return;
        }
        setQuick(null);
        setTemplate({choice, document, missing});
    };
    const templateReady = !!template && !missingInputs(template.choice.template, template.document).length;
    const attachTemplate = async () => {
        if (!template || !templateReady) return;
        attachDocument(await withArrangedCards(readGraphDocument(template.document)));
    };
    const group = (id: string, label: string, children: ReactNode, help?: string) => (
        <div className="grid min-w-0 gap-1" data-attach-group={id}>
            <p className="m-0 flex items-center gap-1 text-ui-sm font-medium text-fg-3">
                {label}
                {help ? <FieldHelp text={help} /> : null}
            </p>
            <div className="flex min-w-0 flex-wrap items-center gap-1">{children}</div>
        </div>
    );
    const quickHelp =
        quick === 'door'
            ? t('mapInspector.objectTriggersDoorHelp')
            : quick === 'message'
              ? t('mapInspector.objectTriggersPromptHelp')
              : quick === 'lighting'
                ? t('mapInspector.objectTriggersLightingHelp')
                : quick === 'signal'
                  ? t('mapInspector.objectTriggersMessageHelp')
                  : undefined;
    return (
        <div className="grid min-w-0 gap-2 rounded-control border border-line bg-stage p-2" data-object-trigger-effects-panel={event.capabilityId}>
            {group(
                'quick',
                t('mapInspector.triggerPage.quick'),
                <>
                    {(['door', 'message', 'lighting', 'signal'] as const).map(kind => (
                        <Button
                            key={kind}
                            type="button"
                            size="sm"
                            variant={quick === kind ? 'secondary' : 'ghost'}
                            aria-pressed={quick === kind}
                            data-object-trigger-quick={kind}
                            disabled={busy || (kind === 'door' && !doors.length)}
                            disabledReason={kind === 'door' && !doors.length ? t('mapInspector.triggerPage.noOtherDoor') : undefined}
                            onClick={() => {
                                setTemplate(null);
                                setQuick(quick === kind ? null : kind);
                                setTarget('');
                                setText('');
                            }}
                        >
                            {quickLabel(kind)}
                        </Button>
                    ))}
                    {spec.category === 'trigger_zone' && event.capabilityId === 'forge.trigger.spatial.entered' ? (
                        <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            data-trigger-wave-quick=""
                            onClick={() => void store.quickTriggerWave(spec)}
                        >
                            {t('mapInspector.quickTriggerWave')}
                        </Button>
                    ) : null}
                </>,
                quickHelp
            )}
            {quick ? (
                <form className="grid min-w-0 gap-2" onSubmit={submit} data-object-trigger-quick-form={quick}>
                    {quick === 'door' || quick === 'lighting' ? (
                        <SelectField
                            searchable
                            label={t(quick === 'door' ? 'mapInspector.objectTriggersDoor' : 'mapInspector.objectTriggersLighting')}
                            value={target}
                            items={[
                                {value: '', label: t(quick === 'door' ? 'mapInspector.objectTriggersDoorChoose' : 'mapInspector.objectTriggersLightingChoose')},
                                ...(quick === 'door' ? doors : zones)
                            ]}
                            onValueChange={setTarget}
                        />
                    ) : (
                        <label className="grid gap-1 text-ui-sm text-fg-2">
                            {t(quick === 'message' ? 'mapInspector.objectTriggersPrompt' : 'logic.parameter.message')}
                            <Input
                                required
                                autoFocus
                                value={text}
                                disabled={busy}
                                data-object-trigger-text={quick}
                                list={quick === 'signal' ? 'object-trigger-messages' : undefined}
                                onChange={change => setText(change.target.value)}
                            />
                            {quick === 'signal' ? (
                                <datalist id="object-trigger-messages">
                                    {messageIndex(project).rows.map(row => (
                                        <option key={row.text} value={messageLabel(row.text)} />
                                    ))}
                                </datalist>
                            ) : null}
                        </label>
                    )}
                    <Button type="submit" size="sm" className="justify-self-start" disabled={busy || !ready} data-object-trigger-attach={quick}>
                        {t('mapInspector.triggerPage.attachNow')}
                    </Button>
                </form>
            ) : null}
            {group(
                'templates',
                t('mapInspector.triggerPage.templates'),
                templates.length ? (
                    templates.map(choice => (
                        <span key={choice.template.id} className="inline-flex items-center">
                            <Button
                                type="button"
                                size="sm"
                                variant={template?.choice.template.id === choice.template.id ? 'secondary' : 'ghost'}
                                disabled={busy}
                                data-object-trigger-template={choice.template.id}
                                onClick={() => pickTemplate(choice)}
                            >
                                {choice.name}
                            </Button>
                            <FieldHelp text={choice.description} />
                        </span>
                    ))
                ) : (
                    <span className="text-ui-sm text-fg-3" data-object-trigger-templates-none="">
                        {t('mapInspector.triggerPage.templatesNone')}
                    </span>
                )
            )}
            {template ? (
                <div className="grid min-w-0 gap-2" data-object-trigger-template-form={template.choice.template.id}>
                    <Suspense fallback={null}>
                        <TemplateInputs
                            store={store}
                            document={template.document}
                            ids={template.missing}
                            onChange={document => setTemplate({...template, document})}
                        />
                    </Suspense>
                    <Button
                        type="button"
                        size="sm"
                        className="justify-self-start"
                        disabled={busy || !templateReady}
                        data-object-trigger-template-attach=""
                        onClick={attachTemplate}
                    >
                        {t('mapInspector.triggerPage.attachNow')}
                    </Button>
                </div>
            ) : null}
            {group(
                'behaviors',
                t('mapInspector.triggerPage.behaviors'),
                <>
                    <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        data-object-trigger-pick={event.capabilityId}
                        onClick={() => openBehaviorPicker(store, spec)}
                    >
                        {t('glance.behavior.addExisting')}
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        data-object-trigger-blank={event.capabilityId}
                        onClick={() => attach(undefined, event.label, true)}
                    >
                        {t('mapInspector.objectTriggersBlank')}
                    </Button>
                </>
            )}
        </div>
    );
}

/** 对象自己的每个时机一行；挂在这里但不属于任何一行的行为（换过触发卡的）排在最后。 */
export function MapObjectTimingRows({store, kind, spec}: {store: MapState; kind: MapDeviceTriggerKind; spec?: LevelObjectSpec}) {
    const [open, setOpen] = useState<string | null>(null),
        [busy, setBusy] = useState(false),
        [moreOpen, setMoreOpen] = useState(false),
        active = useRef(true);
    useEffect(() => {
        active.current = true;
        return () => {
            active.current = false;
        };
    }, []);
    const hostKey = JSON.stringify([spec?.category, spec?.target]);
    useEffect(() => {
        setOpen(null);
        setMoreOpen(false);
    }, [hostKey]);
    const options = mapDeviceTriggerOptions(kind),
        project = store.doc.project!;
    if (!options.length)
        return (
            <p className="m-0 text-ui-sm text-fg-2" data-map-device-triggers={kind}>
                {t(
                    kind === 'hsu'
                        ? 'mapInspector.objectTriggersHsu'
                        : kind === 'bulkhead-controller'
                          ? 'mapInspector.objectTriggersBulkhead'
                          : mapDeviceDeclaresTriggers(kind)
                            ? 'mapInspector.objectTriggersNotReady'
                            : 'mapInspector.objectTriggersNone'
                )}
            </p>
        );
    const located = spec ? objectAddress(project, spec) : null,
        address = located && 'address' in located ? located.address : null;
    const unavailable = located && 'reason' in located ? located.reason : t('mapInspector.objectTriggersUnavailable');
    const timings = new Set(options.map(row => row.capabilityId));
    // 模板里的关卡变量默认接到本关同名的那条，没有就新建。
    const run = async (make: () => Promise<GraphDocument>, blank = false) => {
        if (!spec || busy) return;
        setBusy(true);
        try {
            const document = await make();
            if (!active.current || !sameEdition(store.doc.project, project)) return;
            const behaviorId = store.attachBehaviorTo(spec, document, 'join');
            if (!behaviorId) return;
            setOpen(null);
            if (blank) {
                store.trackBlankBehavior(behaviorId, document);
                void store.openObjectBehavior(spec, {documentId: document.id});
            }
        } catch (error) {
            if (active.current) store.report(error);
        } finally {
            if (active.current) setBusy(false);
        }
    };
    const created =
        (event: TriggerOption, build?: (document: GraphDocument) => GraphDocument, name = event.label) =>
        async () => {
            if (!spec || !address) throw Error(unavailable);
            const {hostedDocument} = await import('../../logic/logic-host.ts');
            const document = hostedDocument({...hostRequest(spec, address), event}, crypto.randomUUID(), name);
            return build ? build(document) : document;
        };
    // 少用的时机（一发子弹结算）收进「更多时机」：同一个对象上还有主要时机时才收，只有它一个时直接列出。
    const more = options.some(row => !mapDeviceMoreTimings.has(row.capabilityId)) ? options.filter(row => mapDeviceMoreTimings.has(row.capabilityId)) : [];
    const moreShown =
        moreOpen ||
        more.some(
            row =>
                open === row.capabilityId ||
                (spec && mountedBehaviors(project, spec).some(mounted => mountedTimingIn(mounted.document, timings) === row.capabilityId))
        );
    const rows = (list: TriggerOption[]) =>
        list.map(event => {
            const expanded = open === event.capabilityId;
            return (
                <WhenRow
                    key={event.capabilityId}
                    label={event.label}
                    data-object-trigger-row={event.capabilityId}
                    add={
                        <span className="inline-flex items-center gap-0.5">
                            {!address ? <FieldHelp text={unavailable} /> : null}
                            <IconButton
                                size="icon-xs"
                                variant={expanded ? 'default' : 'secondary'}
                                icon={<Plus />}
                                label={t('mapInspector.whenDo.addAt', {when: event.label})}
                                data-object-trigger={event.capabilityId}
                                disabled={!address || busy}
                                aria-expanded={expanded}
                                onClick={() => setOpen(expanded ? null : event.capabilityId)}
                            />
                        </span>
                    }
                >
                    {spec ? (
                        <MapBehaviorTriggerRows store={store} spec={spec} filter={row => mountedTimingIn(row.document, timings) === event.capabilityId} />
                    ) : null}
                    {expanded && spec ? (
                        <AttachPanel
                            store={store}
                            spec={spec}
                            event={event}
                            busy={busy}
                            attach={(build, name, blank) => void run(created(event, build, name), blank)}
                            attachDocument={document => void run(async () => document)}
                        />
                    ) : null}
                </WhenRow>
            );
        });
    return (
        <>
            {rows(options.filter(row => !more.includes(row)))}
            {more.length ? (
                moreShown ? (
                    rows(more)
                ) : (
                    <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="justify-self-start"
                        data-object-trigger-more=""
                        onClick={() => setMoreOpen(true)}
                    >
                        {t('mapInspector.triggerPage.moreTimings')}
                    </Button>
                )
            ) : null}
            {spec && mountedBehaviors(project, spec).some(row => !mountedTimingIn(row.document, timings)) ? (
                <WhenRow label={t('mapInspector.triggerPage.othersRow')} data-object-trigger-row="others">
                    <MapBehaviorTriggerRows store={store} spec={spec} filter={row => !mountedTimingIn(row.document, timings)} />
                </WhenRow>
            ) : null}
        </>
    );
}

/** 挂在对象上的行为个数（表头计数）。 */
export const mapObjectTimingCount = (store: MapState, spec: LevelObjectSpec | null | undefined) =>
    spec ? mountedBehaviors(store.doc.project!, spec).length : 0;
