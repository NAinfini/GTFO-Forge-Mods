import {useEffect, useState} from 'react';
import {ChevronRight, Plus} from 'lucide-react';
import {ToggleGroup, ToggleGroupItem} from '../../shared/ui/toggle-group.tsx';
import {behaviorInputTargetValue, readGraphDocument, writeBehaviorInputValue, type GraphDocument} from '../../forge/graph-document.ts';
import {forgeTemplatesByGroup, instantiateForgeTemplate, templateCopy, type ForgeTemplate} from '../../forge/template-library.ts';
import type {MapProject} from '../../forge/map/map-types.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {Button} from '../../shared/ui/button.tsx';
import {SearchInput} from '../../shared/ui/search-input.tsx';
import {DialogShellBody, openDialogShell, useDialogNav, useDialogPrimary} from '../../shared/editor/dialog-shell.tsx';
import {DialogNavOutlet} from '../../shared/editor/dialog-layouts.tsx';
import {PanelSection, PanelWarning} from '../../shared/ui/panel-section.tsx';
import {behaviorTargetProblem, templateChoice, type BehaviorTarget, type TemplateChoice} from './behavior-fit.ts';
import {HostLevelContext} from './logic-address-field.tsx';
import {BehaviorInputField} from './logic-inspector.tsx';
import {forgeTemplates, pickableTemplates} from './template-catalog.ts';
import {withArrangedCards} from './logic-arrange.ts';
import {cn} from '../../shared/lib/utils.ts';
import {toneInk} from '../../shared/visual/tone.ts';
import {templateGroupLook} from './template-group-look.ts';
import {errorMessage} from '../../forge/json.ts';

interface TemplatePickerOptions {
    signal: AbortSignal;
    target?: BehaviorTarget;
    project?: MapProject;
    initialTemplateId?: string;
}

function choiceFor(template: ForgeTemplate, target?: BehaviorTarget): TemplateChoice {
    if (!target)
        return {
            template,
            name: templateCopy(template.label),
            description: templateCopy(template.description),
            document: instantiateForgeTemplate(template, crypto.randomUUID()),
            problem: null,
            short: null
        };
    return templateChoice(template, target);
}
/** 首页和对象共用：返回按作者填写的参数生成的新行为；调用方负责保存或挂载。 */
export function showTemplatePicker(options: TemplatePickerOptions): Promise<GraphDocument | null> {
    // 高度固定：展开一行说明或「不能用」那一组时，弹窗不跟着长高、跳位置，只有正文滚动。
    return openDialogShell<GraphDocument>(options.signal, finish => <TemplatePicker {...options} finish={finish} />, {
        size: 'lg',
        className: 'sm:h-[min(760px,80dvh)]'
    });
}
/** A tutorial uses the same value form and confirmation as an official template. */
export function chooseForgeTemplate(template: ForgeTemplate, options: TemplatePickerOptions): Promise<GraphDocument | null> {
    const choice = choiceFor(template, options.target);
    if (choice.document && !forgeTemplates().some(row => row.id === template.id)) {
        // A tutorial-only example has no official default-name entry. Its normal editable name
        // keeps the selected language without adding a tutorial field to the behavior document.
        choice.document.name = choice.name;
        delete choice.document.nameSource;
        // Its inputs cannot name the template either (no catalog entry to read their labels from), so each keeps its label as written.
        for (const input of choice.document.inputs ?? []) {
            input.label = templateCopy(template.parameters.find(row => row.id === input.id)!.label);
            delete input.template;
        }
    }
    return openDialogShell<GraphDocument>(
        options.signal,
        finish => (
            <DialogShellBody title={choice.name} description={choice.description} footer>
                {choice.problem ? (
                    <PanelWarning role="alert">{choice.problem}</PanelWarning>
                ) : (
                    <TemplateValues choice={choice} target={options.target} project={options.project} finish={finish} described />
                )}
            </DialogShellBody>
        ),
        {size: 'lg', className: 'sm:h-[min(760px,80dvh)]'}
    );
}
function TemplatePicker(props: TemplatePickerOptions & {finish: (value: GraphDocument | null) => void}) {
    const [fitting] = useState(() => (props.target ? pickableTemplates().filter(template => !templateChoice(template, props.target!).problem).length : 0));
    const title = props.target ? t('glance.behavior.templateTitle', {name: props.target.name}) : t('logic.templatePickerTitle');
    const description = props.target ? t('glance.behavior.templateHelp', {name: props.target.name, count: fitting}) : t('logic.templatePickerHelp');
    return (
        <DialogShellBody title={title} description={description} footer flush>
            <TemplateBrowser {...props} />
        </DialogShellBody>
    );
}

/** 选模板（一行一份）与填写那一份的值（同一个弹窗里进入的一层，底栏「用这份」）。 */
function TemplateBrowser({target, project, initialTemplateId, finish}: TemplatePickerOptions & {finish: (value: GraphDocument | null) => void}) {
    const nav = useDialogNav();
    const [groups] = useState(() =>
        forgeTemplatesByGroup(pickableTemplates()).map(group => ({group: group.group, rows: group.templates.map(template => choiceFor(template, target))}))
    );
    const [selected, setSelected] = useState<TemplateChoice | null>(null);
    const [search, setSearch] = useState(''),
        [category, setCategory] = useState('all');
    const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
    const choose = (row: TemplateChoice) => {
        if (row.document) {
            setSelected(row);
            nav.push({id: 'template:' + row.template.id, title: row.name});
        }
    };
    useEffect(() => {
        const initial = groups.flatMap(group => group.rows).find(row => row.template.id === initialTemplateId && !row.problem);
        if (initial) choose(initial);
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    const query = search.trim().normalize('NFKC').toLocaleLowerCase();
    const matches = (row: TemplateChoice) =>
        !query ||
        [...Object.values(row.template.label), ...Object.values(row.template.description)].some(value =>
            value.normalize('NFKC').toLocaleLowerCase().includes(query)
        );
    // 能用的按分类排在前面；用不了的收进最后一个默认折起的组，只写几个字的原因，没有「用这份」。
    const shown = groups.filter(row => category === 'all' || row.group === category).map(row => ({group: row.group, rows: row.rows.filter(matches)}));
    const usable = shown.map(row => ({group: row.group, rows: row.rows.filter(choice => !choice.problem)})).filter(row => row.rows.length);
    const blocked = shown.flatMap(row => row.rows.filter(choice => choice.problem));
    const toggle = (id: string) =>
        setExpanded(current => {
            const next = new Set(current);
            if (!next.delete(id)) next.add(id);
            return next;
        });
    const chips = [
        {
            value: 'all',
            label: t('glance.behavior.templateAllGroups'),
            count: groups.reduce((sum, row) => sum + row.rows.filter(choice => !choice.problem).length, 0)
        },
        ...groups.map(row => ({value: row.group, label: t('logic.templateGroup.' + row.group), count: row.rows.filter(choice => !choice.problem).length}))
    ];
    return (
        <DialogNavOutlet
            subview={id =>
                selected && id === 'template:' + selected.template.id ? (
                    <TemplateValues key={id} choice={selected} target={target} project={project} finish={finish} />
                ) : undefined
            }
        >
            <div className="grid min-h-0 flex-1 content-start gap-3 overflow-y-auto overscroll-contain px-5 py-4" data-template-picker="">
                <div className="grid gap-2">
                    <SearchInput
                        value={search}
                        onValueChange={setSearch}
                        label={t('logic.templateSearch')}
                        clearLabel={t('logicShell.clearSearch')}
                        placeholder={t('logic.templateSearch')}
                        data-template-search=""
                    />
                    <ToggleGroup
                        size="sm"
                        value={[category]}
                        onValueChange={next => setCategory(next[0] ?? 'all')}
                        aria-label={t('glance.behavior.templateGroupFilter')}
                        className="flex-wrap"
                    >
                        {chips.map(chip => (
                            <ToggleGroupItem key={chip.value} value={chip.value} data-template-group={chip.value}>
                                {chip.value !== 'all' &&
                                    (() => {
                                        const {icon: Icon, tone} = templateGroupLook(chip.value);
                                        return <Icon aria-hidden="true" className={toneInk[tone]} />;
                                    })()}
                                {chip.label}
                                <span className="font-mono text-[11px] tabular-nums text-fg-3">{chip.count}</span>
                            </ToggleGroupItem>
                        ))}
                    </ToggleGroup>
                </div>
                {usable.map(row => (
                    <section key={row.group} className="grid gap-1">
                        <h3 className={cn('m-0 flex min-h-6 items-center gap-1.5 text-label font-semibold', toneInk[templateGroupLook(row.group).tone])}>
                            {(() => {
                                const Icon = templateGroupLook(row.group).icon;
                                return <Icon aria-hidden="true" className="size-3.5 shrink-0" />;
                            })()}
                            {t('logic.templateGroup.' + row.group)}
                        </h3>
                        <ul className="-mx-2 m-0 grid list-none gap-0.5 p-0">
                            {row.rows.map(choice => (
                                <TemplateRow
                                    key={choice.template.id}
                                    choice={choice}
                                    open={expanded.has(choice.template.id)}
                                    onToggle={() => toggle(choice.template.id)}
                                    onUse={() => choose(choice)}
                                />
                            ))}
                        </ul>
                    </section>
                ))}
                {!usable.length && !query && target && (
                    <p role="status" className="m-0 text-ui-sm text-fg-2">
                        {t('glance.behavior.templateNoneFit', {name: target.name})}
                    </p>
                )}
                {query && !usable.length && !blocked.length && (
                    <p role="status" className="m-0 text-ui-sm text-fg-2">
                        {t('logic.templateNoResults')}
                    </p>
                )}
                {target && blocked.length > 0 && (
                    <PanelSection title={t('glance.behavior.templateBlocked', {name: target.name, count: blocked.length})} collapsible data-template-blocked="">
                        <ul className="-mx-2 m-0 grid list-none gap-0.5 p-0">
                            {blocked.map(choice => (
                                <TemplateRow
                                    key={choice.template.id}
                                    choice={choice}
                                    open={expanded.has(choice.template.id)}
                                    onToggle={() => toggle(choice.template.id)}
                                />
                            ))}
                        </ul>
                    </PanelSection>
                )}
            </div>
        </DialogNavOutlet>
    );
}

/** 填写一份模板的值：每个要填的空一行，底栏「用这份」；填错或用不了时在最上面一行警告。 */
/** described：外壳标题栏已经写了这份模板的说明，正文不再重复。 */
function TemplateValues({
    choice,
    target,
    project,
    finish,
    described = false
}: {
    choice: TemplateChoice;
    target?: BehaviorTarget;
    project?: MapProject;
    finish: (value: GraphDocument | null) => void;
    described?: boolean;
}) {
    const [draft, setDraft] = useState<GraphDocument>(() => structuredClone(choice.document!));
    const [error, setError] = useState('');
    const change = (inputId: string, value: Parameters<typeof writeBehaviorInputValue>[2]) => {
        const next = structuredClone(draft),
            input = next.inputs?.find(row => row.id === inputId);
        if (!input) return;
        for (const item of input.targets) writeBehaviorInputValue(next, item, value);
        setDraft(next);
        setError('');
    };
    const create = async () => {
        try {
            const document = await withArrangedCards(readGraphDocument(draft)),
                problem = target ? behaviorTargetProblem(document, target) : null;
            if (problem) {
                setError(problem);
                return;
            }
            finish(document);
        } catch (caught) {
            setError(errorMessage(caught));
        }
    };
    const missing = choice.template.parameters.some(
        parameter => parameter.value === undefined && behaviorInputTargetValue(draft, parameter.targets[0]) === undefined
    );
    useDialogPrimary({label: t('logic.useTemplate'), onClick: create, disabled: missing, data: {'data-template-confirm': ''}});
    return (
        <HostLevelContext.Provider value={project ?? null}>
            <div className="grid gap-3" data-template-parameters={choice.template.id}>
                {!described && <p className="m-0 text-ui-sm leading-relaxed text-fg-2">{choice.description}</p>}
                {error && <PanelWarning role="alert">{error}</PanelWarning>}
                {draft.inputs?.length ? (
                    <div className="grid gap-2">
                        {draft.inputs.map(input => (
                            <div key={input.id} data-template-parameter={input.id}>
                                <BehaviorInputField
                                    document={draft}
                                    input={input}
                                    value={behaviorInputTargetValue(draft, input.targets[0])}
                                    disabled={false}
                                    onChange={value => change(input.id, value)}
                                    onError={caught => setError(errorMessage(caught))}
                                />
                            </div>
                        ))}
                    </div>
                ) : (
                    <p className="m-0 text-ui-sm text-fg-3">{t('logic.templateNoParameters')}</p>
                )}
            </div>
        </HostLevelContext.Provider>
    );
}

/** 一行模板：名字、一行概要（点开看全文、卡数与要填的值）；能用的右边是「用这份」，用不了的只写几个字的原因。 */
function TemplateRow({choice, open, onToggle, onUse}: {choice: TemplateChoice; open: boolean; onToggle: () => void; onUse?: () => void}) {
    const detail = 'template-detail-' + choice.template.id;
    return (
        <li
            data-template-choice={choice.template.id}
            data-fits={choice.problem ? undefined : ''}
            className="grid gap-1 rounded-control px-2 py-1.5 hover:bg-hover"
        >
            <div className="flex items-start gap-2">
                <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={detail}
                    onClick={onToggle}
                    className="grid min-w-0 flex-1 cursor-pointer gap-0.5 rounded-key border-0 bg-transparent p-0 text-left text-inherit outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                    <span className="flex min-w-0 items-center gap-1.5">
                        <ChevronRight
                            aria-hidden="true"
                            className={'size-3.5 shrink-0 text-fg-3 transition-transform duration-(--ui-dur-fast) ' + (open ? 'rotate-90' : '')}
                        />
                        <strong className={'min-w-0 text-ui [overflow-wrap:anywhere] ' + (choice.problem ? 'font-medium text-fg-2' : 'text-fg-1')}>
                            {choice.name}
                        </strong>
                        {choice.short && (
                            <span className="shrink-0 text-ui-sm text-fg-3" data-template-misfit="">
                                · {choice.short}
                            </span>
                        )}
                    </span>
                    {!open && <span className="line-clamp-1 pl-5 text-ui-sm text-fg-3">{choice.description}</span>}
                </button>
                {onUse && (
                    <Button
                        size="xs"
                        variant="outline"
                        className="shrink-0"
                        aria-label={t('glance.behavior.templateUse') + ' · ' + choice.name}
                        onClick={onUse}
                    >
                        <Plus />
                        {t('glance.behavior.templateUse')}
                    </Button>
                )}
            </div>
            {open && (
                <div id={detail} className="grid gap-1.5 pl-5">
                    <p className="m-0 text-ui-sm leading-relaxed text-fg-2">{choice.description}</p>
                    {choice.problem && <p className="m-0 text-ui-sm leading-relaxed text-fg-3">{choice.problem}</p>}
                    <p className="m-0 font-mono text-[11px] tabular-nums text-fg-3">
                        {t('glance.behavior.templateDetail', {cards: choice.template.document.graph.nodes.length, values: choice.template.parameters.length})}
                    </p>
                </div>
            )}
        </li>
    );
}
