/**
 * 消耗品编辑器：一件以原版消耗品为底的作品，在统一编辑器外壳里，和武器同一布局。
 *
 * 左栏「大纲 / 整件 / 问题」，右栏「数值 / 外观 / 触发」。手持和使用动作来自原版物品；编辑名字、拾取数量、工具数值和可见模型的整体姿态。
 * 「用了之后发生什么」挂在「装备使用开始」上的行为里（右栏「触发」）。原版物品模型进入共用 3D 装配台；
 * 整体外观姿态使用装备共用的编辑、保存与导出字段；撤销、保存、检查与导出确认都由外壳管。
 */
import {withContentIds} from '../../forge/content-ids.ts';
import * as React from 'react';
import {GearUseInLevelButton} from './workshop-use-in-level.tsx';
import {useRouter} from '@tanstack/react-router';
import {Box, Boxes, GitBranch, ListChecks, ListTree, Package, RotateCcw, Move, Rotate3D, Scaling, MousePointer2, Trash2, Wrench} from 'lucide-react';
import {EditorShell} from '../../shared/editor/shell.tsx';
import {editorField, type SelectedObject} from '../../shared/editor/inspector.tsx';
import {WorkshopInspector} from '../../shared/editor/workshop-inspector.tsx';
import type {EditorContext, EditorDefinition} from '../../shared/editor/definition.ts';
import {ProblemList, type EditorProblem, type ProblemField} from '../../shared/editor/problems.tsx';
import {IconButton} from '../../shared/ui/button.tsx';
import {FieldHelp} from '../../shared/ui/field-help.tsx';
import {Empty} from '../../shared/ui/empty.tsx';
import {PanelBody, PanelSection, PanelWarning} from '../../shared/ui/panel-section.tsx';
import {PairCells, PropertyRow} from '../../shared/ui/property-row.tsx';
import {Toolbar} from '../../shared/ui/toolbar.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {useSession} from '../../shared/api/queries.ts';
import {getLanguage, onLanguageChange, t} from '../../shared/i18n/i18n.ts';
import type {DocumentStore} from '../../shared/storage/document-store.ts';
import {
    consumableAmount,
    consumableAmountHints,
    itemProjectBase,
    itemAppearanceComponent,
    itemAppearanceSlot,
    type ConsumableProject
} from '../../forge/equipment/consumable-data.ts';
import {
    gearPartBlockFields,
    gearPartExportBlock,
    gearPartMaximumMagnitude,
    gearPartTransformFor,
    withGearPartTransform,
    type GearPartTransformRead
} from '../../forge/equipment/gear-part-transforms.ts';
import {equipmentDomain} from '../../forge/equipment/equipment-authoring.ts';
import {nativeNumberLimits, nativeNumberProblem, weaponField, weaponFieldText, weaponFieldHelp} from '../../forge/equipment/weapon-fields.ts';
import {isConsumableProject, validateState, type EquipmentProject} from '../../forge/equipment/workshop-data.ts';
import {toolBlocksFor, toolFieldShown, weaponToolOriginal, weaponToolChecks, weaponToolLabel} from '../../forge/equipment/weapon-tool-fields.ts';
import {WhereUsed} from '../where-used/where-used-button.tsx';
import {colorText, ToolFields} from './workshop-more-settings.tsx';
import {CommitText, StatNumber, useCommitNumber} from './workshop-number.tsx';
import {PackFields, exportPack} from '../../shared/editor/export-destinations.tsx';
import {createCommunityDraft} from '../../shared/editor/community-draft.ts';
import {createPackDraft} from '../../shared/editor/content-pack-draft.ts';
import {equipmentText} from './equipment-copy.ts';
import {equipmentDocumentSource, equipmentTriggerHost, hostedBehaviorOverlay, unfinishedBehaviorProblems, checkWeaponBehaviors} from './hosted-triggers.tsx';
import {ChangeSummary} from './change-summary.tsx';
import {EquipmentAssistantLink} from './equipment-assistant-link.tsx';
import {addEquipmentModel, editEquipment, runEquipmentCommand, useEquipmentCommandEnv} from './equipment-command-run.ts';
import {equipmentObjectCommands} from './equipment-object-commands.ts';
import type {EquipmentCommandEnv} from './commands/equipment-command-context.ts';
import {backToWorkshop, equipmentBackupAndCommunity} from './workshop-editor.tsx';
import {downloadEquipmentBackup, weaponPackBuilder} from './equipment-assistant.ts';
import {readWeaponFileSets, weaponDocument} from './weapon-package-files.ts';
import type {WorkshopCatalog, WorkshopState} from './workshop-types.ts';
import {WorkshopStage, WorkshopViewControls, type StageHandle, type StageStatus, type StageTool} from './workshop-stage.tsx';
import {WorkshopTestConclusion} from './workshop-test-conclusion.tsx';
import {OutlineRoot, OutlineRow} from './workshop-slots.tsx';
import {FlowStages} from './workshop-flow-stages.tsx';
import {AddModelAttachment, ModelAttachmentFields, modelAttachmentKindLabel} from './workshop-model-attachments.tsx';
import {POSE_FORMAT, PoseRow} from './workshop-parts.tsx';
import {modelAttachmentSourceName} from '../../shared/editor/model-source-picker.tsx';
import {checkModelAttachments, type ModelAttachmentIssue} from '../../shared/editor/model-attachment-check.ts';
import {checkWorkshopModels, workshopModelProblems} from './workshop-model-check.ts';
import {WorkshopBehaviors} from './workshop-behaviors.tsx';
import {errorMessage, jsonEqual} from '../../forge/json.ts';

type ConsumableContext = EditorContext<ConsumableProject>;

function consumableProblemsOf(catalog: WorkshopCatalog, state: ConsumableProject): EditorProblem[] {
    const result = validateState(catalog, state),
        base = itemProjectBase(catalog, state.item);
    const toolChecks = base?.tool && state.toolFields !== undefined ? weaponToolChecks(base.tool, state.toolFields, state.item) : undefined;
    const tools = new Set([...(toolChecks?.errors ?? []), ...(toolChecks?.warnings ?? [])]);
    const amount = new Set([t('workshop.consumable.amountInvalid'), ...(state.amount ? consumableAmountHints(state.amount) : [])]);
    const modelHosts = new Set((state.modelAttachments ?? []).map((_, index) => t('workshop.validation.modelHost', {index: index + 1})));
    const values = (field: string): ProblemField => ({object: null, page: 'values', field});
    const fieldOf = (message: string): ProblemField | undefined =>
        message === t('workshop.validation.reservedId') || message === t('workshop.validation.blockId')
            ? values('blockId')
            : amount.has(message)
              ? values('amount')
              : message === t('workshop.validation.name')
                ? values('name')
                : message === t('workshop.validation.modelAttachments') || modelHosts.has(message)
                  ? values('modelAttachments')
                  : tools.has(message)
                    ? values('tools')
                    : undefined;
    const seen = new Set<string>(),
        list: EditorProblem[] = [];
    const add = (severity: EditorProblem['severity'], message: string) => {
        const id = severity + ':' + message;
        if (!seen.has(id)) {
            seen.add(id);
            list.push({id, severity, message, field: fieldOf(message)});
        }
    };
    for (const message of result.errors) add('blocker', message);
    for (const message of result.warnings) add('warning', message);
    return list;
}

function consumableChanges(catalog: WorkshopCatalog, state: ConsumableProject) {
    const base = itemProjectBase(catalog, state.item),
        rows: {id: string; label: string; value: string; original: string; field: string}[] = [];
    if (state.equipmentType === 'consumable' && base && state.amount && (state.amount.min !== base.amount.min || state.amount.max !== base.amount.max))
        rows.push({
            id: 'amount',
            field: 'amount',
            label: equipmentText('amount'),
            value: `${state.amount.min}–${state.amount.max}`,
            original: `${base.amount.min}–${base.amount.max}`
        });
    if (state.terminalItemShortName !== undefined && typeof base?.row.terminalItemShortName === 'string')
        rows.push({
            id: 'terminalItemShortName',
            field: 'terminalItemShortName',
            label: weaponFieldText(weaponField('weapon.Item.terminalItemShortName')),
            value: state.terminalItemShortName,
            original: base.row.terminalItemShortName
        });
    for (const [block, fields] of Object.entries(state.toolFields ?? {}))
        for (const [path, value] of Object.entries(fields)) {
            const field = toolBlocksFor(base?.tool ?? '')
                .find(row => row.block === block)
                ?.fields.find(row => row.path === path);
            const original = field ? weaponToolOriginal(state.item, block, field)?.value : undefined;
            const shown = (entry: unknown) =>
                entry === undefined
                    ? t('workshop.panels.pendingVanilla')
                    : field && (typeof entry === 'number' || typeof entry === 'string')
                      ? String(toolFieldShown(field, entry))
                      : (colorText(entry) ?? JSON.stringify(entry));
            rows.push({
                id: `tool-${block}-${path}`,
                field: `tool:${block}:${path}`,
                label: field ? weaponToolLabel(block, path) : t('workshop.validation.unknownField', {key: `${block}.${path}`}),
                value: shown(value),
                original: shown(original)
            });
        }
    for (const [index, attachment] of (state.modelAttachments ?? []).entries())
        rows.push({
            id: 'model-' + attachment.id,
            field: 'modelAttachments',
            label: t('workshop.modelAttachment.changeLabel', {index: index + 1}),
            value: modelAttachmentSourceName(attachment.source),
            original: t('workshop.extra.none')
        });
    const pose = gearPartTransformFor(state, itemAppearanceComponent);
    if (pose)
        rows.push({
            id: 'appearance',
            field: 'appearance',
            label: t('workshop.consumable.body'),
            value: [pose.localPosition ?? [0, 0, 0], pose.localEulerAngles ?? [0, 0, 0], pose.localScale ?? [1, 1, 1]].map(row => row.join(' / ')).join(' · '),
            original: t('workshop.transform.none')
        });
    return rows;
}

/** 右栏抬头：整件（用途、底物品与直接改名，⋯ 里恢复物品外观），或选中的模型附件（⋯ 里移除）。 */
function consumableHeader(catalog: WorkshopCatalog, context: ConsumableContext, env: EquipmentCommandEnv): SelectedObject {
    const state = context.document,
        posed = !!gearPartTransformFor(state, itemAppearanceComponent);
    const attachment = state.modelAttachments?.find(entry => entry.id === context.selection.at(-1));
    if (attachment) {
        const name = modelAttachmentSourceName(attachment.source);
        return {
            type: equipmentText('itemParts'),
            name,
            icon: <Boxes />,
            facts: [modelAttachmentKindLabel(attachment)],
            menu: [
                {
                    id: 'remove',
                    label: t('workshop.modelAttachment.remove', {name}),
                    icon: <Trash2 />,
                    danger: true,
                    data: {'data-remove-model-attachment': ''},
                    run: () => {
                        if (runEquipmentCommand(context, env, 'equipment.removeObjects', {objects: [attachment.id]})) context.select(null);
                    }
                }
            ]
        };
    }
    return {
        type: equipmentText('wholeItem'),
        name: state.name,
        icon: state.equipmentType === 'tool' ? <Wrench /> : <Package />,
        rename: {
            value: state.name,
            label: t('workshop.export.name'),
            required: true,
            field: 'name',
            data: {'data-consumable-name': ''},
            onValueChange: name => {
                runEquipmentCommand(context, env, 'equipment.rename', {name}, {merge: 'name'});
            },
            onCommit: context.seal
        },
        menu:
            state.equipmentType === 'consumable'
                ? [
                      {
                          id: 'reset-appearance',
                          label: t('workshop.transform.reset'),
                          icon: <RotateCcw />,
                          disabled: !posed,
                          reason: posed ? undefined : t('workshop.menu.reasonUnposed'),
                          run: () => {
                              runEquipmentCommand(context, env, 'equipment.reset', {fields: ['pose:item']});
                              context.seal();
                          }
                      }
                  ]
                : []
    };
}

/** 住在左栏「整件」页的字段。 */
const WHOLE_FIELDS: ReadonlySet<string> = new Set(['blockId', 'terminalItemShortName']);

type Props = {catalog: WorkshopCatalog; store: DocumentStore<EquipmentProject>; projectKey: string};
/** Consumables have no template to compare with; the equipment commands only ask weapons for their original. */
const noOriginal = (state: WorkshopState) => state;

export function ConsumableEditor({catalog, store, projectKey}: Props) {
    const router = useRouter();
    const language = React.useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    const signedIn = !!useSession().data;
    const [communityDraft] = React.useState(createCommunityDraft);
    const [packDraft] = React.useState(() => createPackDraft('weapon:' + projectKey));
    const [modelCheck, setModelCheck] = React.useState<{attachments: ConsumableProject['modelAttachments']; issues: ModelAttachmentIssue[]} | null>(null);
    const onModelCheck = React.useCallback(
        (attachments: ConsumableProject['modelAttachments'], issues: ModelAttachmentIssue[]) => setModelCheck({attachments, issues}),
        []
    );
    const stageRef = React.useRef<StageHandle | null>(null);
    const [tool, setTool] = React.useState<StageTool>('select');
    const [lifetime] = React.useState(() => new AbortController());
    React.useEffect(() => () => lifetime.abort(), [lifetime]);
    const equipmentEnv = useEquipmentCommandEnv(catalog, noOriginal, projectKey, lifetime.signal);
    const source = React.useMemo(() => equipmentDocumentSource(store, projectKey, isConsumableProject), [store, projectKey]);
    const behaviorHost = React.useMemo(() => hostedBehaviorOverlay<ConsumableProject>(), []);
    const triggerHost = React.useMemo(() => equipmentTriggerHost<ConsumableProject>(projectKey), [projectKey, language]);

    const definition = React.useMemo<EditorDefinition<ConsumableProject>>(
        () => ({
            kind: 'weapon',
            label: t('site.workshop'),
            back: backToWorkshop(router),

            name: state => state.name,
            document: source,
            toolbar: context => (
                <>
                    <WhereUsed target={{kind: 'weapon', documentKey: projectKey}} />
                    <GearUseInLevelButton catalog={catalog} document={context.document} source={source} store={store} documentKey={projectKey} />
                </>
            ),
            check: state => {
                return [
                    ...consumableProblemsOf(catalog, state),
                    ...unfinishedBehaviorProblems(state.behaviors, equipmentDomain(state), state.name),
                    ...workshopModelProblems(
                        state.modelAttachments ?? [],
                        modelCheck && modelCheck.attachments === state.modelAttachments ? modelCheck.issues : null
                    )
                ];
            },
            describe: (state, id) => {
                const attachment = state.modelAttachments?.find(entry => entry.id === id);
                return attachment ? {type: equipmentText('itemParts'), name: modelAttachmentSourceName(attachment.source)} : null;
            },
            header: context => consumableHeader(catalog, context, equipmentEnv),
            fieldPanel: field => (WHOLE_FIELDS.has(field) ? 'whole' : field === 'modelAttachments' ? 'outline' : null),
            checkPanel: 'problems',
            library: [
                {
                    id: 'outline',
                    label: t('workshop.composition.title'),
                    icon: <ListTree />,
                    render: context => <ItemOutline catalog={catalog} context={context} env={equipmentEnv} />
                },
                {
                    id: 'whole',
                    label: t('workshop.whole.title'),
                    icon: <Box />,
                    render: context => <ItemWhole catalog={catalog} context={context} env={equipmentEnv} />,
                    badge: context => {
                        const count = consumableChanges(catalog, context.document).length;
                        return count ? {count, kind: 'edits', tone: 'neutral'} : null;
                    }
                },
                {id: 'triggers', label: t('editorShell.page.triggers'), icon: <GitBranch />, render: context => <FlowStages context={context} />},
                {
                    id: 'problems',
                    label: t('workshop.problems.title'),
                    icon: <ListChecks />,
                    render: context => (
                        <PanelBody className="p-3 pb-6" data-side-panel="problems">
                            <WorkshopTestConclusion projectKey={projectKey} />
                            <ProblemList
                                problems={context.problems}
                                onLocate={problem => {
                                    if (problem.field) context.locate(problem.field);
                                }}
                            />
                        </PanelBody>
                    )
                }
            ],
            assistant: context => (
                <EquipmentAssistantLink
                    context={context}
                    env={equipmentEnv}
                    documentKey={projectKey}
                    signal={lifetime.signal}
                    backup={state => downloadEquipmentBackup(store, projectKey, state)}
                    locate={field => context.locate({object: null, page: 'values', field: field.startsWith('amount:') ? 'amount' : field})}
                    view={() => ({
                        stage: () => stageRef.current,
                        controls: () => ({
                            page: {
                                summary: 'The page of the left panel: parts, item settings, triggers or problems',
                                values: ['outline', 'whole', 'triggers', 'problems'],
                                get: () => context.mode ?? null,
                                set: value => context.showLibrary(String(value))
                            }
                        })
                    })}
                />
            ),
            inspector: context =>
                context.selection.length
                    ? [
                          {
                              id: 'appearance',
                              render: () => (
                                  <WorkshopInspector
                                      page="settings"
                                      render={() => <ItemAttachmentPage catalog={catalog} context={context} env={equipmentEnv} />}
                                  />
                              )
                          }
                      ]
                    : [
                          {
                              id: 'values',
                              render: () => (
                                  <WorkshopInspector page="settings" render={() => <ValuesPage catalog={catalog} context={context} env={equipmentEnv} />} />
                              )
                          },
                          ...(context.document.equipmentType === 'consumable'
                              ? [
                                    {
                                        id: 'appearance' as const,
                                        render: () => (
                                            <WorkshopInspector page="settings" render={() => <ItemAppearancePage context={context} env={equipmentEnv} />} />
                                        )
                                    }
                                ]
                              : []),
                          {
                              id: 'triggers',
                              count: context.document.behaviors?.references.length,
                              render: () => (
                                  <WorkshopInspector
                                      page="triggers"
                                      render={() => (
                                          <div className="grid min-w-0 gap-2">
                                              {context.document.equipmentType === 'consumable' && <OriginalEffect catalog={catalog} state={context.document} />}
                                              <WorkshopBehaviors
                                                  context={context}
                                                  env={equipmentEnv}
                                                  host={triggerHost}
                                                  signal={lifetime.signal}
                                                  effectTemplateEntry
                                              />
                                          </div>
                                      )}
                                  />
                              )
                          }
                      ],
            viewport: context => (
                <>
                    <ConsumableModelCheck attachments={context.document.modelAttachments} onCheck={onModelCheck} />
                    <ConsumableViewport catalog={catalog} context={context} env={equipmentEnv} stageRef={stageRef} tool={tool} onTool={setTool} />
                </>
            ),
            commands: context => [
                {
                    id: 'workshop.center',
                    label: t('workshop.ui.resetView'),
                    group: t('workshop.preview.title'),
                    shortcuts: ['Home'],
                    run: () => stageRef.current?.center()
                },
                ...equipmentObjectCommands({context, env: equipmentEnv, locked: context.tier === 'phone', frame: () => stageRef.current?.frame()}),
                ...(context.document.equipmentType === 'consumable'
                    ? (['select', 'translate', 'rotate', 'scale'] as const).map((mode, index) => ({
                          id: 'item.tool.' + mode,
                          label: t('workshop.consumable.tool.' + mode),
                          group: t('workshop.consumable.body'),
                          shortcuts: [['Q', 'W', 'E', 'R'][index]!],
                          run: () => setTool(mode)
                      }))
                    : [])
            ],
            behaviorHost,
            export: {
                packTest: true,
                steps: state => [
                    {
                        id: 'values',
                        title: t('editorShell.page.values'),
                        render: () => (
                            <div className="grid gap-3">
                                <ChangeSummary rows={consumableChanges(catalog, state)} />
                            </div>
                        )
                    }
                ],
                keepContentIds: withContentIds,
                destinations: {
                    pack: {
                        identity: state => ({draft: packDraft, itemName: state.name, domain: 'weapon'}),
                        details: state => <PackFields draft={packDraft} itemName={state.name} domain="weapon" build={weaponPackBuilder(catalog, state)} />,
                        check: async (state, _scope) => {
                            const check = await checkWeaponBehaviors(state);
                            return [
                                ...consumableProblemsOf(catalog, state),
                                ...unfinishedBehaviorProblems(state.behaviors, equipmentDomain(state), state.name, check.sources),
                                ...check.problems,
                                ...(await checkWorkshopModels(state.modelAttachments ?? []))
                            ];
                        },
                        run: state => {
                            const appearance = gearPartExportBlock(state);
                            if (appearance) {
                                const exported = weaponDocument(readWeaponFileSets(catalog, [state])[0]!)?.weapons[0]?.blocks[
                                    'forge.gearPartCustomization.Block'
                                ];
                                if (!jsonEqual(exported, gearPartBlockFields(appearance))) throw Error(t('workshop.consumable.appearanceExportUnavailable'));
                            }
                            return exportPack(packDraft, state.name, 'weapon', weaponPackBuilder(catalog, state));
                        }
                    },
                    ...equipmentBackupAndCommunity(catalog, store, projectKey, {packDraft, communityDraft}, signedIn, lifetime.signal)
                }
            }
        }),
        [
            router,
            source,
            store,
            catalog,
            language,
            behaviorHost,
            triggerHost,
            projectKey,
            lifetime,
            equipmentEnv,
            signedIn,
            communityDraft,
            packDraft,
            tool,
            modelCheck,
            onModelCheck
        ]
    );

    return <EditorShell definition={definition} className="workshop-editor" />;
}

function ConsumableModelCheck({
    attachments,
    onCheck
}: {
    attachments: ConsumableProject['modelAttachments'];
    onCheck: (attachments: ConsumableProject['modelAttachments'], issues: ModelAttachmentIssue[]) => void;
}) {
    React.useEffect(() => {
        let active = true;
        void checkModelAttachments(attachments ?? [], 'weapon').then(issues => {
            if (active) onCheck(attachments, issues);
        });
        return () => {
            active = false;
        };
    }, [attachments, onCheck]);
    return null;
}

/** 「大纲」：整件物品与它的模型附件（物品部件）。点一行只选中；「＋」打开模型库。 */
function ItemOutline({catalog, context, env}: {catalog: WorkshopCatalog; context: ConsumableContext; env: EquipmentCommandEnv}) {
    const state = context.document,
        key = context.selection.at(-1) ?? '',
        attachments = state.modelAttachments ?? [];
    const select = (id: string) => {
        context.select(id);
        context.showPage('appearance');
    };
    return (
        <PanelBody className="p-3 pb-6" data-side-panel="outline">
            <OutlineRoot
                name={state.name}
                thumbnail={catalog.itemThumbnails[state.item]}
                selected={!key}
                onSelect={() => {
                    context.select(null);
                    context.showPage('values');
                }}
            />
            <PanelSection
                title={equipmentText('itemParts')}
                count={attachments.length || undefined}
                help={equipmentText('itemPartsHelp')}
                {...editorField('modelAttachments')}
                actions={
                    <AddModelAttachment
                        disabled={false}
                        label={equipmentText('addPart')}
                        onChoose={source =>
                            void addEquipmentModel(context, env, source).then(id => {
                                if (id) {
                                    context.seal();
                                    select(id);
                                }
                            })
                        }
                    />
                }
            >
                {attachments.length ? (
                    <div role="list" aria-label={equipmentText('itemParts')} className="-mx-1.5 grid gap-0.5">
                        {attachments.map(attachment => (
                            <OutlineRow
                                key={attachment.id}
                                rowKey={attachment.id}
                                label={modelAttachmentKindLabel(attachment)}
                                part={undefined}
                                value={modelAttachmentSourceName(attachment.source)}
                                changed
                                active={key === attachment.id}
                                hovered={false}
                                disabled={false}
                                onSelect={select}
                                onHighlight={() => {}}
                            />
                        ))}
                    </div>
                ) : (
                    <Empty variant="inline" title={t('workshop.modelAttachment.weaponEmpty')} />
                )}
            </PanelSection>
        </PanelBody>
    );
}

/** 「整件」：底物品、终端短名、游戏内编号，下面是和原版比的改动。 */
function ItemWhole({catalog, context, env}: {catalog: WorkshopCatalog; context: ConsumableContext; env: EquipmentCommandEnv}) {
    const state = context.document,
        base = itemProjectBase(catalog, state.item),
        picture = catalog.itemThumbnails[state.item],
        hacking = state.equipmentType === 'tool';
    const shortNameField = weaponField('weapon.Item.terminalItemShortName'),
        shortNameLabel = weaponFieldText(shortNameField);
    const originalShortName = base?.row.terminalItemShortName;
    const resetShortName = () => {
        runEquipmentCommand(context, env, 'equipment.reset', {fields: ['terminalItemShortName']});
        context.seal();
    };
    const idBlocked = context.problems.some(problem => problem.field?.field === 'blockId' && problem.severity === 'blocker');
    const changes = consumableChanges(catalog, context.document);
    return (
        <PanelBody className="p-3 pb-6 [&_[data-located=true]]:rounded-control [&_[data-located=true]]:bg-accent-soft" data-side-panel="whole">
            <PanelSection data-consumable-base={state.item}>
                <PropertyRow
                    label={<span className="flex items-center gap-1">{equipmentText('base')}</span>}
                    help={hacking ? t('workshop.tool.hackingBaseHelp') : equipmentText('baseHelp')}
                >
                    <span className="flex min-w-0 items-center justify-end gap-2">
                        {picture && (
                            <img
                                src={'/' + picture}
                                alt=""
                                width={28}
                                height={28}
                                decoding="async"
                                className="size-7 shrink-0 rounded-key bg-raised object-contain"
                            />
                        )}
                        <span className="truncate text-ui text-fg-1">
                            {base?.name ?? t(hacking ? 'workshop.tool.hackingBaseMissing' : 'workshop.consumable.baseMissing')}
                        </span>
                    </span>
                </PropertyRow>
                {typeof originalShortName === 'string' && (
                    <PropertyRow
                        {...editorField('terminalItemShortName')}
                        label={shortNameLabel}
                        help={weaponFieldHelp(shortNameField)}
                        changed={state.terminalItemShortName !== undefined}
                        original={originalShortName}
                        restoreLabel={t('workshop.diff.resetField', {field: shortNameLabel})}
                        onRestore={resetShortName}
                    >
                        <CommitText
                            id="item-terminal-short-name"
                            aria-label={shortNameLabel}
                            value={state.terminalItemShortName ?? originalShortName}
                            onCommit={next => {
                                if (next === originalShortName) resetShortName();
                                else if (runEquipmentCommand(context, env, 'equipment.setText', {field: 'terminalItemShortName', text: next})) context.seal();
                            }}
                        />
                    </PropertyRow>
                )}
                <PropertyRow {...editorField('blockId')} data-consumable-block-id="" label={t('workshop.export.blockId')} help={t('workshop.export.idHelp')}>
                    <StatNumber
                        id="consumable-block-id"
                        value={Number.isFinite(state.blockId) ? state.blockId : null}
                        min={1}
                        step={1}
                        format={{useGrouping: false, maximumFractionDigits: 0}}
                        invalid={idBlocked}
                        onValueChange={next => {
                            runEquipmentCommand(context, env, 'equipment.setBlockId', next === null ? {} : {id: next}, {merge: 'blockId'});
                        }}
                        onBlur={context.seal}
                    />
                </PropertyRow>
            </PanelSection>
            <PanelSection title={t('workshop.diff.title')} count={changes.length || undefined} data-workshop-changes={changes.length}>
                {changes.length ? <ChangeSummary rows={changes} /> : <Empty variant="inline" title={t('common.changes.none')} />}
            </PanelSection>
        </PanelBody>
    );
}

/** 「触发」页顶上：原版用了之后发生什么（说明在 ⓘ 里）。 */
function OriginalEffect({catalog, state}: {catalog: WorkshopCatalog; state: ConsumableProject}) {
    const base = itemProjectBase(catalog, state.item);
    const effect = t('equipmentAuthoring.effect.' + state.item, {defaultValue: t('equipmentAuthoring.effectDefault', {name: base?.name ?? state.name})});
    return (
        <p className="m-0 flex min-w-0 items-center gap-1 text-ui-sm text-fg-2" data-consumable-effect="">
            <span className="min-w-0 truncate">{equipmentText('originalEffect')}</span>
            <FieldHelp
                label={equipmentText('originalEffect')}
                text={effect + ' ' + (base?.tool ? equipmentText('effectToolSupport') : equipmentText('effectParametersUnsupported'))}
            />
        </p>
    );
}

function ConsumableViewport({
    catalog,
    context,
    env,
    stageRef,
    tool,
    onTool
}: {
    catalog: WorkshopCatalog;
    context: ConsumableContext;
    env: EquipmentCommandEnv;
    stageRef: React.RefObject<StageHandle | null>;
    tool: StageTool;
    onTool: (tool: StageTool) => void;
}) {
    const canEdit = context.document.equipmentType === 'consumable';
    const [status, setStatus] = React.useState<StageStatus | null>(null);
    return (
        <section
            aria-label={t('workshop.preview.sectionAria')}
            className="workshop-stage @container relative size-full overflow-hidden bg-stage-3d"
            data-consumable-editor=""
        >
            <WorkshopStage
                ref={stageRef}
                className="absolute inset-0"
                catalog={catalog}
                state={context.document}
                wire={false}
                highlightedSlot={null}
                selectedSlot={canEdit ? itemAppearanceSlot : null}
                tool={tool}
                editable={canEdit}
                onTool={onTool}
                onSelectSlot={() => {}}
                onHoverSlot={() => {}}
                onPose={({pose}) => {
                    editEquipment(context, env, withGearPartTransform(context.latest(), itemAppearanceComponent, pose));
                    context.seal();
                }}
                onStatus={setStatus}
                onError={error => notify(errorMessage(error), {id: 'workshop-model-error'})}
            />
            <div className="absolute top-3 left-1/2 -translate-x-1/2">
                <Toolbar label={t('workshop.ui.controls')}>
                    <WorkshopViewControls stageRef={stageRef} />
                    {canEdit &&
                        (
                            [
                                ['select', MousePointer2],
                                ['translate', Move],
                                ['rotate', Rotate3D],
                                ['scale', Scaling]
                            ] as const
                        ).map(([mode, Icon]) => (
                            <IconButton
                                key={mode}
                                size="icon-sm"
                                icon={<Icon />}
                                label={t('workshop.consumable.tool.' + mode)}
                                disabled={!status?.ready}
                                aria-pressed={tool === mode}
                                onClick={() => onTool(mode)}
                            />
                        ))}
                </Toolbar>
            </div>
        </section>
    );
}

/** 「外观」：整个物品的位置、朝向与等比例大小。属性栏里直接改，画布上的物品实时跟着动；改过的行悬停可恢复。 */
function ItemAppearancePage({context, env}: {context: ConsumableContext; env: EquipmentCommandEnv}) {
    const pose = gearPartTransformFor(context.document, itemAppearanceComponent) ?? {};
    const edit = (key: keyof GearPartTransformRead, value: GearPartTransformRead[typeof key]) => {
        const current = context.latest();
        editEquipment(
            context,
            env,
            withGearPartTransform(current, itemAppearanceComponent, {...gearPartTransformFor(current, itemAppearanceComponent), [key]: value}),
            {merge: 'item-pose:' + key}
        );
    };
    const restore = (key: keyof GearPartTransformRead, value: GearPartTransformRead[typeof key]) => {
        edit(key, value);
        context.seal();
    };
    const scale = pose.localScale?.[0] ?? 1,
        scaleLabel = t('workshop.consumable.uniformScale');
    return (
        <PanelBody data-item-appearance="">
            <PanelSection title={t('workshop.consumable.body')} help={t('workshop.consumable.appearanceHelp')}>
                {(['localPosition', 'localEulerAngles'] as const).map(key => {
                    const label = t(key === 'localPosition' ? 'workshop.transform.position' : 'workshop.transform.rotation');
                    const value = pose[key] ?? [0, 0, 0];
                    return (
                        <PoseRow
                            key={key}
                            id={'item-' + key}
                            label={label}
                            value={value}
                            step={key === 'localPosition' ? 0.01 : 1}
                            degrees={key === 'localEulerAngles'}
                            changed={value.some(axis => axis !== 0)}
                            original="0 / 0 / 0"
                            restoreLabel={t('workshop.transform.resetField', {field: label})}
                            disabled={false}
                            onChange={next => edit(key, next)}
                            onRestore={() => restore(key, [0, 0, 0])}
                        />
                    );
                })}
                <PropertyRow
                    data-pose="item-localScale"
                    label={scaleLabel}
                    changed={scale !== 1}
                    original="1"
                    restoreLabel={t('workshop.transform.resetField', {field: scaleLabel})}
                    onRestore={() => restore('localScale', [1, 1, 1])}
                >
                    <StatNumber
                        id="item-appearance-scale"
                        aria-label={scaleLabel}
                        value={scale}
                        min={-gearPartMaximumMagnitude}
                        max={gearPartMaximumMagnitude}
                        step={0.05}
                        format={POSE_FORMAT}
                        onValueChange={next => {
                            if (next !== null) edit('localScale', [next, next, next]);
                        }}
                        onBlur={context.seal}
                    />
                </PropertyRow>
            </PanelSection>
        </PanelBody>
    );
}
/** 选中一件物品部件时的「外观」：部件里的子路径与位置旋转缩放（移除在抬头 ⋯ 里）。 */
function ItemAttachmentPage({catalog, context, env}: {catalog: WorkshopCatalog; context: ConsumableContext; env: EquipmentCommandEnv}) {
    const attachment = context.document.modelAttachments?.find(entry => entry.id === context.selection.at(-1));
    return attachment ? (
        <PanelBody>
            <ModelAttachmentFields
                catalog={catalog}
                state={context.document}
                slots={[]}
                attachment={attachment}
                disabled={false}
                onChange={next => editEquipment(context, env, next)}
            />
        </PanelBody>
    ) : null;
}

/** 「数值」：拾取数量与工具数值（名字在抬头里改，底物品、终端短名与编号在左栏「整件」）。 */
function ValuesPage({catalog, context, env}: {catalog: WorkshopCatalog; context: ConsumableContext; env: EquipmentCommandEnv}) {
    const [amountProblems, setAmountProblems] = React.useState<Partial<Record<'min' | 'max', string>>>({}),
        problemId = React.useId();
    const [amountReset, setAmountReset] = React.useState(0);
    const report = React.useCallback(
        (field: 'min' | 'max', problem: string | undefined) =>
            setAmountProblems(current => (current[field] === problem ? current : {...current, [field]: problem})),
        []
    );
    const state = context.document,
        base = itemProjectBase(catalog, state.item);
    const amount = base ? consumableAmount(base, state) : state.amount;
    const amountChanged = !!base && !!state.amount && (state.amount.min !== base.amount.min || state.amount.max !== base.amount.max);
    const setAmount = (field: 'min' | 'max', value: number) => {
        if (base) {
            const current = context.latest();
            editEquipment(context, env, {...current, amount: {...consumableAmount(base, current), [field]: value}}, {merge: 'amount:' + field});
        }
    };
    const hacking = state.equipmentType === 'tool';
    const consumable = state.equipmentType === 'consumable';
    if (!consumable && !base?.tool) return <Empty variant="inline" title={t('workshop.values.none')} />;
    return (
        <PanelBody>
            {consumable && (
                <PanelSection>
                    <PropertyRow
                        {...editorField('amount')}
                        data-consumable-amount=""
                        label={equipmentText('amount')}
                        help={equipmentText('amountHelp')}
                        changed={amountChanged}
                        original={base ? `${base.amount.min}–${base.amount.max}` : undefined}
                        restoreLabel={equipmentText('amountReset')}
                        onRestore={() => {
                            runEquipmentCommand(context, env, 'equipment.reset', {fields: ['amount:min', 'amount:max']});
                            context.seal();
                            setAmountReset(current => current + 1);
                        }}
                    >
                        <PairCells labels={[equipmentText('amountMin'), equipmentText('amountMax')]}>
                            {
                                (['min', 'max'] as const).map(field => (
                                    <AmountCell
                                        key={field + ':' + amountReset}
                                        field={field}
                                        amount={amount}
                                        original={base?.amount}
                                        disabled={!base}
                                        onCommit={next => {
                                            setAmount(field, next);
                                            context.seal();
                                        }}
                                        onProblem={report}
                                        problemId={problemId}
                                    />
                                )) as [React.ReactNode, React.ReactNode]
                            }
                        </PairCells>
                    </PropertyRow>
                    <div id={problemId} className="grid gap-1">
                        {[...new Set(Object.values(amountProblems).filter((problem): problem is string => !!problem))].map(problem => (
                            <PanelWarning key={problem} tone="danger">
                                {problem}
                            </PanelWarning>
                        ))}
                        {state.amount &&
                            !Object.values(amountProblems).some(Boolean) &&
                            consumableAmountHints(state.amount).map(hint => (
                                <PanelWarning key={hint} tone="info" data-amount-hint="">
                                    {hint}
                                </PanelWarning>
                            ))}
                    </div>
                </PanelSection>
            )}
            {base?.tool && (
                <div className="contents" data-hacking-settings={hacking ? true : undefined}>
                    <ToolFields
                        tool={base.tool}
                        itemId={state.item}
                        values={state.toolFields}
                        disabled={false}
                        onChange={toolFields => {
                            const {toolFields: _old, ...rest} = context.latest();
                            editEquipment(context, env, toolFields ? {...rest, toolFields} : rest);
                            context.seal();
                        }}
                    />
                </div>
            )}
        </PanelBody>
    );
}

function AmountCell({
    field,
    amount,
    original,
    disabled,
    onCommit,
    onProblem,
    problemId
}: {
    field: 'min' | 'max';
    amount: {min: number; max: number} | undefined;
    original: {min: number; max: number} | undefined;
    disabled: boolean;
    onCommit: (value: number) => void;
    onProblem: (field: 'min' | 'max', problem: string | undefined) => void;
    problemId: string;
}) {
    // 只拒绝 Int32 存不下的数；下限大于上限照样写入（原生按随机区间取数），提示写在这一行下。
    const input = useCommitNumber(
        amount?.[field],
        next => onCommit(next ?? original![field]),
        next => nativeNumberProblem(equipmentText('amount'), 'integer', next ?? original?.[field])
    );
    React.useEffect(() => onProblem(field, input.problem), [field, input.problem, onProblem]);
    return (
        <span className="grid min-w-0 gap-1">
            <StatNumber
                id={'consumable-amount-' + field}
                aria-describedby={input.problem ? problemId : undefined}
                value={input.value}
                onValueChange={input.onValueChange}
                onValueCommitted={input.onValueCommitted}
                pending={input.pending}
                refused={input.refused}
                {...nativeNumberLimits('integer')}
                step={1}
                disabled={disabled}
                invalid={!!input.problem}
                format={{useGrouping: false, maximumFractionDigits: 0}}
            />
        </span>
    );
}
