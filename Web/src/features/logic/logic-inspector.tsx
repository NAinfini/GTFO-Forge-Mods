import {graphEnumSets, graphResourceKinds, type GraphResourceKind} from '../../forge/generated/wire.ts';
import {ColorField} from '../../shared/ui/color-field.tsx';
import {fromHex, toHex} from '../../forge/lib/color-value.ts';
import {behaviorInputLabel, forgeTemplates} from './template-catalog.ts';
import {behaviorTemplateName} from '../../forge/behavior-name.ts';
import {createContext, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode} from 'react';
import {useQuery} from '@tanstack/react-query';
import {
    ArrowLeft,
    ArrowRight,
    CircleAlert,
    CircleCheck,
    Copy,
    CopyPlus,
    Crosshair,
    ExternalLink,
    Frame,
    Info,
    LayoutGrid,
    Layers,
    Plus,
    Search,
    Trash2,
    TriangleAlert,
    Undo2,
    X
} from 'lucide-react';
import {behaviorHostMisfit, resolvedDocumentContracts, type BehaviorMountHost} from '../../forge/graph-document.ts';
import {doorAmountTiers} from '../../forge/damage-receivers.ts';
import {wiredReceiverKinds} from '../../forge/binding-selection.ts';
import {authoringLibrary, cardSummary} from './logic-library.ts';
import {nodeHeight, nodeWidth} from './logic-card-geometry.ts';
import {behaviorTargetMisfit} from './behavior-fit.ts';
import {ModuleChanges} from './logic-module-changes.tsx';
import {VanillaWorldObjectField} from './logic-vanilla-world-object-field.tsx';
import {vanillaWorldObjectFieldKind, vanillaTriggerKind, vanillaTriggerSelection, selectVanillaTrigger} from './logic-vanilla-world-objects.ts';
import {
    type CapabilityDefinition,
    type ForgeGraphNode,
    type GraphCostItem,
    type GraphParameter,
    type JsonValue,
    isEvaluatedTier
} from '../../forge/contracts.ts';
import {costMaximumItems} from '../../forge/card-options.ts';
import {enumMembersOf, portAcceptsLiteral, portCardinality, resolveGraphContract, unavailableReason} from '../../forge/graph-schema.ts';
import {isTickUnit, secondsFromTicks, ticksFromSeconds} from '../../forge/tick-time.ts';
import {logicPreviewIsImplemented} from '../../forge/logic-evaluator.ts';
import {audioIdFromValue, audioParameterPurpose, readableAudioCatalog, resolveAudioSelection} from '../audio/audio-selection.ts';
import {resourceReferenceFromValue, type ResourceReference} from './resource-selection.ts';
import type {CustomSound} from '../../forge/custom-sound.ts';
import {
    behaviorGateProbabilityField,
    behaviorInputTargetValue,
    compatibleBehaviorInputTargets,
    graphDocumentRegistry,
    renameBehaviorInput,
    writeBehaviorInputValue,
    type BehaviorInputDefinition,
    type BehaviorInputTarget,
    type GraphDocument
} from '../../forge/graph-document.ts';
import {
    HostWeaponContext,
    authoredResourceKind,
    loadResourceKind,
    savedLevelForScan,
    savedLevelForItem,
    savedLevelForGear,
    type ResourceFieldHost
} from './resource-data.ts';
import type {GraphAudioPurpose} from '../../forge/api-contract.ts';
import type {MapProject} from '../../forge/map/map-types.ts';
import {parseMapObjectAddress, parseMapObjectReference, type MapObjectCategory} from '../../forge/map-object-address.ts';
import {getLanguage, t} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {logicText as text} from './logic-copy.ts';
import {behaviorDisplayName} from '../../forge/behavior-name.ts';
import {logicShellText as shell} from './logic-shell-copy.ts';
import {LogicNotice} from './logic-errors.ts';
import {forgeVariableCapabilityIds} from '../../forge/variable-lowering.ts';
import {
    enumMemberName,
    nodeCopy,
    nodeNames,
    nodeOptionLabel,
    nodeParameterHelp,
    nodeParameterLabel,
    nodePortHelp,
    nodePortLabel,
    nodeTerm,
    nodeUnit
} from '../../forge/logic-node-copy.ts';
import {
    isBehaviorModule,
    isBehaviorModuleCapability,
    readBehaviorModule,
    selectionModulePorts,
    type BehaviorModulePortRow
} from '../../forge/behavior-module.ts';
import {behaviorModuleDefaultName, behaviorModuleText as moduleText} from './behavior-module-copy.ts';
import {DialogShell, useDialogNav} from '../../shared/editor/dialog-shell.tsx';
import {DialogList, DialogNavOutlet} from '../../shared/editor/dialog-layouts.tsx';
import {editorField, type SelectedObject} from '../../shared/editor/inspector.tsx';
import {SelectField} from '../../shared/ui/select.tsx';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {HelpPopover} from '../../shared/ui/help-popover.tsx';
import {Input, Textarea} from '../../shared/ui/input.tsx';
import {LogicTextField} from './logic-text-field.tsx';
import {TextTemplateField, textTemplateCapability} from './logic-text-template-field.tsx';
import {isTextResource, playerTextField} from '../../forge/text-resource.ts';
import {Kbd} from '../../shared/ui/kbd.tsx';
import {NumberField} from '../../shared/ui/number-field.tsx';
import {FieldControl, type FieldInput} from '../../shared/editor/field-control.tsx';
import {ListRow} from '../../shared/ui/list-row.tsx';
import type {MenuAction} from '../../shared/ui/menu.tsx';
import {PanelBody, PanelSection, PanelWarning, SummaryRow} from '../../shared/ui/panel-section.tsx';
import {PropertyRow, PropertyText, usePropertyControl} from '../../shared/ui/property-row.tsx';
import {cn} from '../../shared/lib/utils.ts';
import {BehaviorModuleSaveDialog, ModulePortRow} from './behavior-module-dialog.tsx';
import type {ModuleEditing} from './logic-module-changes.tsx';
import {LogicNodePreview} from './logic-node-preview.tsx';
import {LogicTargetPolicy} from './logic-target-policy.tsx';
import {inactiveInputs, inactiveParameters, settledParameter} from './logic-inactive-inputs.ts';
import {HudPlacementField} from './hud-placement-field.tsx';
import {isTerminalSlotField, TerminalSlotField} from './logic-terminal-slot-field.tsx';
import {audioFieldIndexQuery, isPlayCardSound, logicSoundSource, selectLogicGameSound, type LogicSoundSource} from './logic-sound-source.ts';
import {ToggleGroup, ToggleGroupItem} from '../../shared/ui/toggle-group.tsx';
import {literalField} from './logic-card-field.tsx';
import {forgeGraphOptionUnavailable, forgeModelTransformCapabilityIds, hudColorPattern} from '../../forge/graph.ts';
import {InspectorCardOptions} from './logic-card-options.tsx';
import {HostLevelContext, MapObjectAddressField} from './logic-address-field.tsx';
import {isMessageParameter, MessageField} from './logic-message-field.tsx';
import {LevelVariableField, useLevelVariableBinder} from './logic-variable-field.tsx';
import {
    isObjectiveChoiceField,
    objectiveExtraTimeTarget,
    objectiveInputLiterals,
    objectiveTargetHelp,
    useGlobalObjectiveTarget
} from './logic-objective-choices.ts';
import {ObjectiveChoiceField, ObjectiveExtraTimeTargetField} from './logic-objective-field.tsx';
import {AnglePairsField, FieldRow, ListField, MultiChoiceField, Vector3Field, logicDialogCap} from './logic-structured-fields.tsx';
import {ResourcePicker, resourceEntryLabel, showResourcePickerDialog} from './resource-picker-dialog.tsx';
import {cardCostAllowed, cardCostIssues, cardCostSummary, cardOptionIssueText} from './logic-card-option-rows.ts';
import {KindMark, PortMark, cardKind, focusInspectorField, kindLabel} from './logic-canvas.tsx';
import {cardField, type LogicProblem} from './logic-problems.tsx';
import type {LogicErrorTarget} from './logic-errors.ts';

/** The fields the behavior check lists as waiting for the author's choice (its pending rows), keyed like ws.missingFields.
 *  One rule, read from `behaviorProblems`: an inspector without the check has none, and every field reads as before. */
const PendingFields = createContext<ReadonlySet<string>>(new Set());
const pendingKey = (target: LogicErrorTarget) => target.node + (target.port ? ':input:' + target.port.id : ':parameter:' + target.parameter);
import {authorPorts} from './logic-wiring.ts';
import type {LogicWorkspaceState} from './logic-workspace.tsx';
import {LogicAudioPreview, LogicCustomSoundPreview} from './logic-audio-preview.tsx';

// 行为编辑器的右栏（「侧栏、检查器与弹窗」）：抬头（图标、种类、直接改名、「⋯」对象动作）由 `logicInspectorHeader`
// 给出；这里是抬头下面的页。侧栏只放一眼看懂的行：参数、输入、输出一项一行，门槛、成本、目标筛选、备注、要填的空、
// 模块接口这些会增长或带条件的内容是一行摘要，改在弹窗里。说明、连线、技术信息是默认收起的组。即改即生效，靠撤销反悔。

const parameterText = (value: JsonValue | undefined) => (value === undefined ? '' : typeof value === 'string' ? value : JSON.stringify(value));

/** 一个值收什么：类型、单位、范围、资源种类、必填，写进 ⓘ 而不是面板里的段落。 */
function parameterFacts(parameter: GraphParameter): string {
    const bounds = numberBounds(parameter);
    return [
        nodeTerm('type', parameter.type),
        bounds.unit,
        bounds.min !== undefined && '≥ ' + bounds.min,
        bounds.max !== undefined && '≤ ' + bounds.max,
        parameter.resourceKind && nodeTerm('resourceKind', parameter.resourceKind),
        parameter.required && text('required')
    ]
        .filter(Boolean)
        .join(' · ');
}
const helpText = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ') || undefined;

/** A number as its field edits it. A time field (`unit` tick) reads and writes seconds through the one tick-rate
 *  constant while the document keeps ticks; an integer steps by one and only takes whole numbers — a fraction or a
 *  value past its limits stays in the box with the reason, it is never rounded or moved into range. */
const wholeNumber = {maximumFractionDigits: 0} as const;
function numberBounds(parameter: GraphParameter) {
    const time = isTickUnit(parameter.unit),
        integer = !time && parameter.type === 'integer',
        share = parameter.unit === 'ratio_0_1' && parameter.minimum !== undefined && parameter.maximum !== undefined,
        bound = (limit: number | undefined) => (limit === undefined ? undefined : time ? secondsFromTicks(limit) : limit);
    return {
        min: bound(parameter.minimum),
        max: bound(parameter.maximum),
        step: time ? 0.1 : integer ? 1 : share ? 0.01 : undefined,
        // A 0–1 share (opacity, a fraction of a range) is felt rather than typed, so it also gets the slider.
        slider: share,
        ...(integer ? {format: wholeNumber} : {}),
        unit: time ? nodeUnit('s') : parameter.unit ? nodeUnit(parameter.unit) : undefined
    };
}
const numberShown = (parameter: GraphParameter, value: JsonValue | undefined) =>
    typeof value === 'number' ? (isTickUnit(parameter.unit) ? secondsFromTicks(value) : value) : null;
const numberStored = (parameter: GraphParameter, next: number) => (isTickUnit(parameter.unit) ? ticksFromSeconds(next) : next);
/** A new row of a collection input: zero moved into the field's bounds, an origin, empty text or no. */
function listItemBlank(parameter: GraphParameter): JsonValue {
    if (parameter.type === 'number' || parameter.type === 'integer') {
        const low = parameter.minimum,
            high = parameter.maximum;
        return low !== undefined && low > 0 ? low : high !== undefined && high < 0 ? high : 0;
    }
    return parameter.type === 'vector3' ? [0, 0, 0] : parameter.type === 'boolean' ? false : parameter.type === 'resource' ? null : '';
}
/** One member of a list of resources: the picker button of a single reference, opened per row. */
function ResourceListItem({
    kind,
    value,
    label,
    disabled,
    onChange,
    onError,
    signal,
    capabilityId,
    port
}: {
    kind: GraphResourceKind;
    value: JsonValue;
    label: string;
    disabled: boolean;
    onChange: (value: JsonValue) => void;
    onError: (error: unknown) => void;
    signal?: AbortSignal;
    capabilityId: string;
    port: string;
}) {
    const project = useContext(HostLevelContext),
        weapon = useContext(HostWeaponContext),
        own = useRef(new AbortController());
    const chosen = resourceReferenceFromValue(value) ?? null,
        {named} = useResourceRow(kind, chosen, {level: project, weapon, capabilityId, port});
    useEffect(() => () => own.current.abort(), []);
    return (
        <PickerButton
            value={resourceShown(named, chosen, kind)}
            empty={!chosen}
            disabled={disabled}
            onClick={() =>
                void (async () => {
                    const next = await showResourcePickerDialog({
                        kind,
                        name: label,
                        value: chosen ?? undefined,
                        signal: signal ?? own.current.signal,
                        project,
                        weapon,
                        capabilityId,
                        port
                    });
                    if (next) onChange(next);
                })().catch(onError)
            }
        />
    );
}
/** One row of a collection input, edited with the single value's own control (inline, in the row of that item). */
function ListItemControl({
    parameter,
    value,
    disabled,
    onChange
}: {
    parameter: GraphParameter;
    value: JsonValue;
    disabled: boolean;
    onChange: (value: JsonValue) => void;
}) {
    if (parameter.type === 'vector3') return <Vector3Field value={value} disabled={disabled} onChange={next => onChange(next ?? [0, 0, 0])} />;
    const input: FieldInput =
        parameter.type === 'number' || parameter.type === 'integer'
            ? {
                  kind: 'number',
                  ...numberBounds(parameter),
                  value: numberShown(parameter, value),
                  onValueChange: next => {
                      if (next !== null) onChange(numberStored(parameter, next));
                  }
              }
            : parameter.type === 'boolean'
              ? {
                    kind: 'choice',
                    value: String(value === true),
                    onChange: next => onChange(next === 'true'),
                    items: ['true', 'false'].map(entry => ({value: entry, label: nodeTerm('option', 'boolean.' + entry)}))
                }
              : {kind: 'text', value: typeof value === 'string' ? value : '', onChange};
    return <FieldControl input={input} label={parameter.type === 'boolean' ? nodeTerm('type', 'boolean') : undefined} disabled={disabled} />;
}

/** 选择器字段的控件：像下拉框一样的一格，写当前选中的名字，点开选择器。 */
function PickerButton({
    value,
    empty,
    disabled,
    onClick,
    data
}: {
    value: string;
    empty: boolean;
    disabled: boolean;
    onClick: () => void;
    data?: Record<`data-${string}`, string>;
}) {
    const row = usePropertyControl();
    return (
        <Button
            variant="outline"
            id={row?.id}
            aria-labelledby={row?.labelledBy}
            disabled={disabled}
            onClick={onClick}
            {...data}
            className="h-field w-full min-w-0 justify-between gap-1 px-2 font-normal"
        >
            <span className={cn('min-w-0 truncate', empty && 'text-fg-4')}>{value}</span>
            <Search aria-hidden="true" className="size-3.5 shrink-0 text-fg-3" />
        </Button>
    );
}

/** The audio catalogue names an id, per language. The field shows that name and keeps the integer id as the value. */
interface RowExtras {
    help?: string;
    menu?: readonly MenuAction[];
    warning?: string;
    warningTone?: 'info';
    width?: 'stacked';
}
function AudioParameterField({
    value,
    purpose,
    label,
    disabled,
    onChange,
    onError,
    signal,
    extras
}: {
    value: JsonValue | undefined;
    purpose: GraphAudioPurpose;
    label: string;
    disabled: boolean;
    onChange: (value: JsonValue | undefined) => void;
    onError: (error: unknown) => void;
    signal?: AbortSignal;
    extras: RowExtras;
}) {
    const own = useRef(new AbortController()),
        chosen = audioIdFromValue(value);
    useLanguage(); // the sound names are read in the current language
    const catalog = useQuery(audioFieldIndexQuery);
    const options = catalog.data ? readableAudioCatalog(catalog.data) : [];
    const reportError = useRef(onError);
    reportError.current = onError;
    useEffect(() => {
        if (catalog.error) reportError.current(catalog.error);
    }, [catalog.error]);
    const name = resolveAudioSelection(options, purpose, chosen)?.displayName ?? '';
    const selectedAudio = resolveAudioSelection(options, purpose, chosen);
    useEffect(() => () => own.current.abort(), []);
    return (
        <FieldRow label={label} {...extras}>
            <PickerButton
                value={name || (chosen === undefined ? text('unset') : String(chosen))}
                empty={chosen === undefined}
                disabled={disabled}
                data={{'data-logic-audio-id': chosen === undefined ? '' : String(chosen)}}
                onClick={() =>
                    void (async () => {
                        const {showAudioPickerDialog} = await import('../audio/audio-picker-dialog.tsx');
                        const next = await showAudioPickerDialog({purpose, name: label, value: chosen, signal: signal ?? own.current.signal});
                        if (next?.kind === 'game') onChange(next.id);
                    })().catch(onError)
                }
            />
            <LogicAudioPreview gameClip={selectedAudio?.previews[0] ?? selectedAudio?.clips[0]} disabled={disabled} onError={onError} />
        </FieldRow>
    );
}

/** 一个资源引用在它的候选表（原版表、地图波次、本关传送区域、这把武器的档案）里的名字；表里没有就是空字符串。
 *  `changed` 是表里还有同一项、但它在宿主里改过（版本不同），要重新选一次。 */
const alarmSoundCategories: readonly MapObjectCategory[] = ['door'];
function useResourceRow(
    kind: GraphResourceKind,
    chosen: ResourceReference | null,
    host: ResourceFieldHost,
    skip = false
): {named: string; changed: boolean; listed: boolean | null; reference?: ResourceReference; failed?: boolean} {
    const [row, setRow] = useState<{
            named: string;
            changed: boolean;
            listed: boolean | null;
            reference?: ResourceReference;
            failed?: boolean;
            source?: {id: string; revision: string; kind: GraphResourceKind; language: string; host: ResourceFieldHost};
        }>({named: '', changed: false, listed: null}),
        language = getLanguage();
    useEffect(() => {
        if (skip || !chosen) {
            setRow({named: '', changed: false, listed: null});
            return;
        }
        let live = true;
        const source = {id: chosen.id, revision: chosen.revision, kind, language, host};
        const read = async () => {
            if (kind === 'item' && !host.level) {
                const selected = await savedLevelForItem(chosen.id, chosen.revision);
                return loadResourceKind(kind, {...host, level: selected?.level.project, source: selected ?? undefined});
            }
            if ((kind === 'weapon' || kind === 'tool') && !host.level) {
                const selected = await savedLevelForGear(kind, chosen.id, chosen.revision);
                return loadResourceKind(kind, {...host, level: selected?.level.project, source: selected ?? undefined});
            }
            const level = kind === 'chained-puzzle' && !host.level && !/^[1-9][0-9]*$/.test(chosen.id) ? await savedLevelForScan(chosen.id) : host.level;
            return loadResourceKind(kind, {...host, level});
        };
        void read().then(
            kindTable => {
                if (!live) return;
                const exact = kindTable?.entries.find(entry => entry.id === chosen.id && entry.revision === chosen.revision),
                    same = exact ?? kindTable?.entries.find(entry => entry.id === chosen.id);
                setRow({
                    source,
                    named: same ? resourceEntryLabel(same, kind, language) : '',
                    changed: !!chosen.revision && !exact && !!same,
                    listed: !!same,
                    reference: same ? {id: same.id, revision: same.revision} : undefined
                });
            },
            () => {
                if (live) setRow({source, named: '', changed: false, listed: null, failed: true});
            }
        );
        return () => {
            live = false;
        };
    }, [chosen?.id, chosen?.revision, kind, language, host.level, host.weapon, host.capabilityId, host.port, skip]); // eslint-disable-line react-hooks/exhaustive-deps
    // A previous card, level or revision is not evidence for the current selection while its own request loads.
    const source = row.source;
    return source &&
        source.id === chosen?.id &&
        source.revision === chosen?.revision &&
        source.kind === kind &&
        source.language === language &&
        source.host.level === host.level &&
        source.host.weapon === host.weapon &&
        source.host.capabilityId === host.capabilityId &&
        source.host.port === host.port &&
        !skip
        ? row
        : {named: '', changed: false, listed: null};
}
export const useResourceName = (
    kind: GraphResourceKind,
    chosen: ResourceReference | null,
    project: MapProject | null,
    skip = false,
    card: Pick<ResourceFieldHost, 'capabilityId' | 'port'> = {}
): string => useResourceRow(kind, chosen, {level: project, ...card}, skip).named;
const resourceShown = (named: string, chosen: ResourceReference | null, kind: GraphResourceKind) =>
    named ||
    (chosen && /^(teleport-area|weapon-profile):/.test(chosen.id)
        ? t('logic.resourceChosen')
        : chosen && kind !== 'wave'
          ? t('resourcePicker.currentMissing', {id: chosen.id})
          : t('resourcePicker.unset'));

/** 打开自定义音频对话框所需的上下文：这份行为带着的音频，以及回到那张卡那个端口的方式。
 *  音频本身住在文档里，字段只读它，不另存一份。 */
interface AudioFieldBinding {
    sounds: CustomSound[];
    open: () => void;
}
/** A resource reference picked from the vanilla table. The field prints the row's name and keeps the
 *  `{id, revision}` the plan carries; a value the table does not know is reported as such. An audio
 *  reference is picked from the behaviour's own uploaded clips instead of the vanilla table. */
function ResourceParameterField({
    kind,
    value,
    label,
    disabled,
    onChange,
    onError,
    signal,
    audioField,
    addressOnly = false,
    extras,
    capabilityId,
    port
}: {
    kind: GraphResourceKind;
    value: JsonValue | undefined;
    label: string;
    disabled: boolean;
    onChange: (value: JsonValue | undefined) => void;
    onError: (error: unknown) => void;
    signal?: AbortSignal;
    audioField?: AudioFieldBinding;
    addressOnly?: boolean;
    extras: RowExtras;
    capabilityId?: string;
    port?: string;
}) {
    const project = useContext(HostLevelContext),
        weapon = useContext(HostWeaponContext);
    const own = useRef(new AbortController()),
        chosen = addressOnly ? (typeof value === 'string' ? {id: value, revision: ''} : null) : (resourceReferenceFromValue(value) ?? null);
    const {named, changed, listed, reference} = useResourceRow(kind, chosen, {level: project, weapon, capabilityId, port}, !!audioField);
    // 作者建的资源被删掉或改过：在这一行上说清楚，不替作者换成别的一项。
    const authored = authoredResourceKind(capabilityId, port, kind);
    if (authored && chosen && (listed === false || changed))
        extras = {
            ...extras,
            warning: t(
                listed === false ? 'logic.authoredResource.' + (authored === 'area_field' ? 'areaMissing' : 'profileMissing') : 'logic.authoredResource.changed'
            )
        };
    const customSound =
            audioField && chosen ? audioField.sounds.find(row => row.reference.id === chosen.id && row.reference.revision === chosen.revision) : undefined,
        audioName = customSound?.name ?? '';
    useEffect(() => () => own.current.abort(), []);
    return (
        <FieldRow label={audioField ? t('logic.soundSource.customLabel') : label} {...extras}>
            <PickerButton
                value={
                    audioField ? audioName || (chosen ? t('logic.customAudio.missingShort') : t('resourcePicker.unset')) : resourceShown(named, chosen, kind)
                }
                empty={!chosen}
                disabled={disabled}
                data={{
                    'data-logic-resource-id': chosen?.id ?? '',
                    'data-logic-resource-revision': addressOnly ? (reference?.revision ?? '') : (chosen?.revision ?? '')
                }}
                onClick={() =>
                    void (async () => {
                        if (audioField) {
                            audioField.open();
                            return;
                        }
                        const next = await showResourcePickerDialog({
                            kind,
                            name: label,
                            value: addressOnly ? reference : (chosen ?? undefined),
                            signal: signal ?? own.current.signal,
                            project,
                            weapon,
                            capabilityId,
                            port
                        });
                        if (next) onChange(addressOnly ? next.id : next);
                    })().catch(onError)
                }
            />
            {audioField && <LogicCustomSoundPreview sound={customSound} disabled={disabled} />}
        </FieldRow>
    );
}

interface ParameterFieldProps {
    parameter: GraphParameter;
    value: JsonValue | undefined;
    onChange: (value: JsonValue | undefined) => void;
    onError: (error: unknown) => void;
    disabled: boolean;
    capabilityId: string;
    signal?: AbortSignal;
    audioField?: AudioFieldBinding;
    /** Resource parameters store an address; resource input literals store {id, revision}. */
    resourceAddress?: boolean;
    parameters?: Record<string, JsonValue>;
    inputs?: Record<string, JsonValue>;
    /** The card this field belongs to, so a level variable's name is picked from the level's variables instead of typed. */
    levelCard?: {document: GraphDocument; node: string};
    /** The field fills a collection input, so it holds a list of the value rather than one. */
    many?: boolean;
    label?: string;
    missing?: boolean;
    /** The missing field is an exposed input still to be chosen: guidance in the info tone, not a warning. */
    pending?: boolean;
    /** The kinds of map object an address field lists, when its mount input narrows them. */
    accepts?: MapObjectCategory[];
    /** 说明句（参数或端口自己的帮助），和收什么值一起进 ⓘ。 */
    help?: string;
    /** 行尾「⋯」：改成要填的空、改成输入端口、清除。 */
    menu?: readonly MenuAction[];
    /** 弹窗标题的「对象 · 」那一半：卡片名。 */
    title?: string;
    /** 标签后面一小段灰字，例如这个值已经是哪个「要填的空」。 */
    note?: string;
    /** 标签单独占一行、控件在下面（挂载处「要填的空」的作者标签常常很长，左右并排会把字拆成几行）。 */
    stacked?: boolean;
}
/** The events a wait can name: every trigger binding its provider declared waitable, shown by the trigger card's name. */
function waitableEvents(document: GraphDocument): {value: string; label: string}[] {
    const registry = graphDocumentRegistry(document);
    return registry
        .listCapabilities()
        .flatMap(capability => registry.listBindings(capability.id).flatMap(row => (row.waitable ? [{value: row.id, label: nodeCopy(capability).name}] : [])));
}
/** The values a candidate really carries on each split field (`ObservedSpaceNodes.PartitionField` in ForgeEngine). */
const partitionValues: Readonly<Record<string, readonly string[]>> = {
    kind: ['gtfo.player', 'gtfo.enemy', 'gtfo.map_object', 'gtfo.level_object', 'gtfo.equipment'],
    life_state: graphEnumSets.recipient_life_state,
    faction: ['player', 'enemy', 'map-object', 'level-object'],
    tag: ['player.bot', 'player.host', 'deployable']
};
/** 按所选的那一项列出取值；那一项还没选时列出全部，已填的值照样显示玩家语言的名字，不退回原始值的文本框。 */
function partitionKeys(field: string): {value: string; label: string}[] {
    return Object.entries(partitionValues)
        .filter(([name]) => !partitionValues[field] || name === field)
        .flatMap(([name, values]) =>
            values.map(value => ({
                value,
                label:
                    name === 'life_state'
                        ? enumMemberName('recipient_life_state', value)
                        : nodeOptionLabel({id: 'key'}, value, 'forge.selector.target.partition')
            }))
        );
}

function ParameterField({
    parameter,
    value,
    onChange,
    onError,
    disabled,
    capabilityId,
    signal,
    audioField,
    resourceAddress = false,
    levelCard,
    many = false,
    parameters,
    inputs,
    label = nodeParameterLabel(capabilityId, parameter.id),
    help,
    menu = [],
    title = label,
    note,
    missing = false,
    pending = false,
    accepts,
    stacked = false
}: ParameterFieldProps) {
    const variableName = capabilityId === forgeVariableCapabilityIds.declare && parameter.id === 'name';
    const levelBinder = useLevelVariableBinder(variableName ? levelCard?.document : undefined, levelCard?.node);
    // 「必填」只在还空着时出现：填好的字段不再每个都挂一个小字。
    const empty = parameter.required && (value === undefined || value === '');
    const requiredLabel = empty ? (
        <span className="inline-flex min-w-0 flex-wrap items-center gap-x-1">
            <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
            <small className="shrink-0 text-ui-sm text-warn" data-field-required>
                {text('required')}
            </small>
        </span>
    ) : (
        label
    );
    const pickerLabel = empty ? label + ' · ' + text('required') : label;
    // 标签写全；它已经是哪个「要填的空」写在下一行，两者都不截断。
    const shownLabel =
        note !== undefined ? (
            <span className="grid min-w-0 gap-0.5">
                {requiredLabel}
                <span
                    className="flex min-w-0 items-start gap-1 text-ui-sm leading-snug text-accent-ink"
                    data-behavior-input-note={note}
                    title={t('logic.behaviorInputs.title') + ': ' + note}
                >
                    <Layers aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
                    <span className="min-w-0 [overflow-wrap:anywhere]">{note !== label ? note : t('logic.behaviorInputs.title')}</span>
                </span>
            </span>
        ) : (
            requiredLabel
        );
    const extras: RowExtras = {
        help: helpText(help, variableName && t('logic.variableNameHelp'), parameterFacts(parameter)),
        menu,
        warning: missing && pending ? shell('pendingInput', {input: label}) : undefined,
        warningTone: missing && pending ? 'info' : undefined,
        ...(stacked ? {width: 'stacked' as const} : {})
    };
    if (levelBinder && levelCard)
        return (
            <FieldRow label={shownLabel} width="stacked" {...extras} data={{'data-level-variable': levelCard.node}}>
                <LevelVariableField binder={levelBinder} document={levelCard.document} node={levelCard.node} label={label} disabled={disabled} />
            </FieldRow>
        );
    const clear: MenuAction = {
        id: 'clear',
        danger: true,
        label: t('logic.structuredField.clear'),
        icon: <X />,
        disabled: disabled || value === undefined,
        reason: value === undefined ? text('unsetShort') : undefined,
        run: () => onChange(undefined)
    };
    if (
        capabilityId === 'forge.action.presentation.audio_stop' &&
        parameter.id === 'filter' &&
        (!value || parseMapObjectReference(value) || parseMapObjectAddress(value))
    )
        return (
            <MapObjectAddressField
                capabilityId={capabilityId}
                allowedCategories={alarmSoundCategories}
                scanDoorsOnly
                value={value}
                label={t('logic.alarmSound.object')}
                help={t('logic.alarmSound.help')}
                menu={menu}
                disabled={disabled}
                onChange={onChange}
                onError={onError}
            />
        );
    const vanillaKind = vanillaWorldObjectFieldKind(capabilityId, parameter.id);
    if (vanillaKind)
        return (
            <VanillaWorldObjectField
                kind={vanillaKind}
                value={value}
                label={pickerLabel}
                help={extras.help}
                menu={menu}
                disabled={disabled}
                onChange={onChange}
                onError={onError}
            />
        );
    if (parameter.type === 'recipient-policy')
        return (
            <LogicTargetPolicy
                value={value}
                label={pickerLabel}
                title={title}
                help={extras.help}
                menu={menu}
                disabled={disabled}
                onChange={onChange}
                onError={onError}
            />
        );
    const audio = audioParameterPurpose(capabilityId, parameter);
    if (audio)
        return (
            <AudioParameterField
                value={value}
                purpose={audio}
                label={pickerLabel}
                disabled={disabled}
                onChange={onChange}
                onError={onError}
                signal={signal}
                extras={extras}
            />
        );
    // A map object is picked from the level, never typed as its address.
    if (isObjectiveChoiceField(capabilityId, parameter.id))
        return (
            <ObjectiveChoiceField
                capabilityId={capabilityId}
                field={parameter.id}
                value={value}
                label={pickerLabel}
                {...extras}
                disabled={disabled}
                onChange={onChange}
                parameters={parameters}
                inputs={inputs}
            />
        );
    // A zone resource is picked as the level zone it names; the compiler lowers the pick to the zone's own identity.
    const zoneResource = parameter.type === 'resource' && parameter.resourceKind === 'zone';
    if (parameter.type === 'object-address' || zoneResource)
        return (
            <MapObjectAddressField
                capabilityId={capabilityId}
                allowedCategories={accepts ?? (zoneResource ? ['zone'] : undefined)}
                value={value}
                label={pickerLabel}
                help={extras.help}
                menu={menu}
                disabled={disabled}
                onChange={onChange}
                onError={onError}
            />
        );
    // A collection input holds a list: a collection of choices is ticked member by member from the field's own option
    // set, and any other collection is one row per value, edited with the single value's own control.
    if (many && parameter.type === 'enum')
        return (
            <FieldRow label={shownLabel} {...extras}>
                <MultiChoiceField
                    members={enumMembersOf(parameter)}
                    value={value}
                    memberLabel={member => nodeOptionLabel(parameter, member, capabilityId)}
                    required={!!parameter.required}
                    disabled={disabled}
                    onChange={onChange}
                />
            </FieldRow>
        );
    if (many)
        return (
            <ListField
                value={value}
                label={shownLabel}
                help={extras.help}
                menu={menu}
                required={!!parameter.required}
                disabled={disabled}
                blank={() => listItemBlank(parameter)}
                onChange={onChange}
                renderItem={(item, set) =>
                    parameter.type === 'resource' && parameter.resourceKind ? (
                        <ResourceListItem
                            kind={parameter.resourceKind}
                            value={item}
                            label={pickerLabel}
                            disabled={disabled}
                            onChange={set}
                            onError={onError}
                            signal={signal}
                            capabilityId={capabilityId}
                            port={parameter.id}
                        />
                    ) : (
                        <ListItemControl parameter={parameter} value={item} disabled={disabled} onChange={set} />
                    )
                }
            />
        );
    if (parameter.type === 'vector3' && /(^|_)color$/.test(parameter.id)) {
        // A colour whose unit is 0–1 has no HDR brightness: the game takes three channels inside the unit range.
        const unitRange = parameter.unit === 'ratio_0_1';
        return (
            <FieldRow label={shownLabel} {...extras} menu={[...menu, clear]}>
                <ColorField
                    value={Array.isArray(value) ? (value as number[]) : undefined}
                    label={label}
                    disabled={disabled}
                    hdr={!unitRange}
                    valid={next => next.length === 3 && next.every(part => Number.isFinite(part) && (!unitRange || (part >= 0 && part <= 1)))}
                    onCommit={onChange}
                />
            </FieldRow>
        );
    }
    // 三格坐标单独占一行，标签留在上面写全。
    if (parameter.type === 'vector3')
        return (
            <FieldRow label={shownLabel} width="stacked" {...extras} menu={[...menu, clear]}>
                <Vector3Field value={value} disabled={disabled} onChange={onChange} />
            </FieldRow>
        );
    if (
        (capabilityId === 'forge.action.presentation.hud_value' && (parameter.id === 'color' || parameter.id === 'low_color')) ||
        (capabilityId === 'forge.action.presentation.hud_message' && parameter.id === 'color')
    )
        return (
            <FieldRow label={shownLabel} {...extras} menu={[...menu, clear]}>
                <ColorField
                    value={typeof value === 'string' && hudColorPattern.test(value) ? fromHex(value.startsWith('#') ? value : '#' + value) : undefined}
                    label={label}
                    disabled={disabled}
                    hdr={false}
                    valid={next => next.length === 3 && next.every(part => Number.isFinite(part) && part >= 0 && part <= 1)}
                    onCommit={next => onChange(toHex(next))}
                />
            </FieldRow>
        );
    if (capabilityId === 'forge.action.combat.hitscan_shot' && parameter.id === 'offsets')
        return <AnglePairsField value={value} label={pickerLabel} title={title} help={extras.help} menu={menu} disabled={disabled} onChange={onChange} />;
    // native-runtime.json: PlayerAgent.RequestToggleControlsEnabled / PlayerSync controls toggle;
    // dump.cs:650974 RVA 0x1305C40, :657676 RVA 0x18DBDF0; pPlayerControlsToggle has only bool Value (:657481).
    // InputMapper's InputAction readers are not per-action lock setters. The frozen parameter is a string, not an enum.
    if (capabilityId === 'forge.action.player.action_lock' && parameter.id === 'actions')
        return (
            <>
                <FieldRow label={shownLabel} {...extras}>
                    <SelectField
                        inline
                        label={label}
                        disabled={disabled}
                        value={value === undefined ? '' : String(value)}
                        onValueChange={next => onChange(next === '' ? undefined : next)}
                        items={[
                            {value: '', label: text('unset')},
                            {value: 'all', label: t('logic.structuredField.allActions')}
                        ]}
                    />
                </FieldRow>
                <p className="m-0 py-1 text-ui-sm leading-relaxed text-fg-2" data-action-lock-scope>
                    {t('logic.structuredField.allActionsOnly')}
                </p>
            </>
        );
    // 「等什么」只列游戏声明可以等的事件，按触发卡的名字显示；「分成两堆」的匹配值按所选的那一项给出游戏里真有的取值。
    const choices =
        capabilityId === 'forge.control.flow.wait_event' && parameter.id === 'target' && levelCard
            ? waitableEvents(levelCard.document)
            : capabilityId === 'forge.selector.target.partition' && parameter.id === 'key'
              ? partitionKeys(String(parameters?.field ?? ''))
              : undefined;
    if (choices)
        return (
            <FieldRow label={shownLabel} {...extras}>
                <SelectField
                    inline
                    label={label}
                    disabled={disabled}
                    value={value === undefined ? '' : String(value)}
                    onValueChange={next => onChange(next === '' ? undefined : next)}
                    items={[{value: '', label: text('unset')}, ...choices]}
                />
            </FieldRow>
        );
    if (parameter.type === 'resource' && parameter.resourceKind)
        return (
            <ResourceParameterField
                kind={parameter.resourceKind}
                value={value}
                label={pickerLabel}
                disabled={disabled}
                onChange={onChange}
                onError={onError}
                signal={signal}
                audioField={audioField}
                addressOnly={resourceAddress}
                extras={extras}
                capabilityId={capabilityId}
                port={parameter.id}
            />
        );
    if (parameter.type === 'string' && isMessageParameter(capabilityId, parameter.id))
        return (
            <MessageField
                capabilityId={capabilityId}
                value={value}
                label={label}
                disabled={disabled}
                onChange={onChange}
                row={{label: shownLabel, ...extras}}
            />
        );
    if (parameter.type === 'string' && (isTextResource(value) || playerTextField(capabilityId, parameter.id)))
        return (
            <FieldRow
                label={shownLabel}
                {...extras}
                below={
                    <LogicTextField
                        disabled={disabled}
                        label={label}
                        value={isTextResource(value) ? value : undefined}
                        onChange={next => {
                            if (
                                capabilityId === 'forge.action.presentation.hud_marker' &&
                                parameter.id === 'text' &&
                                Object.values(next.texts).some(copy => /[\r\n\u2028\u2029]/u.test(copy))
                            ) {
                                onError(new LogicNotice(t('logic.hudMarkerTextSingleLine')));
                                return;
                            }
                            onChange(next as unknown as JsonValue);
                        }}
                    />
                }
            >
                {null}
            </FieldRow>
        );
    // Only an optional choice can be left unset. A required one still unset is an issue to fix (graph coherence rule 16), so it is flagged, not offered.
    const unset = parameter.required ? [] : [{value: '', label: text('unset')}];
    const number = parameter.type === 'number' || parameter.type === 'integer';
    const input: FieldInput =
        parameter.type === 'boolean'
            ? {
                  kind: 'choice',
                  value: value === undefined ? '' : String(value),
                  onChange: next => onChange(next === '' ? undefined : next === 'true'),
                  items: [...unset, ...['true', 'false'].map(entry => ({value: entry, label: nodeTerm('option', 'boolean.' + entry)}))]
              }
            : parameter.type === 'enum'
              ? {
                    kind: 'choice',
                    value: value === undefined ? '' : String(value),
                    onChange: next => onChange(next === '' ? undefined : next),
                    items: [
                        ...unset,
                        ...enumMembersOf(parameter).map(entry => ({
                            value: entry,
                            label: nodeOptionLabel(parameter, entry, capabilityId),
                            disabled:
                                (capabilityId === 'forge.action.presentation.lighting' &&
                                    parameter.id === 'mode' &&
                                    parameters?.scope === 'expedition' &&
                                    entry === 'toggle') ||
                                (capabilityId === 'forge.action.map.alarm' && parameter.id === 'mode' && parameters?.scope === 'level' && entry === 'start') ||
                                forgeGraphOptionUnavailable(capabilityId, parameters, parameter.id, entry)
                        }))
                    ]
                }
              : // A number field never holds something that is not a number, so there is no half-typed state to
                // keep beside the document: clearing it unsets the parameter, and a tick field reads in seconds.
                number
                ? {
                      kind: 'number',
                      ...numberBounds(parameter),
                      value: numberShown(parameter, value),
                      onValueChange: next => onChange(next === null ? undefined : numberStored(parameter, next))
                  }
                : {kind: 'text', value: parameterText(value), placeholder: text('unset'), onChange: next => onChange(next === '' ? undefined : next)};
    return (
        <FieldRow label={shownLabel} {...extras} data={{'data-parameter-state': extras.warning ? 'pending' : undefined}}>
            <FieldControl input={input} label={label} disabled={disabled} />
        </FieldRow>
    );
}

/** 「改成要填的空」那几项：单独填写、改成新的空，或与类型相同的已有空共用。 */
function exposeActions(ws: LogicWorkspaceState, target: BehaviorInputTarget, label: string): {menu: MenuAction[]; note?: string} {
    if (!compatibleBehaviorInputTargets(ws.document, target, target)) return {menu: []};
    const assigned = ws.document.inputs?.find(input =>
        input.targets.some(item => item.node === target.node && item.kind === target.kind && item.name === target.name)
    );
    if (assigned)
        return {
            note: assigned.label,
            menu: [
                {
                    id: 'unexpose',
                    label: t('logic.behaviorInputs.stopUsingInput'),
                    icon: <Undo2 />,
                    disabled: ws.disabled,
                    data: {'data-behavior-unexpose': target.name},
                    run: () => ws.unexposeInput(target)
                }
            ]
        };
    const compatible = ws.document.inputs?.filter(input => compatibleBehaviorInputTargets(ws.document, input.targets[0], target)) ?? [];
    return {
        menu: [
            {
                id: 'expose',
                label: t('logic.behaviorInputs.makeInput'),
                icon: <Layers />,
                disabled: ws.disabled,
                data: {'data-behavior-expose': target.name},
                run: () => ws.exposeInput(target, undefined, label)
            },
            ...compatible.map(input => ({
                id: 'share:' + input.id,
                label: t('logic.behaviorInputs.useInput', {name: behaviorInputLabel(input)}),
                icon: <Copy />,
                disabled: ws.disabled,
                run: () => ws.exposeInput(target, input.id)
            }))
        ]
    };
}

/** The generic weapon-property value uses the selected field's native unit. This display rule never changes its contract or stored value. */
function isFireRateValueInput(node: ForgeGraphNode | undefined, name: string): boolean {
    return node?.capabilityId === 'forge.action.weapon.property' && node.parameters.field === 'fire_rate' && name === 'value';
}

/** 挂载处给行为的一个「要填的空」填值：用卡上那个字段的同一个控件，值只交给调用方（挂载），不改行为文档。 */
export function BehaviorInputField({
    document,
    input,
    value,
    disabled,
    onChange,
    onError
}: {
    document: GraphDocument;
    input: BehaviorInputDefinition;
    value: JsonValue | undefined;
    disabled: boolean;
    onChange: (value: JsonValue | undefined) => void;
    onError: (error: unknown) => void;
}) {
    const target = input.targets[0],
        node = document.graph.nodes.find(row => row.id === target.node);
    // 关卡变量的名字：从本关已有的变量里选或新建（登记写进关卡），不手写。
    const binder = useLevelVariableBinder(document, target.node),
        inputLabel = behaviorInputLabel(input);
    if (binder && node?.capabilityId === forgeVariableCapabilityIds.declare && target.kind === 'parameter' && target.name === 'name')
        return (
            <FieldRow label={inputLabel} width="stacked" help={t('logic.variablePicker.help')} data={{'data-level-variable': target.node}}>
                <LevelVariableField binder={binder} document={document} node={target.node} label={inputLabel} disabled={disabled} />
            </FieldRow>
        );
    const meta = node && graphDocumentRegistry(document).getCapability(node.capabilityId)?.graph;
    if (!node || !meta) return null;
    const resolved = resolveGraphContract(meta, node.parameters, node.promotions);
    const port = target.kind === 'input' ? resolved.inputs.find(row => row.id === target.name) : undefined;
    const parameter =
        target.kind === 'gate'
            ? behaviorGateProbabilityField
            : target.kind === 'parameter'
              ? resolved.parameters.find(row => row.id === target.name)
              : port && literalField(port, meta);
    if (!parameter) return null;
    // One public input can fill several fields. A shared label gets a unit only when every target uses it.
    const fireRate =
        input.targets.length > 0 &&
        input.targets.every(
            item =>
                item.kind === 'input' &&
                isFireRateValueInput(
                    document.graph.nodes.find(row => row.id === item.node),
                    item.name
                )
        );
    const label = fireRate ? inputLabel + ' · ' + t('glance.weapon.unit.fireRate') : inputLabel;
    return (
        <ParameterField
            parameter={parameter}
            resourceAddress={target.kind === 'parameter'}
            parameters={node.parameters}
            inputs={objectiveInputLiterals(document, node)}
            many={!!port && portCardinality(port) === 'many'}
            label={label}
            title={behaviorDisplayName(document)}
            value={value}
            disabled={disabled}
            capabilityId={node.capabilityId}
            accepts={input.accepts}
            onError={onError}
            onChange={onChange}
            stacked
        />
    );
}

// ---- 抬头 ----

/** 卡片的自定义名字；undefined 回到默认名。 */
function nameNode(document: GraphDocument, id: string, name: string | undefined): GraphDocument {
    const names = {...document.layout.nodeNames};
    if (name === undefined) delete names[id];
    else names[id] = name;
    return {...document, layout: {...document.layout, nodeNames: names}};
}
const moduleBodyOf = (document: GraphDocument) => {
    try {
        return isBehaviorModule(document) ? readBehaviorModule(document) : null;
    } catch {
        return null;
    }
};

export interface LogicHeaderOptions {
    document: GraphDocument;
    selection: readonly string[];
    /** 画布那一块的工作区；菜单项运行时才读，读到的总是最新的。 */
    ws: () => LogicWorkspaceState | null | undefined;
    module?: () => ModuleEditing | null | undefined;
    /** 抬头改名：一串连续输入并成一笔撤销，`seal` 封口。 */
    edit: (change: (document: GraphDocument) => GraphDocument, merge: string) => void;
    seal: () => void;
    onLocateCapability?: (capabilityId: string) => void;
    /** 整份行为的「另存副本」；覆盖层里没有。 */
    onCopy?: () => void;
}

/** 右栏抬头：选中一张卡时是那张卡（可直接改名）；几张一起选中时是主选中那张，外壳在名字后写「+N」，「⋯」里的动作
 *  作用于全部选中；什么都没选时是整份行为（或模块）。 */
export function logicInspectorHeader({document, selection, ws, module, edit, seal, onLocateCapability, onCopy}: LogicHeaderOptions): SelectedObject | null {
    const registry = graphDocumentRegistry(document),
        disabled = ws()?.disabled ?? false;
    const ids = selection.filter(id => document.graph.nodes.some(node => node.id === id));
    const frame: MenuAction = {
        id: 'frame',
        label: shell('addFrame'),
        icon: <Frame />,
        shortcut: <Kbd>Shift F</Kbd>,
        disabled,
        run: () => ws()?.groupSelection()
    };
    const toModule: MenuAction = {id: 'module', label: shell('moduleFromSelection'), icon: <Layers />, disabled, run: () => ws()?.setModuleDialog('save')};
    const duplicate: MenuAction = {
        id: 'duplicate',
        label: text('duplicateNodes'),
        icon: <CopyPlus />,
        shortcut: <Kbd>Ctrl D</Kbd>,
        disabled,
        run: () => ws()?.duplicate()
    };
    const remove = (nodes: string[]): MenuAction => ({
        id: 'delete',
        label: text('delete'),
        icon: <Trash2 />,
        shortcut: <Kbd>Delete</Kbd>,
        danger: true,
        disabled,
        data: {'data-logic-delete': ''},
        run: () => ws()?.removeSelection(nodes)
    });
    if (ids.length) {
        const node = document.graph.nodes.find(row => row.id === ids.at(-1))!,
            capability = registry.getCapability(node.capabilityId),
            look = cardKind(node.capabilityId, capability?.kind);
        const name = nodeNames([node], id => registry.getCapability(id), document.layout.nodeNames).get(node.id) ?? node.id;
        const defaultName = nodeNames([node], id => registry.getCapability(id)).get(node.id) ?? node.id;
        const type = capability ? kindLabel(capability.kind) : shell('kindModule'),
            icon = <KindMark kind={look} />;
        if (ids.length > 1) return {type, icon, name, menu: [duplicate, frame, toModule, remove(ids)]};
        const alternatives = (capability?.unavailable?.alternatives ?? []).map(id => {
            const row = registry.getCapability(id);
            return {id, name: row ? nodeCopy(row).name : id};
        });
        const isModule = isBehaviorModuleCapability(node.capabilityId);
        return {
            type,
            facts: [],
            icon,
            name,
            help: capability ? cardSummary(capability) : undefined,
            // 输入框里是现在的名字；输入时原样写进去（可以先删空），离开时去掉首尾空格，空的或和默认名一样就回到默认名。
            rename: {
                value: document.layout.nodeNames?.[node.id] ?? name,
                placeholder: defaultName,
                label: text('nodeName'),
                disabled,
                field: 'card',
                data: {'data-logic-node-name': ''},
                onValueChange: value => edit(current => nameNode(current, node.id, value), 'node-name:' + node.id),
                onCommit: () => {
                    const raw = document.layout.nodeNames?.[node.id];
                    if (raw !== undefined) {
                        const trimmed = raw.trim(),
                            next = trimmed && trimmed !== defaultName ? trimmed : undefined;
                        if (next !== raw) edit(current => nameNode(current, node.id, next), 'node-name:' + node.id);
                    }
                    seal();
                }
            },
            menu: [
                duplicate,
                frame,
                ...(isModule ? [{id: 'open-module', label: moduleText('open'), icon: <ExternalLink />, run: () => void ws()?.openModule()}] : [toModule]),
                ...(onLocateCapability
                    ? alternatives.map(row => ({
                          id: 'instead:' + row.id,
                          label: t('logic.useInsteadItem', {name: row.name}),
                          icon: <ArrowRight />,
                          data: {'data-locate-capability': row.id},
                          run: () => onLocateCapability(row.id)
                      }))
                    : []),
                remove([node.id])
            ]
        };
    }
    const body = moduleBodyOf(document),
        editing = module?.(),
        changes = editing?.changes.length ?? 0;
    // Empty authored text restores the default from the document's source.
    return {
        type: body ? moduleText('kindLabel') : shell('behaviorKind'),
        facts:
            !body && behaviorTemplateName(document, forgeTemplates())
                ? [t('common.basedOn.template', {name: behaviorTemplateName(document, forgeTemplates())!})]
                : [],
        icon: <KindMark kind={body ? 'module' : 'control'} />,
        name: behaviorDisplayName(document),
        rename: {
            value: behaviorDisplayName(document),
            label: text('name'),
            required: true,
            disabled,
            field: 'name',
            data: {'data-logic-name': ''},
            onValueChange: value => edit(doc => ({...doc, name: value}), 'behavior-name'),
            onCommit: () => {
                const name = document.name.trim();
                if (name !== document.name) edit(doc => ({...doc, name}), 'behavior-name');
                seal();
            }
        },
        menu: [
            ...(onCopy ? [{id: 'copy', label: text('copy'), icon: <CopyPlus />, run: onCopy}] : []),
            {
                id: 'arrange',
                label: shell('arrange'),
                icon: <LayoutGrid />,
                disabled: disabled || !document.graph.nodes.length,
                reason: !document.graph.nodes.length ? shell('reasonNoCards') : undefined,
                run: () => ws()?.arrange()
            },
            ...(body
                ? [
                      {
                          id: 'module-discard',
                          label: shell('moduleDiscard'),
                          icon: <Undo2 />,
                          danger: true,
                          data: {'data-logic-module': 'discard'},
                          disabled: disabled || !changes || !editing,
                          reason: !changes ? shell('reasonNoChanges') : undefined,
                          run: () => editing?.discard()
                      }
                  ]
                : [])
        ]
    };
}

// ---- 页 ----

/** Opens quick add from an unwired input, so a card is wired without dragging. */
type ConnectInput = (end: {node: string; port: string; side: 'inputs'}) => void;
const ConnectContext = createContext<ConnectInput | null>(null);

interface InspectorProps {
    ws: LogicWorkspaceState;
    /** 「接一张」：从这个输入口打开快速添加。 */
    onConnect?: ConnectInput;
    /** Shows one capability in the node library; absent where there is no library, and the alternative is then only named. */
    onLocateCapability?: (capabilityId: string) => void;
    /** The behaviour check the page already runs; the overlay lists it above the whole behaviour, each row opening its card. */
    problems?: readonly LogicProblem[];
}

/** 右栏的「设置」页：选中一张卡时是它的值，选中几张时是它们的构成。什么都没选时：覆盖层里是整份行为（它没有左栏），
 *  行为工坊里右栏不放整份行为（在左栏「整件」页），这里不会被调用。 */
export function LogicInspector({ws, onLocateCapability, onConnect, problems}: InspectorProps) {
    const pending = useMemo(() => new Set((problems ?? []).flatMap(row => (row.pending && row.target ? [pendingKey(row.target)] : []))), [problems]);
    // An item the chosen card no longer has is named at the top of its settings, with the one-step removal beside it.
    const stale = (problems ?? []).filter(row => row.stale && row.target?.node === ws.chosen?.node.id);
    return (
        <ConnectContext value={onConnect ?? null}>
            <PendingFields value={pending}>
                <div data-logic-inspector aria-label={text('inspect')} className="min-w-0">
                    {ws.selectedNodes.length > 1 ? (
                        <MultiSelectionInspector ws={ws} />
                    ) : ws.chosen ? (
                        <>
                            {stale.length > 0 && (
                                <div className="grid px-3 pt-2" data-logic-stale={ws.chosen.node.id}>
                                    {stale.map(row => (
                                        <PanelWarning
                                            key={row.id}
                                            tone="danger"
                                            action={
                                                ws.disabled
                                                    ? undefined
                                                    : {
                                                          label: t('logic.staleRemove'),
                                                          onClick: () => ws.runCommands([{command: 'behavior.removeStale', args: {problem: row.id}}])
                                                      }
                                            }
                                        >
                                            {row.message}
                                        </PanelWarning>
                                    ))}
                                </div>
                            )}
                            <NodeInspector key={ws.chosen.node.id} ws={ws} onLocateCapability={onLocateCapability} />
                        </>
                    ) : (
                        <BehaviorWhole ws={ws} module={null}>
                            {problems && <BehaviorCheck ws={ws} problems={problems} />}
                        </BehaviorWhole>
                    )}
                </div>
            </PendingFields>
        </ConnectContext>
    );
}

/** 几张卡一起选中：各种类几张。对它们能做的事在抬头「⋯」和画布底部的选择工具条里。 */
function MultiSelectionInspector({ws}: {ws: LogicWorkspaceState}) {
    const kinds = new Map<string, number>();
    for (const id of ws.selectedNodes) {
        const row = ws.positions.get(id);
        if (!row) continue;
        const kind = cardKind(row.node.capabilityId, row.meta?.kind) ?? 'control';
        kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
    }
    return (
        <PanelBody>
            <PanelSection data-logic-selection-kinds="">
                {[...kinds].map(([kind, count]) => (
                    <PropertyRow
                        key={kind}
                        label={
                            <span className="flex items-center gap-1.5">
                                <KindMark kind={kind} />
                                {kindLabel(kind)}
                            </span>
                        }
                    >
                        <PropertyText>{count}</PropertyText>
                    </PropertyRow>
                ))}
            </PanelSection>
        </PanelBody>
    );
}

/** 什么都没选：整份行为的概况、要填的空、模块接口与版本、会改动什么、备注和编辑器偏好。 */
const problemIcon = {error: CircleAlert, warning: TriangleAlert, info: Info} as const,
    severityOrder = {error: 0, warning: 1, info: 2} as const;
/** The one behaviour check (`behaviorProblems`, the same list export and the check dock read), each finding a row that opens
 *  its card with the field focused. Nothing found is one line in the ok colour. */
export function BehaviorCheck({ws, problems}: {ws: LogicWorkspaceState; problems: readonly LogicProblem[]}) {
    // A choice still waiting (an exposed input nobody filled yet) is listed as guidance below the real problems; other notes stay off this list.
    const shown = [...problems]
        .filter(problem => problem.severity !== 'info' || problem.pending)
        .sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);
    return (
        <PanelSection title={text('checkTitle')} count={shown.length || undefined} data-logic-check={shown.length}>
            {shown.length ? (
                shown.map(problem => {
                    const Icon = problemIcon[problem.severity],
                        target = problem.target,
                        stale = problem.stale;
                    const row = (
                        <ListRow
                            key={problem.id}
                            className="-mx-2 h-auto min-h-row py-1 [&_[data-slot=list-row-title]]:whitespace-normal [&_[data-slot=list-row-title]]:[overflow-wrap:anywhere]"
                            data-logic-check-row={problem.id}
                            icon={
                                <Icon
                                    className={problem.severity === 'error' ? 'text-danger-ink' : problem.severity === 'info' ? 'text-info-ink' : 'text-warn'}
                                />
                            }
                            title={problem.message}
                            secondary={problem.where ?? (target && ws.names.get(target.node))}
                            disabled={!target}
                            onClick={() => {
                                if (!target) return;
                                ws.reveal(target);
                                focusInspectorField(target.node, cardField(target));
                            }}
                        />
                    );
                    return stale && !ws.disabled ? (
                        <div key={problem.id} className="grid gap-1 pb-1">
                            {row}
                            <Button
                                size="sm"
                                variant="outline"
                                className="ml-4 justify-self-start"
                                data-logic-stale-remove={problem.id}
                                onClick={() => ws.runCommands([{command: 'behavior.removeStale', args: {problem: problem.id}}])}
                            >
                                {t('logic.staleRemove')}
                            </Button>
                        </div>
                    ) : (
                        row
                    );
                })
            ) : (
                <p className="m-0 flex min-h-row items-center gap-1.5 text-ui text-ok" data-logic-check-ok="">
                    <CircleCheck className="size-4" />
                    {text('checkClean')}
                </p>
            )}
        </PanelSection>
    );
}

/** 「挂在哪」逐行判的宿主：整关、地图上常挂行为的几类对象、三类装备、敌人和全体玩家。 */
const fitHosts: readonly {host: BehaviorMountHost; key: string}[] = [
    {host: {kind: 'level'}, key: 'level'},
    ...(['door', 'terminal', 'generator', 'trigger_zone', 'item', 'shuttlebox', 'zone'] as const).map(category => ({
        host: {kind: 'map', category} as BehaviorMountHost,
        key: category
    })),
    ...(['weapon', 'tool', 'consumable', 'enemy', 'player'] as const).map(kind => ({host: {kind} as BehaviorMountHost, key: kind}))
];
const fitHostName = (key: string) => (key === 'level' ? shell('fitLevel') : t('logicShell.hostKind.' + key));

/** 每一类宿主能不能挂、为什么不能、挡住的是哪张卡。 */
function useBehaviorFit(document: GraphDocument) {
    return useMemo(
        () =>
            fitHosts.map(({host, key}) => {
                const name = fitHostName(key),
                    misfit = behaviorTargetMisfit(document, {host, name, lock: null});
                const raw = misfit ? behaviorHostMisfit(document, host) : null,
                    node = raw && (raw.code === 'trigger' || raw.code === 'no-action') ? raw.node : undefined;
                return {key, name, misfit, node};
            }),
        [document]
    );
}

/** 整份行为（§4.7「整件」）：名字、挂在哪、要填的空、备注、会改动的内容和模块本体的版本、接口、改动、用到它的行为。
 *  行为工坊里在左栏「整件」页；覆盖层没有左栏，什么都没选时在右栏（`rename`、`fit` 不给：名字在抬头，宿主已经定了）。 */
export function BehaviorWhole({
    ws,
    module,
    fit = false,
    children
}: {
    ws: LogicWorkspaceState;
    module: ModuleEditing | null;
    fit?: boolean;
    children?: React.ReactNode;
}) {
    const {document, disabled} = ws;
    const [dialog, setDialog] = useState<'ports' | 'fit' | 'changes' | 'users' | null>(null);
    const close = (open: boolean) => {
        if (!open) setDialog(null);
    };
    const name = behaviorDisplayName(document),
        inputs = document.inputs ?? [],
        body = ws.moduleBody;
    const ports = body ? ws.modulePorts() : [],
        changes = module?.changes.length ?? 0;
    const fits = useBehaviorFit(document),
        fitting = fits.filter(row => !row.misfit);
    return (
        <PanelBody data-logic-whole="">
            {children}
            {fit && (
                <PanelSection>
                    <SummaryRow
                        label={shell('fitTitle')}
                        data-logic-fit=""
                        tone={fitting.length ? 'default' : 'warn'}
                        value={fitting.length ? fitting.map(row => row.name).join(t('glance.listSeparator')) : shell('fitNone')}
                        onClick={() => setDialog('fit')}
                    />
                </PanelSection>
            )}
            {inputs.length > 0 && (
                <PanelSection title={t('logic.behaviorInputs.title')} count={inputs.length} data-behavior-inputs="">
                    {inputs.map(input => (
                        <BehaviorInputRow key={input.id} ws={ws} input={input} />
                    ))}
                </PanelSection>
            )}
            <PanelSection title={text('notes')} data-logic-notes="">
                <Textarea
                    rows={4}
                    aria-label={text('notes')}
                    placeholder={shell('notesEmpty')}
                    disabled={disabled}
                    value={document.layout.notes}
                    data-logic-notes-input=""
                    onChange={event =>
                        ws.update(next => {
                            next.layout.notes = event.target.value;
                        }, 'notes')
                    }
                />
            </PanelSection>
            {body && (
                <PanelSection title={moduleText('kindLabel')} data-logic-module-whole="">
                    <SummaryRow
                        label={shell('moduleInterface')}
                        data-logic-module-ports=""
                        value={shell('moduleInterfaceSummary', {
                            inputs: String(ports.filter(row => row.side === 'inputs').length),
                            outputs: String(ports.filter(row => row.side === 'outputs').length)
                        })}
                        onClick={() => setDialog('ports')}
                    />
                    {module && (
                        <SummaryRow
                            label={shell('tabChanges')}
                            data-logic-module-changes-open=""
                            value={String(changes)}
                            tone={changes ? 'warn' : 'default'}
                            onClick={() => setDialog('changes')}
                        />
                    )}
                </PanelSection>
            )}
            {fit && (
                <DialogShell open={dialog === 'fit'} onOpenChange={close} size="md" className={logicDialogCap} title={name + ' · ' + shell('fitTitle')}>
                    <div className="grid min-w-0" data-logic-fit-table="">
                        {[...fits]
                            .sort((a, b) => Number(!!a.misfit) - Number(!!b.misfit))
                            .map(row => (
                                <div
                                    key={row.key}
                                    className="flex min-h-9 min-w-0 items-center gap-2 border-b border-hairline py-1 last:border-b-0"
                                    data-logic-fit-row={row.key}
                                    data-fit={!row.misfit || undefined}
                                >
                                    <span className="w-24 shrink-0 text-ui text-fg-1">{row.name}</span>
                                    {row.misfit ? (
                                        <>
                                            <span className="flex min-w-0 flex-1 items-center gap-1.5 text-ui-sm text-fg-2">
                                                <CircleAlert aria-hidden="true" className="size-3.5 shrink-0 text-warn" />
                                                <span className="min-w-0 truncate">{row.misfit.short}</span>
                                            </span>
                                            <HelpPopover label={shell('fitWhy', {host: row.name})} side="left">
                                                {row.misfit.text}
                                            </HelpPopover>
                                            {row.node && (
                                                <IconButton
                                                    size="icon-xs"
                                                    variant="ghost"
                                                    icon={<Crosshair />}
                                                    label={shell('fitLocate', {card: ws.names.get(row.node) ?? text('unknownCard')})}
                                                    data-logic-fit-locate={row.node}
                                                    onClick={() => {
                                                        setDialog(null);
                                                        ws.reveal({node: row.node!});
                                                    }}
                                                />
                                            )}
                                        </>
                                    ) : (
                                        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-ui-sm text-ok">
                                            <CircleCheck aria-hidden="true" className="size-3.5 shrink-0" />
                                            {shell('fitYes')}
                                        </span>
                                    )}
                                </div>
                            ))}
                    </div>
                </DialogShell>
            )}
            {body && (
                <DialogShell
                    open={dialog === 'ports'}
                    onOpenChange={close}
                    size="lg"
                    className={logicDialogCap}
                    title={name + ' · ' + shell('moduleInterface')}
                >
                    <PanelBody>
                        {(['inputs', 'outputs'] as const).map(side => {
                            const shown = ports.filter(row => row.side === side);
                            return (
                                shown.length > 0 && (
                                    <PanelSection
                                        key={side}
                                        title={text(side)}
                                        count={shown.length}
                                        help={shell('modulePortType')}
                                        data-module-side={side === 'inputs' ? 'input' : 'output'}
                                    >
                                        {shown.map(row => (
                                            <ModulePortDraft key={row.key + ':' + row.name + ':' + row.label} ws={ws} row={row} side={side} />
                                        ))}
                                    </PanelSection>
                                )
                            );
                        })}
                    </PanelBody>
                </DialogShell>
            )}
            {module && (
                <DialogShell
                    open={dialog === 'changes'}
                    onOpenChange={close}
                    size="md"
                    className={logicDialogCap}
                    title={name + ' · ' + shell('tabChanges')}
                    secondary={
                        <Button
                            variant="outline"
                            data-logic-module="discard"
                            disabled={disabled || !changes}
                            onClick={() => {
                                module.discard();
                                setDialog(null);
                            }}
                        >
                            <Undo2 />
                            {shell('moduleDiscard')}
                        </Button>
                    }
                >
                    <ModuleChanges module={module} disabled={disabled} />
                </DialogShell>
            )}
        </PanelBody>
    );
}

/** 已创建行为的公开输入：先改实际值，再单独改对外名称；共享这个输入的字段一次写回。 */
function BehaviorInputRow({ws, input}: {ws: LogicWorkspaceState; input: BehaviorInputDefinition}) {
    const shown = behaviorInputLabel(input);
    return (
        <div className="grid gap-1 py-2" data-behavior-input={input.id}>
            <BehaviorInputField
                document={ws.document}
                input={input}
                value={behaviorInputTargetValue(ws.document, input.targets[0])}
                disabled={ws.disabled}
                onChange={value => {
                    if (!ws.disabled)
                        ws.update(next => {
                            for (const target of input.targets) writeBehaviorInputValue(next, target, value);
                        }, 'behavior-input:' + input.id);
                }}
                onError={ws.onError}
            />
            <PropertyRow
                label={
                    <>
                        {t('logic.behaviorInputs.name')}
                        {input.targets.length > 1 && (
                            <span className="ml-1.5 text-ui-sm tabular-nums text-fg-4">
                                {t('logic.behaviorInputs.usedOnShort', {count: input.targets.length})}
                            </span>
                        )}
                    </>
                }
            >
                <Input
                    inline
                    key={shown}
                    aria-label={t('logic.behaviorInputs.name')}
                    defaultValue={shown}
                    disabled={ws.disabled}
                    onKeyDown={event => {
                        if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur();
                    }}
                    onBlur={event => {
                        const label = event.currentTarget.value.trim();
                        // 改了名字就是作者自己起的：存这句话，不再跟着模板。
                        if (label && label !== shown)
                            ws.update(next => {
                                next.inputs = renameBehaviorInput(next, input.id, label).inputs;
                            });
                        else event.currentTarget.value = shown;
                    }}
                />
            </PropertyRow>
        </div>
    );
}

/** 模块接口的一行：名字与说明先进草稿，Enter 或离开时写回。 */
function ModulePortDraft({ws, row, side}: {ws: LogicWorkspaceState; row: BehaviorModulePortRow; side: 'inputs' | 'outputs'}) {
    const [draft, setDraft] = useState({name: row.name, label: row.label});
    const source = ws.portLabel(row.inner, row.side);
    const commit = () => {
        if (draft.name.trim() !== row.name || draft.label.trim() !== row.label) ws.renameModulePort(row.key, {name: draft.name, label: draft.label});
    };
    return (
        <ModulePortRow
            portKey={row.key}
            type={row.type}
            path={(ws.names.get(row.inner.node) ?? row.inner.node) + ' › ' + source}
            name={draft.name}
            label={draft.label}
            where={text(side) + ' · ' + source}
            disabled={ws.disabled}
            onName={name => setDraft(current => ({...current, name}))}
            onLabel={label => setDraft(current => ({...current, label}))}
            onCommit={commit}
        />
    );
}

/** 一个输入端口：能直接填值的是一行值；接了线（或改成了端口）的是一行只读的来源。 */
function InputPortRow({
    ws,
    node,
    meta,
    port
}: {
    ws: LogicWorkspaceState;
    node: ForgeGraphNode;
    meta: CapabilityDefinition | undefined;
    port: ReturnType<typeof authorPorts>[number];
}) {
    const {document, disabled, names, signal, onError} = ws,
        pendingFields = useContext(PendingFields),
        connect = useContext(ConnectContext);
    const edge = document.graph.edges.find(row => row.to.node === node.id && row.to.port === port.id),
        promoted = node.promotions?.includes(port.id),
        baseLabel = nodePortLabel(port, node.capabilityId);
    const label = isFireRateValueInput(node, port.id)
        ? (port.name ?? port.label ?? t('logic.option.field.fire_rate')) + ' · ' + t('glance.weapon.unit.fireRate')
        : baseLabel;
    const literal = !edge && (portAcceptsLiteral(port) || (port.type === 'resource' && portCardinality(port) === 'one')) && !promoted;
    const help = nodePortHelp(port, node.capabilityId, 'inputs');
    if (literal) {
        // Keep the field's stable name when exposing it; the contextual unit must not become an authored name.
        const {menu, note} = exposeActions(ws, {node: node.id, kind: 'input', name: port.id}, baseLabel);
        if (node.capabilityId === textTemplateCapability && port.id === 'template')
            return (
                <div {...editorField('port:inputs:' + port.id)} data-literal="" data-behavior-input-target={node.id + '.' + port.id}>
                    <TextTemplateField ws={ws} node={node} label={note ?? label} help={help} menu={menu} />
                </div>
            );
        // A door takes only the fixed amounts its own damage enum maps to, so with a door among the receivers the amount is a tier pick, not a typed number.
        const tiers =
            node.capabilityId === 'forge.action.combat.damage' && port.id === 'amount'
                ? doorAmountTiers(wiredReceiverKinds(document.graph.edges, resolvedDocumentContracts(document), meta?.graph, node.id), node.inputs?.damage_kind)
                : undefined;
        if (tiers)
            return (
                <div {...editorField('port:inputs:' + port.id)} data-literal="" data-behavior-input-target={node.id + '.' + port.id} data-door-damage-tiers="">
                    <FieldRow label={label} help={help} menu={menu}>
                        <SelectField
                            inline
                            label={label}
                            disabled={disabled}
                            value={typeof node.inputs?.amount === 'number' ? String(node.inputs.amount) : ''}
                            items={tiers.map(amount => ({
                                value: String(amount),
                                label: t('logic.doorTier.' + String(node.inputs?.damage_kind) + '_' + String(amount).replace('.', '_')) + ' · ' + amount
                            }))}
                            onValueChange={next => ws.setInput(node.id, port.id, Number(next))}
                        />
                    </FieldRow>
                </div>
            );
        return (
            <div {...editorField('port:inputs:' + port.id)} data-literal="" data-behavior-input-target={node.id + '.' + port.id}>
                <ParameterField
                    parameter={literalField(port, meta?.graph)}
                    parameters={node.parameters}
                    inputs={objectiveInputLiterals(document, node)}
                    many={portCardinality(port) === 'many'}
                    label={label}
                    title={names.get(node.id)}
                    note={note}
                    help={help}
                    menu={menu}
                    missing={ws.missingFields.has(node.id + ':input:' + port.id)}
                    pending={pendingFields.has(node.id + ':input:' + port.id)}
                    value={node.inputs?.[port.id]}
                    disabled={disabled}
                    capabilityId={node.capabilityId}
                    signal={signal}
                    onError={onError}
                    onChange={value => {
                        if (!isPlayCardSound(node.capabilityId, port.id)) {
                            ws.setInput(node.id, port.id, value);
                            return;
                        }
                        try {
                            ws.onChange(selectLogicGameSound(document, node.id, typeof value === 'number' ? value : undefined), 'input:' + node.id + ':sound');
                        } catch (error) {
                            onError(error);
                        }
                    }}
                    audioField={port.resourceKind === 'audio' ? {sounds: document.audio ?? [], open: () => void ws.pickAudio(node.id, port.id)} : undefined}
                />
            </div>
        );
    }
    const missing = ws.missingFields.has(node.id + ':input:' + port.id);
    const state = edge ? 'connected' : missing ? 'required' : 'optional';
    const demote: MenuAction[] = promoted
        ? [
              {
                  id: 'demote',
                  label: text('demoteParameter'),
                  icon: <Undo2 />,
                  disabled,
                  data: {'data-logic-demote': port.id},
                  run: () => ws.promote(node.id, port.id, false)
              }
          ]
        : [];
    const recipient = !edge && port.type === 'entity' && meta?.graph?.recipients?.input === port.id;
    // An optional instigator left empty is a statement, not a gap: nobody caused this, the level did.
    const noInstigator = !edge && port.id === 'instigator' && port.optional === true;
    return (
        <div {...editorField('port:inputs:' + port.id)} data-inspector-port={port.id}>
            <FieldRow label={<PortLabel port={port} connected={!!edge} label={label} />} help={help} menu={demote}>
                {recipient ? (
                    <RecipientChoice ws={ws} node={node} port={port.id} missing={missing} />
                ) : edge ? (
                    <PropertyText className="min-w-0">
                        <span
                            data-port-state={state}
                            className="block truncate"
                            title={(names.get(edge.from.node) ?? '') + ' · ' + ws.portLabel(edge.from, 'outputs')}
                        >
                            {shell('fromNode', {node: names.get(edge.from.node) ?? ''})}
                        </span>
                    </PropertyText>
                ) : connect && !disabled ? (
                    <>
                        {noInstigator && (
                            <PropertyText className="text-fg-3">
                                <span data-port-state={state} data-instigator-none="">
                                    {text('instigatorNone')}
                                </span>
                            </PropertyText>
                        )}
                        <Button
                            size="xs"
                            variant="outline"
                            className={missing ? 'border-warn text-warn' : undefined}
                            data-port-state={state}
                            data-logic-connect-input={port.id}
                            onClick={() => connect({node: node.id, port: port.id, side: 'inputs'})}
                        >
                            <Plus />
                            {shell('connectOne')}
                        </Button>
                    </>
                ) : (
                    <PropertyText className={missing ? 'text-warn' : 'text-fg-3'}>
                        <span data-port-state={state}>
                            {missing ? shell('portRequiredOpen') : noInstigator ? text('instigatorNone') : text('notConnected')}
                        </span>
                    </PropertyText>
                )}
            </FieldRow>
        </div>
    );
}

/** The three independent model axes stay next to one another. Each cell remains the ordinary input row, so
 *  literals, wires, exposed inputs, validation and field menus keep one implementation. */
export function ModelTransformAxisGrid({axes}: {axes: readonly {id: string; content: ReactNode}[]}) {
    return (
        <div className="min-w-0 overflow-x-auto pb-0.5" role="group" aria-label={t('logic.modelTransformAxes')} data-model-transform-axes="">
            <div className="grid min-w-[18rem] grid-cols-3 gap-1.5 [&_[data-slot=property-row-control]]:justify-start [&_[data-slot=property-row-label]]:min-h-5 [&_[data-slot=property-row]>div]:grid-cols-1 [&_[data-slot=property-row]>div]:gap-y-1">
                {axes.map(axis => (
                    <div key={axis.id} className="min-w-0" data-model-transform-axis={axis.id}>
                        {axis.content}
                    </div>
                ))}
            </div>
        </div>
    );
}
function InputPortRows({
    ws,
    node,
    meta,
    ports
}: {
    ws: LogicWorkspaceState;
    node: ForgeGraphNode;
    meta: CapabilityDefinition | undefined;
    ports: ReturnType<typeof authorPorts>;
}) {
    if (!forgeModelTransformCapabilityIds.has(node.capabilityId))
        return (
            <>
                {ports.map(port => (
                    <InputPortRow key={port.id} ws={ws} node={node} meta={meta} port={port} />
                ))}
            </>
        );
    const ids = ['x', 'y', 'z'] as const,
        axes = ids.map(id => ports.find(port => port.id === id));
    if (axes.some(port => !port))
        return (
            <>
                {ports.map(port => (
                    <InputPortRow key={port.id} ws={ws} node={node} meta={meta} port={port} />
                ))}
            </>
        );
    const axisIds = new Set(ids),
        first = ports.findIndex(port => axisIds.has(port.id as (typeof ids)[number]));
    return (
        <>
            {ports.map((port, index) =>
                axisIds.has(port.id as (typeof ids)[number]) ? (
                    index === first ? (
                        <ModelTransformAxisGrid
                            key="model-transform-axes"
                            axes={axes.map(axis => ({id: axis!.id, content: <InputPortRow ws={ws} node={node} meta={meta} port={axis!} />}))}
                        />
                    ) : null
                ) : (
                    <InputPortRow key={port.id} ws={ws} node={node} meta={meta} port={port} />
                )
            )}
        </>
    );
}

/** 作用对象还空着时，直接从这里选一张「选目标」卡：它作为一张独立的卡放在左边、连到这个口，之后照样能换、能拆。
 *  只列能接上这个口、游戏里能用、不用先在地图上点选对象的卡。 */
function RecipientChoice({ws, node, port, missing}: {ws: LogicWorkspaceState; node: ForgeGraphNode; port: string; missing: boolean}) {
    const {document, disabled} = ws,
        language = useLanguage();
    const choices = useMemo(() => {
        const held = ws.heldWire({node: node.id, port, side: 'inputs'});
        if (!held) return [];
        return authoringLibrary(document).flatMap(entry => {
            // The map-object card refuses here until an object is picked, so it is never offered in this list.
            if (entry.status !== 'exportable' || entry.role !== 'target') return [];
            const match = ws.candidate(entry.capability, held);
            return 'refusal' in match ? [] : [{entry, match}];
        });
    }, [document, node.id, port, language]); // eslint-disable-line react-hooks/exhaustive-deps
    if (!choices.length)
        return (
            <PropertyText className={missing ? 'text-warn' : 'text-fg-3'}>
                <span data-port-state={missing ? 'required' : 'optional'}>{missing ? shell('portRequiredOpen') : text('notConnected')}</span>
            </PropertyText>
        );
    const choose = (capabilityId: string) => {
        const chosen = choices.find(row => row.entry.capability.id === capabilityId),
            at = ws.positions.get(node.id);
        if (!chosen || !at) return;
        const {entry, match} = chosen;
        ws.place(entry.capability.id, entry.bindingId, ws.spot({x: at.position.x - nodeWidth - 72, y: at.position.y}, nodeHeight(entry.capability)), {
            end: {node: node.id, port, side: 'inputs'},
            port: match.port,
            parameters: match.parameters,
            existingNode: match.existingNode
        });
    };
    return (
        <span data-port-state={missing ? 'required' : 'optional'} data-logic-recipient-choice={port} className="contents">
            <SelectField
                inline
                searchable
                label={shell('recipientChoose')}
                value=""
                disabled={disabled}
                onValueChange={choose}
                items={choices.map(({entry}) => ({value: entry.capability.id, label: entry.name}))}
            />
        </span>
    );
}
/** A port's name with its mark. Whether it still has to be wired is the row's own value (「必填，还没连线」), said once. */
function PortLabel({port, connected, label}: {port: Parameters<typeof PortMark>[0]['port']; connected: boolean; label: string}) {
    return (
        <span className="flex min-w-0 items-center gap-1.5">
            <span className="inline-flex size-3 shrink-0 [&_.logic-port-mark]:static!">
                <PortMark port={port} connected={connected} />
            </span>
            <span className="min-w-0 truncate">{label}</span>
        </span>
    );
}

function NodeInspector({ws, onLocateCapability}: {ws: LogicWorkspaceState; onLocateCapability?: (capabilityId: string) => void}) {
    const {document, disabled, names, signal, onError} = ws,
        chosen = ws.chosen!,
        {node, meta} = chosen;
    const [preview, setPreview] = useState(false);
    const [soundSourceChoice, setSoundSourceChoice] = useState<{node: string; source: LogicSoundSource} | null>(null);
    const pendingFields = useContext(PendingFields),
        project = useContext(HostLevelContext),
        latest = useRef({document, nodeId: node.id, disabled, project}),
        live = useRef(true);
    latest.current = {document, nodeId: node.id, disabled, project};
    useEffect(() => {
        live.current = true;
        return () => {
            live.current = false;
        };
    }, []);
    const objectiveTarget = objectiveExtraTimeTarget(document, node),
        literalInputs = objectiveInputLiterals(document, node);
    const objectiveRecipient = useResourceRow(
        'objective',
        resourceReferenceFromValue(node.inputs?.objectives) ?? null,
        {level: project, capabilityId: node.capabilityId, port: 'objectives'},
        !objectiveTarget.extraTime || objectiveTarget.recipientConnected
    );
    const objectiveRepairable =
        objectiveTarget.repairable ||
        (objectiveTarget.ownsFields && !objectiveTarget.recipientConnected && (objectiveRecipient.changed || objectiveRecipient.listed === false));
    const connectedObjectiveAction = objectiveTarget.dynamicActions.length
        ? objectiveTargetHelp(node.capabilityId, node.parameters, literalInputs, objectiveTarget.dynamicActions)
        : undefined;
    const useGlobalTarget = async () => {
        if (disabled || !objectiveRepairable) return;
        const current = () =>
            live.current &&
            !signal?.aborted &&
            latest.current.document === document &&
            latest.current.nodeId === node.id &&
            latest.current.project === project &&
            !latest.current.disabled;
        let reference: ResourceReference | undefined;
        if (!objectiveTarget.recipientConnected) {
            try {
                const table = await loadResourceKind('objective', {level: project, capabilityId: node.capabilityId, port: 'objectives'});
                if (!current()) return;
                const main = table?.entries.find(row => row.id === 'layer:main');
                if (!main) throw Error(t('logic.objectiveChoice.mainObjectiveUnavailable'));
                reference = {id: main.id, revision: main.revision};
            } catch (error) {
                if (!current()) return;
                throw error;
            }
        }
        // The response belongs to this exact draft and host. This fixed-shape edit must not sweep older unsupported wires.
        if (!current()) return;
        const next = structuredClone(document);
        if (!useGlobalObjectiveTarget(next, node.id, reference)) throw Error(t('logic.objectiveChoice.targetChanged'));
        ws.onChange(next, 'objective-global:' + node.id);
    };
    const name = names.get(node.id) ?? '';
    const firstAlternative = meta?.unavailable?.alternatives?.[0];
    // A preview exists only where the evaluator implements the node's own operation.
    const previewable = !!meta?.graph && isEvaluatedTier(meta.graph.execution) && logicPreviewIsImplemented(node.capabilityId, meta.kind);
    // 触发卡发生在哪个对象上由挂载决定：挂在对象上的那张、或还没进关卡的行为工坊里，不出现地址框。
    const mountDecides = meta?.kind === 'trigger' && (document.layout.host?.trigger === node.id || !project);
    const inactiveFields = inactiveParameters(node);
    const parameters = (meta?.graph?.parameters ?? []).filter(
        parameter =>
            (!objectiveTarget.ownsFields || parameter.id !== 'chain') &&
            !inactiveFields.has(parameter.id) &&
            !settledParameter(parameter, node.parameters[parameter.id]) &&
            !(mountDecides && parameter.type === 'object-address' && node.parameters[parameter.id] === undefined)
    );
    // 当前设置下在游戏里不起作用的输入（例如整关灯光的过渡、位置和数量）不出现，除非还有连线接着它。
    // A play card's sound is a game sound or a pack event, never both: only the chosen side's field shows.
    const soundSource = logicSoundSource(node.capabilityId, node.inputs, soundSourceChoice?.node === node.id ? soundSourceChoice.source : undefined);
    const inactive = soundSource ? new Set([...inactiveInputs(node), soundSource === 'game' ? 'clip' : 'sound']) : inactiveInputs(node);
    const inputs = authorPorts(meta?.graph?.inputs ?? []).filter(
        port =>
            (!objectiveTarget.ownsFields || objectiveTarget.recipientConnected || port.id !== 'objectives') &&
            (!inactive.has(port.id) || document.graph.edges.some(edge => edge.to.node === node.id && edge.to.port === port.id))
    );
    const switchSoundSource = (source: LogicSoundSource) => {
        if (source === soundSource) return;
        setSoundSourceChoice({node: node.id, source});
        // The old side's value goes in one undoable edit; the pack side opens its picker straight away.
        try {
            if (node.inputs?.sound !== undefined || node.inputs?.clip !== undefined)
                ws.onChange(selectLogicGameSound(document, node.id, undefined), 'sound-source:' + node.id);
        } catch (error) {
            onError(error);
            return;
        }
        if (source === 'custom') void ws.pickAudio(node.id, 'clip');
    };
    // 「对谁」是动作卡的接收者那一个口；其余能填或要接的都在「设置」。
    const recipientPort = meta?.graph?.recipients?.input,
        targets = inputs.filter(port => port.id === recipientPort),
        settings = inputs
            .filter(port => port.id !== recipientPort && port.type !== 'execution')
            // The chosen sound field sits right under the source switch.
            .sort((a, b) => Number(!!soundSource && ['sound', 'clip'].includes(b.id)) - Number(!!soundSource && ['sound', 'clip'].includes(a.id)));
    // 没有能填的东西（例如「全部敌人实体」这类数据卡）时，检查器写这张卡做什么、给出什么，不留一块空白。
    const nothingToFill =
        !objectiveTarget.extraTime &&
        !vanillaTriggerKind(node.capabilityId) &&
        !targets.length &&
        !settings.length &&
        !parameters.length &&
        !cardCostAllowed(meta);
    const gives = nothingToFill ? authorPorts(meta?.graph?.outputs ?? []).filter(port => port.type !== 'execution') : [];
    const summary = nothingToFill && meta ? nodeCopy(meta).summary : '';
    return (
        <PanelBody data-node-inspector={node.id}>
            {nothingToFill && (summary || gives.length > 0) && (
                <PanelSection title={shell('sectionGives')} data-logic-section="gives">
                    {summary && <p className="m-0 text-ui-sm leading-relaxed text-fg-2">{summary}</p>}
                    {gives.length > 0 && (
                        <ul className="m-0 mt-1 grid list-none gap-1 p-0">
                            {gives.map(port => (
                                <li key={port.id} className="flex min-w-0 items-center gap-2 text-ui-sm text-fg-1">
                                    <span aria-hidden="true" className="size-2 shrink-0 rounded-full border-2 border-current text-fg-3" />
                                    <span className="min-w-0 truncate">{nodePortLabel(port, node.capabilityId)}</span>
                                </li>
                            ))}
                        </ul>
                    )}
                </PanelSection>
            )}
            {objectiveTarget.extraTime && (
                <ObjectiveExtraTimeTargetField
                    node={node}
                    target={{...objectiveTarget, repairable: objectiveRepairable}}
                    recipient={objectiveRecipient}
                    disabled={disabled}
                    onUseGlobal={useGlobalTarget}
                    onError={onError}
                />
            )}
            {connectedObjectiveAction && (
                <p className="m-0 py-1 text-ui-sm leading-relaxed text-fg-2" data-objective-connected-action="">
                    {connectedObjectiveAction}
                </p>
            )}
            {meta?.unavailable && (
                <div data-withheld-reason={meta.unavailable.key}>
                    <PanelWarning
                        tone="danger"
                        action={
                            firstAlternative && onLocateCapability
                                ? {label: text('useInstead'), onClick: () => onLocateCapability(firstAlternative)}
                                : undefined
                        }
                    >
                        {text('withheld') + ' · ' + unavailableReason(meta.unavailable)}
                    </PanelWarning>
                </div>
            )}
            {vanillaTriggerKind(node.capabilityId) && (
                <PanelSection>
                    <VanillaWorldObjectField
                        kind={vanillaTriggerKind(node.capabilityId)!}
                        value={vanillaTriggerSelection(document, node.id)}
                        label={t('logic.vanillaTrigger.label')}
                        disabled={disabled}
                        onError={onError}
                        help={t('logic.vanillaTrigger.help')}
                        onChange={(value, chosenProject) => {
                            try {
                                if (ws.latest.current !== document) throw Error(t('authoringMessages.logicInspector.behaviorChanged'));
                                if (!chosenProject && !project) throw Error(t('authoringMessages.logicInspector.chooseLevel'));
                                ws.onChange(selectVanillaTrigger(document, chosenProject ?? project!, node.id, value), 'vanilla-source:' + node.id);
                            } catch (error) {
                                onError(error);
                            }
                        }}
                    />
                </PanelSection>
            )}
            {targets.length > 0 && (
                <PanelSection title={shell('sectionTarget')} data-logic-section="target">
                    <InputPortRows ws={ws} node={node} meta={meta} ports={targets} />
                </PanelSection>
            )}
            {(settings.length > 0 || parameters.length > 0 || cardCostAllowed(meta) || meta?.graph?.execution === 'pure') && (
                <PanelSection title={shell('sectionSettings')} data-logic-section="settings">
                    {soundSource && (
                        <PropertyRow label={t('logic.soundSource.label')} width="stacked">
                            <ToggleGroup
                                variant="segmented"
                                size="sm"
                                className="w-full"
                                aria-label={t('logic.soundSource.label')}
                                data-logic-sound-source={soundSource}
                                disabled={disabled}
                                value={[soundSource]}
                                onValueChange={value => {
                                    const next = value[0];
                                    if (next === 'game' || next === 'custom') switchSoundSource(next);
                                }}
                            >
                                <ToggleGroupItem value="game">{t('logic.soundSource.game')}</ToggleGroupItem>
                                <ToggleGroupItem value="custom">{t('logic.soundSource.customLabel')}</ToggleGroupItem>
                            </ToggleGroup>
                        </PropertyRow>
                    )}
                    {settings.length > 0 && <InputPortRows ws={ws} node={node} meta={meta} ports={settings} />}
                    {parameters.map(parameter => {
                        const label = nodeParameterLabel(node.capabilityId, parameter.id),
                            {menu, note} = exposeActions(ws, {node: node.id, kind: 'parameter', name: parameter.id}, label);
                        const promote: MenuAction[] =
                            parameter.role === 'value'
                                ? [
                                      {
                                          id: 'promote',
                                          label: text('promoteParameter'),
                                          icon: <ArrowLeft />,
                                          disabled,
                                          data: {'data-logic-promote': parameter.id},
                                          run: () => ws.promote(node.id, parameter.id, true)
                                      }
                                  ]
                                : [];
                        return (
                            <div
                                key={node.id + ':' + parameter.id}
                                {...editorField('parameter:' + parameter.id)}
                                data-behavior-input-target={node.id + '.' + parameter.id}
                            >
                                {isTerminalSlotField(node.capabilityId, parameter.id) ? (
                                    node.parameters.kind !== 'log' && (
                                        <TerminalSlotField ws={ws} node={node} label={label} help={nodeParameterHelp(parameter.id)} menu={menu} />
                                    )
                                ) : (
                                    <ParameterField
                                        parameter={parameter}
                                        resourceAddress
                                        levelCard={{document: ws.document, node: node.id}}
                                        parameters={node.parameters}
                                        inputs={literalInputs}
                                        value={node.parameters[parameter.id]}
                                        disabled={disabled}
                                        capabilityId={node.capabilityId}
                                        signal={signal}
                                        onError={onError}
                                        title={name}
                                        note={note}
                                        missing={ws.missingFields.has(node.id + ':parameter:' + parameter.id)}
                                        pending={pendingFields.has(node.id + ':parameter:' + parameter.id)}
                                        help={helpText(
                                            nodeParameterHelp(parameter.id),
                                            chosen.groups.some(group => group.parameter === parameter.id) && text('expandPortsHelp')
                                        )}
                                        menu={[...menu, ...promote]}
                                        onChange={value => ws.setParameter(node.id, parameter.id, value)}
                                    />
                                )}
                                {parameter.id === 'placement' &&
                                    node.capabilityId === 'forge.action.presentation.hud_value' &&
                                    node.parameters.placement === 'screen' && <HudPlacementField ws={ws} node={node} />}
                            </div>
                        );
                    })}
                    <InspectorCardCost ws={ws} node={node} meta={meta} name={name} />
                    {meta?.graph?.execution === 'pure' &&
                        (previewable ? (
                            <SummaryRow label={shell('preview')} value={text('previewNode')} data-logic-preview-open="" onClick={() => setPreview(true)} />
                        ) : (
                            <PropertyRow label={shell('preview')} help={text('previewUnavailable')}>
                                <PropertyText className="text-fg-3">
                                    <span data-preview-unavailable={node.capabilityId}>{text('previewInGame')}</span>
                                </PropertyText>
                            </PropertyRow>
                        ))}
                </PanelSection>
            )}
            <InspectorCardOptions ws={ws} node={node} meta={meta} name={name} />
            {previewable && (
                <DialogShell
                    open={preview}
                    onOpenChange={setPreview}
                    size="md"
                    title={name + ' · ' + shell('preview')}
                    description={text('previewHint')}
                    className={logicDialogCap}
                >
                    <LogicNodePreview document={document} nodeId={node.id} onError={onError} />
                </DialogShell>
            )}
        </PanelBody>
    );
}

/** The cost of a host action (FORGE-FRAMEWORK §3.2 I-PLAN 成本): every resource the step pays, in declaration order,
 *  exactly as the plan writes it. The side panel holds one summary row; the rows are edited in a dialog, each change one
 *  undoable edit, and a card that pays nothing declares no rows at all. Picking the resource of a row enters a view inside
 *  the same dialog. A row with no resource picked yet is a draft the refusal line names. */
function InspectorCardCost({ws, node, meta, name}: {ws: LogicWorkspaceState; node: ForgeGraphNode; meta: CapabilityDefinition | undefined; name: string}) {
    const [open, setOpen] = useState(false);
    if (!cardCostAllowed(meta)) return null;
    const items = node.cost?.cost ?? [],
        issues = cardCostIssues(node, meta);
    const write = (next: readonly GraphCostItem[]) => ws.setCost(node.id, next.length ? {cost_policy: 'require', cost: next} : undefined);
    const add = (
        <IconButton
            size="icon-sm"
            label={shell('costAdd')}
            icon={<Plus />}
            data-cost-add=""
            disabled={ws.disabled || items.length >= costMaximumItems}
            onClick={() => write([...items, {resource: {resourceKind: 'item', id: '', revision: ''}, amount: 1}])}
        />
    );
    return (
        <div data-inspector-cost="">
            <SummaryRow
                label={text('costRow')}
                value={<span data-inspector-cost-summary="">{cardCostSummary(node.cost) || text('costNothing')}</span>}
                tone={issues.length ? 'warn' : 'default'}
                onClick={() => setOpen(true)}
            />
            {issues.map((issue, index) => (
                <PanelWarning key={issue.field + ':' + issue.code + ':' + index} tone="danger" data-inspector-cost-issue={issue.code}>
                    {cardOptionIssueText(issue)}
                </PanelWarning>
            ))}
            <DialogShell
                open={open}
                onOpenChange={setOpen}
                size="md"
                flush
                className={cn('sm:h-auto', logicDialogCap)}
                title={name + ' · ' + text('costRow')}
                description={text('costHelp')}
                actions={add}
            >
                <CostRows ws={ws} items={items} write={write} />
            </DialogShell>
        </div>
    );
}
function CostRows({ws, items, write}: {ws: LogicWorkspaceState; items: readonly GraphCostItem[]; write: (next: readonly GraphCostItem[]) => void}) {
    const nav = useDialogNav(),
        project = useContext(HostLevelContext);
    const replace = (index: number, item: GraphCostItem | null) => write(items.flatMap((row, at) => (at === index ? (item ? [item] : []) : [row])));
    const subview = (id: string) => {
        const index = Number(id.replace('cost-resource:', ''));
        const item = items[index];
        if (!item) return undefined;
        return (
            <div className="-mx-5 -my-4 flex h-full min-h-[min(28rem,60dvh)] flex-col">
                <ResourcePicker
                    kind={item.resource.resourceKind}
                    name={shell('costResource')}
                    value={item.resource}
                    project={project}
                    onPick={reference => {
                        replace(index, {...item, resource: {resourceKind: item.resource.resourceKind, ...reference}});
                        nav.pop();
                    }}
                />
            </div>
        );
    };
    // 弹窗是 flush 的：表在自己的滚动区里，选资源那一层由 DialogNavOutlet 画（它自带边距）。
    return (
        <DialogNavOutlet subview={subview}>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
                <DialogList empty={<p className="m-0 py-2 text-ui-sm text-fg-3">{shell('costNone')}</p>}>
                    {items.map((item, index) => (
                        <CostRow
                            key={index}
                            index={index}
                            item={item}
                            disabled={ws.disabled}
                            project={project}
                            onChange={next => replace(index, next)}
                            onPick={() => nav.push({id: 'cost-resource:' + index, title: shell('costResource')})}
                        />
                    ))}
                </DialogList>
            </div>
        </DialogNavOutlet>
    );
}
function CostRow({
    index,
    item,
    disabled,
    project,
    onChange,
    onPick
}: {
    index: number;
    item: GraphCostItem;
    disabled: boolean;
    project: MapProject | null;
    onChange: (item: GraphCostItem | null) => void;
    onPick: () => void;
}) {
    const chosen = item.resource.id ? {id: item.resource.id, revision: item.resource.revision} : null;
    const named = useResourceName(item.resource.resourceKind, chosen, project),
        amountId = useId();
    return (
        <div
            data-cost-row={index}
            className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_5.5rem_auto] items-center gap-1.5 py-0.5 max-sm:grid-cols-[minmax(0,1fr)_5.5rem_auto]"
        >
            <SelectField
                label={shell('costKind')}
                disabled={disabled}
                value={item.resource.resourceKind}
                items={graphResourceKinds.map(kind => ({value: kind, label: nodeTerm('resourceKind', kind)}))}
                onValueChange={kind => onChange({...item, resource: {resourceKind: kind as GraphCostItem['resource']['resourceKind'], id: '', revision: ''}})}
            />
            <Button
                variant="outline"
                disabled={disabled}
                onClick={onPick}
                aria-label={shell('costResource')}
                data-cost-resource={index}
                className="h-field min-w-0 justify-between gap-1 px-2 font-normal max-sm:col-span-full max-sm:row-start-2"
            >
                <span className={cn('min-w-0 truncate', !chosen && 'text-fg-4')}>{resourceShown(named, chosen, item.resource.resourceKind)}</span>
                <Search aria-hidden="true" className="size-3.5 shrink-0 text-fg-3" />
            </Button>
            <span className="contents">
                <span id={amountId} className="sr-only">
                    {shell('costAmount')}
                </span>
                <NumberField
                    inline
                    aria-labelledby={amountId}
                    min={1}
                    step={1}
                    format={wholeNumber}
                    disabled={disabled}
                    value={item.amount}
                    prefix={<span className="text-fg-3">×</span>}
                    onValueChange={next => {
                        if (next !== null) onChange({...item, amount: next});
                    }}
                />
            </span>
            <IconButton
                variant="destructive-ghost"
                size="icon-xs"
                label={shell('costRemove')}
                icon={<Trash2 />}
                disabled={disabled}
                onClick={() => onChange(null)}
            />
        </div>
    );
}

/** 存成模块的弹窗：从画布、菜单与模块面板打开。 */
export function LogicModuleDialogs({ws}: {ws: LogicWorkspaceState}) {
    const {moduleDialog, setModuleDialog, document, signal} = ws;
    return moduleDialog === 'save' ? (
        <BehaviorModuleSaveDialog
            rows={selectionModulePorts(ws.latest.current, [...ws.selectedNodes])}
            name={behaviorModuleDefaultName(document)}
            source={row => ({card: ws.names.get(row.inner.node) ?? row.inner.node, port: ws.portLabel(row.inner, row.side)})}
            signal={signal}
            onClose={() => setModuleDialog(null)}
            onConfirm={(texts, name) => void ws.finishModuleSave(texts, name)}
        />
    ) : null;
}
