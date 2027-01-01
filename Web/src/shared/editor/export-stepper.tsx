import * as React from 'react';
import {Check, X} from 'lucide-react';
import {t} from '../i18n/i18n.ts';
import {cn} from '../lib/utils.ts';
import {InlineNotice} from '../ui/inline-notice.tsx';
import {Button} from '../ui/button.tsx';
import {LoadingCard} from '../ui/loading-state.tsx';
import {Tooltip, TooltipTrigger, TooltipContent} from '../ui/tooltip.tsx';
import {RadioGroup, RadioGroupItem} from '../ui/radio-group.tsx';
import {DialogShell} from './dialog-shell.tsx';
import {ProblemList, hasBlocker, type EditorProblem} from './problems.tsx';
import {forgeReleasePackage} from '../../forge/forge-release.ts';
import {dependencyNamePattern} from '../../forge/content-identity.ts';
import type {ExportReceipt} from './export-receipt.ts';
import {defaultExportProblems, runExport} from './export-run.ts';
import {removedResourceLine} from '../ui/removed-resources.tsx';
import {ExportReload, reloadProblems, type ReloadRejectionLocator} from './export-reload.tsx';
import {errorMessage} from '../../forge/json.ts';
import {workshopOmits} from '../desktop-host.ts';
import type {WorkKind} from './definition.ts';
import type {WorkContentIds} from '../../forge/content-ids.ts';
import type {ContentPackDomain} from '../../forge/content-identity.ts';
import type {PackDraft} from './content-pack-draft.ts';

// 全站唯一的导出向导（FORGE-FRAMEWORK §3.6、§4.5 W1）：导出与发布走同一个确认，只有两步「检查 → 确认」，之后是完成页。
// 「检查」一页从上往下：问题、可选范围（地图：这一关 / 整个 Rundown）、编辑器给的复核汇总（武器：外观、数值；Rundown：
// 关卡总览、逐关平衡、装备与玩家数值）。还有必须修改的问题时，这一步的标记是红的。「确认」选去处，主按钮就是那个去处本身。
// 「必须修改」阻止游戏包、内容包与社区发布：被挡的去处写「先改 N 个问题」并列出这几条，点一条去改。
// 备份是独立的一项（顶栏导出菜单里也有），不当作被挡时的出路；备份保留缺失引用，不能据此宣称可在游戏中使用或发布。
// 默认选第一个没被挡的导出去处（备份不算）；都被挡时不预选。
// 完成页按真实回执列出下载的文件与依赖，并写明发布了没有；安装步骤只在包内 README.md 里。

// 「装进游戏」（reload）只在本地地图工坊里有：装进游戏档案，开着的游戏马上换上。平时用顶栏那颗按钮一键装；在这里选它是为了换一个
// 档案，所以点名打开时直接停在「确认」。
export type ExportDestinationId = 'reload' | 'mod' | 'pack' | 'backup' | 'community';
const privateDestination = (id: ExportDestinationId) => id === 'backup';
const DESTINATIONS: readonly ExportDestinationId[] = ['mod', 'pack', 'reload', 'backup', 'community'];
/** 顶栏导出下拉的顺序：装进游戏的在前，然后发布，备份最后。 */
export const exportMenuDestinations: readonly ExportDestinationId[] = ['reload', 'mod', 'pack', 'community', 'backup'];

export interface ExportStep {
    id: string;
    /** 步骤名，读者的话，例如「外观」「数值」。 */
    title: string;
    /** 这一步的汇总：导出前让读者再看一眼的东西。 */
    render: () => React.ReactNode;
    /** Required choices must be resolved before continuing. */
    incomplete?: string;
    requiredFor?: readonly ExportDestinationId[];
}

export interface ExportProgress {
    steps: readonly string[];
    step: number;
}
export interface ExportDestination<D> {
    run: (document: D, scope: string | null, onProgress?: (progress: ExportProgress) => void) => Promise<void>;
    /** Complete check for this destination only. Pending, failed and stale checks cannot export.
     * Other destinations keep the definition's synchronous check; private backups stay available. */
    check?: (document: Readonly<D>, scope: string | null, signal: AbortSignal) => readonly EditorProblem[] | Promise<readonly EditorProblem[]>;
    /** 这个去处的检查所需的内容还在读取：给了就不跑检查，选项和主按钮写这句话；去掉后检查只跑一次。 */
    loading?: string;
    /** 顶栏「装进游戏」一键用：装进去会动到游戏的哪里（替换哪个原版 Rundown），写在按钮提示和进行中的通知里。 */
    effect?: (document: D) => string | undefined;
    /** 顶栏「装进游戏」一键用：把上次的选择（游戏档案）备好；还没选过时返回 false，改为打开导出窗口让作者选。 */
    ready?: () => Promise<boolean>;
    /** 现在不能用的原因；给了就在选项上写出来并禁用。 */
    unavailable?: string;
    /** 仍可导出，但需明确说明当前用途或游戏读取边界。 */
    description?: string;
    /** 选中这个去处时，在它那一行下面要填的东西（内容包的身份、发布的标题与说明）；不叠第二层弹窗。
     *  填的值由编辑器自己记着，`run` 时读；填得不对就让 `run` 抛出，原因写在这一步里。 */
    details?: (document: D, scope: string | null) => React.ReactNode;
    /** The content pack identity this destination builds its pack from (the editor's own draft, the one its `details` fields edit): a page command
     *  fills the same fields before running it. */
    identity?: (document: D) => {draft: PackDraft; itemName: string; domain: ContentPackDomain};
}

export interface ExportScope {
    id: string;
    label: string;
    description?: string;
    destinations?: readonly ExportDestinationId[];
}

export interface ExportDefinition<D> {
    /** 可选范围；只有一种范围的编辑器不给。 */
    scopes?: readonly ExportScope[];
    /** 「检查」之前的步骤，随范围变化。 */
    steps: (document: D, scope: string | null) => readonly ExportStep[];
    /** 按范围检查；不给就用编辑器定义的 check。 */
    check?: (document: D, scope: string | null) => readonly EditorProblem[];
    /** Opt in only with a revision that changes for every external read used by check.
     * Without it, a new definition still invalidates the check as before. */
    checkRevision?: object;
    /** 这件作品能去的地方；没列出的不显示。 */
    destinations: Partial<Record<ExportDestinationId, ExportDestination<D>>>;
    /** An explicit top-bar export purpose selects the same shared confirmation. */
    initialDestination?: ExportDestinationId;
    /** 作品页常驻的「导入测试结果」入口。 */
    packTest?: boolean;
    /** 本地地图工坊里游戏读包时拒收的行指到这件作品的哪个对象（I-RELOAD 交接）；不给时这些行只列出、不能定位。 */
    reloadLocator?: (document: D) => ReloadRejectionLocator;
    /** 单件作品把这次内容包用到的号写回自己（I-PACK 作品号表）；号没变时返回同一个对象。 */
    keepContentIds?: (document: D, ids: Readonly<WorkContentIds>) => D;
}

export interface ExportStepperProps<D> {
    workKind?: WorkKind;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    definition: ExportDefinition<D>;
    document: D;
    /** 编辑器定义的检查，范围不影响检查的编辑器用它。 */
    check: (document: D) => readonly EditorProblem[];
    /** 点「检查」步里的一条问题：关掉导出，回到编辑器里那个字段。 */
    onLocate: (problem: EditorProblem) => void;
    /** 改当前作品（编辑器外壳的 edit）；写回号表用。 */
    onEdit?: (change: (document: D) => D) => void;
    /** Start on this destination (a page command opened the dialog for it); the author still confirms on it. */
    first?: ExportDestinationId;
}

interface DestinationCheck<D> {
    document: D;
    scope: string | null;
    destination: ExportDestinationId;
    checker: NonNullable<ExportDestination<D>['check']>;
    revision: number;
    problems: readonly EditorProblem[];
    failure?: string;
}

const ExportCloseContext = React.createContext<(() => void) | null>(null);
const fixCount = (count: number) => t('editorShell.exportFixCount', {count});
const exportInitialScope = <D,>(definition: ExportDefinition<D>) => definition.scopes?.[0]?.id ?? null;
function exportAvailableDestinations<D>(definition: ExportDefinition<D>, scope: string | null): ExportDestinationId[] {
    const destinations = definition.scopes?.find(entry => entry.id === scope)?.destinations;
    return DESTINATIONS.filter(id => definition.destinations[id] && (!destinations || destinations.includes(id)));
}
const exportStepIncomplete = (step: ExportStep, choice: ExportDestinationId | null) =>
    !!step.incomplete && (!step.requiredFor || (choice !== null && step.requiredFor.includes(choice)));

/** Child review steps use the same cancellation/close path before locating a field. The same problem row may also show in
 *  the editor's own problem list, outside the dialog: there is nothing to close there. */
const keepOpen = () => {};
export function useExportClose(): () => void {
    return React.useContext(ExportCloseContext) ?? keepOpen;
}

export function ExportStepper<D>(props: ExportStepperProps<D>) {
    return props.open ? <ExportFlow {...props} /> : null;
}

function ExportFlow<D>({open, onOpenChange, definition, document, check, onLocate, onEdit, workKind, first}: ExportStepperProps<D>) {
    const scopes = definition.scopes ?? [];
    // 每次打开都从头走（关着时整个流程不在树上）：上一次停在哪一步不留到下一次。
    const [scope, setScope] = React.useState<string | null>(() => exportInitialScope(definition));
    const available = exportAvailableDestinations(definition, scope);
    // 打开时点名的去处（顶栏导出菜单、页面命令）照选；没点名时由下面的 `selected` 取第一个没被挡的。
    const [destination, setDestination] = React.useState<ExportDestinationId | null>(() => {
        const preferred = first ?? definition.initialDestination;
        return preferred && available.includes(preferred) ? preferred : null;
    });
    const [running, setRunning] = React.useState(false);
    const [progress, setProgress] = React.useState<ExportProgress | null>(null);
    const customRun = React.useRef(false);
    const [failure, setFailure] = React.useState<string | null>(null);
    // 建议不挡导出；导出时还没处理的建议跟着结果一起记下，完成页照实列出，不让一次成功的下载读成「已经完整可玩」。
    const [done, setDone] = React.useState<{destination: ExportDestinationId; receipt: ExportReceipt; open: readonly EditorProblem[]} | null>(null);

    // 故意的缓存键：定义带 checkRevision 时按这个版本号重算，定义对象每次渲染换新不算变化；没有版本号时按定义对象本身。
    // 真正用到的那个检查函数换了总要重算。
    const checkKey = definition.checkRevision ?? definition,
        checkWith = definition.check ?? check,
        checkWithoutRevision = definition.checkRevision ? undefined : check;
    const defaultProblems = React.useMemo(
        () => defaultExportProblems(definition, document, scope, check),
        [checkKey, checkWith, document, scope, checkWithoutRevision]
    );
    const defaultBlocked = hasBlocker(defaultProblems);
    // A destination-specific refusal must not silently select a backup and hide the reason.
    const selectable = (id: ExportDestinationId) =>
        available.includes(id) &&
        definition.destinations[id]?.unavailable == null &&
        (!defaultBlocked || privateDestination(id) || definition.destinations[id]?.check != null);
    const unblocked = (id: ExportDestinationId) => selectable(id) && !privateDestination(id) && !defaultBlocked;
    const selected = destination && selectable(destination) ? destination : (available.find(unblocked) ?? null);
    const target = selected ? definition.destinations[selected] : undefined,
        checker = selected && privateDestination(selected) ? undefined : target?.check;
    const [revision, retry] = React.useReducer((value: number) => value + 1, 0);
    const [outcome, setOutcome] = React.useState<DestinationCheck<D> | null>(null);
    const checkController = React.useRef<AbortController | null>(null);
    // Checks share the immutable editor document. Identity matching during render closes
    // the old-ready/new-document gap before effects clean up the previous request.
    const currentOutcome =
        outcome !== null &&
        outcome.document === document &&
        outcome.scope === scope &&
        outcome.destination === selected &&
        outcome.checker === checker &&
        outcome.revision === revision
            ? outcome
            : null;
    const loading = checker ? target?.loading : undefined;
    const pending = !!checker && (loading !== undefined || !currentOutcome);
    const checkingText = loading ?? t('editorShell.exportChecking');
    React.useEffect(() => {
        if (!checker || !selected || loading !== undefined) return;
        const controller = new AbortController();
        checkController.current = controller;
        void (async () => {
            try {
                const problems = await checker(document, scope, controller.signal);
                if (!controller.signal.aborted) setOutcome({document, scope, destination: selected, checker, revision, problems});
            } catch (error) {
                if (!controller.signal.aborted)
                    setOutcome({
                        document,
                        scope,
                        destination: selected,
                        checker,
                        revision,
                        problems: [],
                        failure: errorMessage(error)
                    });
            }
        })();
        return () => controller.abort();
    }, [document, scope, selected, checker, revision, loading !== undefined]);
    const problems = checker ? (currentOutcome?.problems ?? []) : defaultProblems;
    const checkFailed = currentOutcome?.failure !== undefined;
    const blocked = pending || checkFailed || hasBlocker(problems);
    const backupAvailable = available.some(id => privateDestination(id) && definition.destinations[id]?.unavailable == null);
    const blockedAtCheck = blocked && !backupAvailable && !available.some(id => definition.destinations[id]?.check && selectable(id));
    const allowed = (id: ExportDestinationId) => selectable(id) && (privateDestination(id) || (id === selected ? !blocked : !defaultBlocked));
    const blockedMessage = t('editorShell.exportBlocked');
    const blockers = (rows: readonly EditorProblem[]) => rows.filter(problem => problem.severity === 'blocker');
    const locate = (problem: EditorProblem) => {
        checkController.current?.abort();
        onOpenChange(false);
        onLocate(problem);
    };
    const checkDetails = () => (
        <div className="grid gap-3" data-export-destination-check={selected ?? undefined} aria-busy={pending}>
            {pending ? (
                <InlineNotice tone="info" title={checkingText} />
            ) : (
                <>
                    {blocked && !checkFailed && <InlineNotice tone="danger" title={blockedMessage} />}
                    {checkFailed ? (
                        <>
                            <InlineNotice tone="danger" title={t('editorShell.exportCheckFailed')} description={currentOutcome?.failure} />
                        </>
                    ) : (
                        <ProblemList problems={problems} onLocate={locate} />
                    )}
                </>
            )}
            {checker && (
                <Button
                    data-action="retry-export-check"
                    variant="outline"
                    className="justify-self-start"
                    onClick={() => {
                        checkController.current?.abort();
                        setFailure(null);
                        retry();
                    }}
                >
                    {t('contentPack.source.exportRetry')}
                </Button>
            )}
        </div>
    );
    // 导出只有两步（规范 §3.3）：「检查」把范围、编辑器的复核汇总与问题放在一页里从上往下读；「确认」选去处并导出。
    // 导出之后是完成页。复核汇总里有没填完的，「下一步」停在检查，红字写在那一节下面。
    const reviews: ExportStep[] = [];
    if (scopes.length)
        reviews.push({
            id: 'scope',
            title: t('editorShell.exportScope'),
            render: () => (
                <ChoiceGroup
                    label={t('editorShell.exportScope')}
                    value={scope}
                    onChange={next => {
                        if (next !== scope) {
                            checkController.current?.abort();
                            setScope(next);
                            if (available.includes(next as ExportDestinationId)) setDestination(next as ExportDestinationId);
                        }
                    }}
                    options={scopes.map(entry => ({id: entry.id, title: entry.label, description: entry.description}))}
                />
            )
        });
    reviews.push(...definition.steps(document, scope));
    const [step, setStep] = React.useState<'check' | 'confirm'>(first === 'reload' ? 'confirm' : 'check');
    const [attempted, setAttempted] = React.useState(false);
    const unfinished = reviews.filter(review => exportStepIncomplete(review, selected));
    const current = done ? 'done' : step;
    // 只有这一页自己滚动；换一步从顶上开始读。
    const stepPanel = React.useRef<HTMLElement>(null);
    React.useLayoutEffect(() => {
        stepPanel.current?.scrollTo({top: 0});
    }, [current]);
    function forward() {
        if (customRun.current || done) return;
        if (unfinished.length) {
            setAttempted(true);
            stepPanel.current?.querySelector(`[data-review="${unfinished[0]!.id}"]`)?.scrollIntoView({block: 'nearest'});
            return;
        }
        if (blockedAtCheck) return;
        setStep('confirm');
        setFailure(null);
    }
    // 检查还在跑时点主按钮：记下这次点击，检查通过后立刻导出；检查没过则不导出，问题照常显示。
    // 点击不能被「检查重跑」吞掉——点主按钮会让团队名等输入框失焦并写回作品，检查随即按新内容重跑。
    const [queued, setQueued] = React.useState<ExportDestinationId | null>(null);
    React.useEffect(() => {
        if (queued === null || pending) return;
        setQueued(null);
        if (queued === selected && step === 'confirm' && !done) void run();
    });
    async function run() {
        if (!selected || running || customRun.current || !allowed(selected) || unfinished.length) return;
        if (checker && checkController.current?.signal.aborted) return;
        const target = definition.destinations[selected];
        if (!target) return;
        customRun.current = true;
        setRunning(true);
        setProgress(null);
        setFailure(null);
        try {
            const receipt = await runExport(definition, target, document, scope, onEdit, setProgress);
            setDone({destination: selected, receipt, open: privateDestination(selected) ? [] : problems.filter(problem => problem.severity === 'warning')});
        } catch (error) {
            setFailure(errorMessage(error));
        } finally {
            customRun.current = false;
            setRunning(false);
        }
    }
    const checkPage = (
        <>
            <section
                data-review="check"
                aria-label={t('editorShell.problems')}
                className={cn('grid min-w-0 gap-2', reviews.length > 0 && 'border-b border-line pb-4')}
            >
                {reviews.length > 0 && <h3 className="m-0 text-ui font-semibold text-fg-1">{t('editorShell.problems')}</h3>}
                {checkDetails()}
            </section>
            {reviews.map(review => {
                const missing = exportStepIncomplete(review, selected);
                return (
                    <section
                        key={review.id}
                        data-review={review.id}
                        aria-label={review.title}
                        className="grid min-w-0 gap-2 border-b border-line pb-4 last:border-0 last:pb-0"
                    >
                        <h3 className="m-0 text-ui font-semibold text-fg-1">{review.title}</h3>
                        {review.render()}
                        {missing && attempted && <InlineNotice tone="danger" title={review.incomplete!} />}
                    </section>
                );
            })}
        </>
    );
    const confirmPage = (
        <>
            <ChoiceGroup
                label={t('editorShell.exportConfirm')}
                value={selected}
                onChange={id => {
                    if (id !== selected) {
                        checkController.current?.abort();
                        setDestination(id as ExportDestinationId);
                    }
                }}
                options={available.map(id => {
                    const target = definition.destinations[id],
                        defaultStop = defaultBlocked && !privateDestination(id) && !target?.check,
                        unavailable = target?.unavailable ?? (defaultStop ? fixCount(blockers(defaultProblems).length) : undefined);
                    const customBlocked = id === selected && !!checker && blocked;
                    // 被挡的去处写明为什么：要先改的那几条就列在它下面，点一条关掉导出去改。
                    const stops = customBlocked && !pending && !checkFailed ? blockers(problems) : [];
                    const details = target?.details;
                    return {
                        id,
                        title: t('editorShell.destination.' + id),
                        description: target?.description,
                        status:
                            unavailable ??
                            (customBlocked ? (pending ? checkingText : checkFailed ? t('editorShell.exportCheckFailed') : fixCount(stops.length)) : undefined),
                        disabled: unavailable != null || customBlocked,
                        details:
                            details || customBlocked
                                ? () => (
                                      <>
                                          {stops.length > 0 && <ProblemList problems={stops} onLocate={locate} />}
                                          {customBlocked && checkFailed && (
                                              <Button
                                                  variant="outline"
                                                  size="sm"
                                                  className="justify-self-start"
                                                  data-action="export-see-problems"
                                                  onClick={() => {
                                                      setStep('check');
                                                      setFailure(null);
                                                  }}
                                              >
                                                  {t('editorShell.exportSeeProblems')}
                                              </Button>
                                          )}
                                          {details?.(document, scope)}
                                      </>
                                  )
                                : undefined
                    };
                })}
            />
            {unfinished.map(review => (
                <Button
                    key={review.id}
                    variant="outline"
                    className="justify-self-start"
                    onClick={() => {
                        setStep('check');
                        setAttempted(true);
                    }}
                >
                    {review.incomplete}
                </Button>
            ))}
        </>
    );
    const primary = done
        ? {label: t('editorShell.exportFinish'), onClick: () => onOpenChange(false)}
        : step === 'confirm'
          ? {
                label: running
                    ? t('editorShell.working')
                    : pending
                      ? checkingText
                      : selected
                        ? t('editorShell.destination.' + selected)
                        : t('editorShell.exportChooseDestination'),
                onClick: () => {
                    if (pending && selected) setQueued(selected);
                    else void run();
                },
                disabled: !selected || running || (!pending && !allowed(selected)) || unfinished.length > 0,
                disabledReason: running
                    ? t('editorShell.working')
                    : (unfinished[0]?.incomplete ?? (blocked ? blockedMessage : t('editorShell.exportChooseDestination')))
            }
          : {label: t('common.action.next'), onClick: forward, disabled: blockedAtCheck, disabledReason: pending ? checkingText : blockedMessage};
    const stages = [
        {id: 'check', title: t('editorShell.exportCheck')},
        {id: 'confirm', title: t('editorShell.exportConfirm')}
    ] as const;
    // 框按窗口定宽定高，不随内容伸缩；上面一条两步的进度，下面这一页自己滚动。
    return (
        <ExportCloseContext.Provider
            value={() => {
                checkController.current?.abort();
                onOpenChange(false);
            }}
        >
            <DialogShell
                open={open}
                onOpenChange={next => {
                    if (!customRun.current) {
                        if (!next) checkController.current?.abort();
                        onOpenChange(next);
                    }
                }}
                title={t('common.action.export')}
                size="md"
                flush
                className="sm:h-[min(44rem,calc(100dvh-2rem))]"
                primary={primary}
                back={
                    step === 'confirm' && !done && !running
                        ? () => {
                              setStep('check');
                              setFailure(null);
                          }
                        : undefined
                }
                hideCancel={!!done || running}
                bodyClassName="grid grid-rows-[auto_minmax(0,1fr)]"
            >
                <ol
                    aria-label={t('editorShell.exportSteps')}
                    data-slot="export-steps"
                    className="m-0 flex list-none items-center gap-2 border-b border-line px-5 py-2.5"
                >
                    {stages.map((stage, position) => {
                        const here = current === stage.id,
                            stopped = stage.id === 'check' && !done && !pending && (checkFailed || hasBlocker(problems)),
                            passed = !stopped && (done || (stage.id === 'check' && step === 'confirm'));
                        return (
                            <li key={stage.id} className="flex min-w-0 items-center gap-2">
                                {position > 0 && <span aria-hidden="true" className="h-px w-6 bg-line-strong" />}
                                <button
                                    type="button"
                                    data-step={stage.id}
                                    aria-current={here ? 'step' : undefined}
                                    disabled={!!done || running || (stage.id === 'confirm' && step !== 'confirm')}
                                    onClick={() => {
                                        if (stage.id === 'check') {
                                            setStep('check');
                                            setFailure(null);
                                        }
                                    }}
                                    className={cn(
                                        'flex min-w-0 items-center gap-2 rounded-control px-2 py-1 text-ui outline-none hover:bg-hover disabled:pointer-events-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-focus',
                                        here ? 'font-semibold text-fg-1' : 'text-fg-3'
                                    )}
                                >
                                    <span
                                        aria-hidden="true"
                                        className={cn(
                                            'flex size-5 shrink-0 items-center justify-center rounded-full border text-label tabular-nums',
                                            stopped
                                                ? 'border-danger bg-danger-soft text-danger-ink'
                                                : passed
                                                  ? 'border-ok bg-ok-soft text-ok-ink'
                                                  : here
                                                    ? 'border-accent bg-accent text-accent-contrast'
                                                    : 'border-line-strong text-fg-3'
                                        )}
                                    >
                                        {stopped ? <X className="size-3" /> : passed ? <Check className="size-3" /> : <span>{position + 1}</span>}
                                    </span>
                                    <span className="truncate">{stage.title}</span>
                                </button>
                            </li>
                        );
                    })}
                </ol>
                <section
                    ref={stepPanel}
                    aria-label={
                        current === 'done'
                            ? t('editorShell.exportDoneStep')
                            : current === 'check'
                              ? t('editorShell.exportCheck')
                              : t('editorShell.exportConfirm')
                    }
                    aria-busy={running}
                    data-slot="export-step"
                    data-step={current}
                    className="grid min-h-0 min-w-0 content-start gap-4 overflow-y-auto overscroll-contain px-5 py-4 [scrollbar-gutter:stable]"
                >
                    {running ? (
                        <div data-export-progress="" className="grid gap-4">
                            <LoadingCard label={progress?.steps[progress.step] ?? t('editorShell.working')} className="min-h-0 py-2" />
                            {progress && (
                                <>
                                    <progress
                                        className="h-2 w-full accent-accent"
                                        value={progress.step}
                                        max={progress.steps.length}
                                        aria-label={progress.steps[progress.step]}
                                    />
                                    <ol className="m-0 grid list-none gap-2 p-0 text-ui-sm">
                                        {progress.steps.map((label, position) => (
                                            <li
                                                key={position}
                                                aria-current={position === progress.step ? 'step' : undefined}
                                                className={cn('flex items-center gap-2', position === progress.step ? 'font-medium text-fg-1' : 'text-fg-3')}
                                            >
                                                {position < progress.step ? (
                                                    <Check aria-hidden="true" className="size-4 text-ok-ink" />
                                                ) : (
                                                    <span aria-hidden="true" className="w-4 text-center tabular-nums">
                                                        {position + 1}
                                                    </span>
                                                )}
                                                <span>{label}</span>
                                            </li>
                                        ))}
                                    </ol>
                                </>
                            )}
                        </div>
                    ) : done ? (
                        <ExportDone
                            destination={done.destination}
                            receipt={done.receipt}
                            publishable={available.includes('community')}
                            workKind={workKind}
                            open={done.open}
                            reloadLocator={definition.reloadLocator?.(document)}
                            onLocate={problem => {
                                onOpenChange(false);
                                onLocate(problem);
                            }}
                        />
                    ) : step === 'check' ? (
                        checkPage
                    ) : (
                        confirmPage
                    )}
                    {failure && <InlineNotice tone="danger" title={t('editorShell.exportFailed')} description={failure} />}
                </section>
            </DialogShell>
        </ExportCloseContext.Provider>
    );
}

/** 「完成」页：下载了什么；游戏包与内容包还列出需要额外安装的依赖。 */
function ExportDone({
    destination,
    receipt,
    publishable,
    workKind,
    open = [],
    reloadLocator,
    onLocate
}: {
    destination: ExportDestinationId;
    receipt: ExportReceipt;
    /** 这件作品能发布到社区：没发布时完成页明说只在本机。 */
    publishable: boolean;
    workKind?: WorkKind;
    open?: readonly EditorProblem[];
    reloadLocator?: ReloadRejectionLocator;
    onLocate?: (problem: EditorProblem) => void;
}) {
    const installation = receipt.installation,
        dependencies = receipt.dependencies;
    const displayed =
        dependencies === null
            ? []
            : [...new Set(dependencies)]
                  .map(dependency => {
                      const match = dependencyNamePattern.exec(dependency);
                      const name = match?.[1] ?? dependency,
                          version = match ? [match[2], match[3], match[4]].join('.') : '';
                      return {name, version, forge: !!forgeReleasePackage(name)};
                  })
                  .sort((a, b) => Number(b.forge) - Number(a.forge) || a.name.localeCompare(b.name));
    const installable = destination === 'mod' || destination === 'pack';
    const th = 'px-2 py-1.5 text-left text-label font-medium text-fg-3',
        td = 'px-2 py-1.5 align-top';
    return (
        <div className="grid min-w-0 gap-4" data-export-done={destination}>
            <InlineNotice tone="ok" title={t('editorShell.exportDone.' + destination)} />
            {receipt.published ? (
                <a
                    className="justify-self-start text-ui-sm text-accent underline"
                    href={'/community?kind=' + receipt.published.kind}
                    data-export-published={receipt.published.id}
                >
                    {t('editorShell.exportDoneSeeCommunity')}
                </a>
            ) : (
                publishable && (
                    <p className="m-0 text-ui-sm text-fg-2" data-export-local-only="">
                        {t('editorShell.exportDoneLocal')}
                    </p>
                )
            )}
            {receipt.reload && (
                <ExportReload reload={receipt.reload} problems={reloadProblems(receipt.reload, reloadLocator)} onLocate={problem => onLocate?.(problem)} />
            )}
            {open.length > 0 && (
                <section className="grid min-w-0 gap-2" data-export-open-suggestions={open.length}>
                    <InlineNotice tone="warn" title={t('editorShell.exportDoneOpen', {count: open.length})} />
                    <ProblemList problems={open} onLocate={problem => onLocate?.(problem)} />
                </section>
            )}
            {receipt.removedResources.length > 0 && (
                <section className="grid min-w-0 gap-1.5" data-export-removed-resources="">
                    <h4 className="m-0 text-ui-sm font-semibold text-fg-1">{t('sharedUi.resource.removedFromPackage')}</h4>
                    <ul className="m-0 grid list-none gap-1 p-0">
                        {receipt.removedResources.map(row => (
                            <li
                                key={row.id}
                                data-export-removed-resource={row.id}
                                className="wrap-anywhere rounded-control bg-raised px-2 py-1 text-ui-sm text-fg-1"
                            >
                                {removedResourceLine(row)}
                            </li>
                        ))}
                    </ul>
                </section>
            )}
            {receipt.files.length > 0 && (
                <section className="grid min-w-0 gap-1.5">
                    <h4 className="m-0 text-ui-sm font-semibold text-fg-1">{t('editorShell.exportDoneFiles')}</h4>
                    <ul className="m-0 grid list-none gap-1 p-0">
                        {receipt.files.map(name => (
                            <li
                                key={name}
                                data-export-file={name}
                                className="wrap-anywhere rounded-control bg-raised px-2 py-1 text-ui-sm font-medium text-fg-1"
                            >
                                {name}
                            </li>
                        ))}
                    </ul>
                </section>
            )}
            {installable && (
                <>
                    <section className="grid min-w-0 gap-3" data-export-install="" data-export-package-kind={installation?.kind ?? 'unknown'}>
                        <h4 className="m-0 text-ui font-semibold text-fg-1">{t('editorShell.installStep.title')}</h4>
                        {!receipt.reload && !workshopOmits('install') && (
                            <a className="justify-self-start text-ui-sm text-accent underline" href="/install" data-export-install-guide="">
                                {t('editorShell.installStep.guide')}
                            </a>
                        )}
                        {dependencies === null && (
                            <p role="status" className="m-0 text-ui-sm text-fg-3" data-export-dependencies-unknown="">
                                {t('editorShell.install.dependenciesUnavailable')}
                            </p>
                        )}
                        {dependencies?.length === 0 && <p className="m-0 text-ui-sm text-fg-2">{t('editorShell.install.dependenciesNone')}</p>}
                        {displayed.length > 0 && (
                            <section className="grid min-w-0 gap-1.5" data-export-dependencies="">
                                <h4 className="m-0 text-ui-sm font-semibold text-fg-1">{t('editorShell.install.dependenciesTitle')}</h4>
                                <div className="overflow-x-auto">
                                    <table className="w-full border-collapse text-ui-sm">
                                        <thead>
                                            <tr className="border-b border-line">
                                                <th className={th}>{t('editorShell.install.mod')}</th>
                                                <th className={th}>{t('editorShell.install.version')}</th>
                                                <th className={th}>{t('editorShell.install.kind')}</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {displayed.map(row => (
                                                <tr key={row.name} data-dependency={row.name} className="border-b border-line last:border-0">
                                                    <td className={cn(td, 'wrap-anywhere text-fg-1')}>
                                                        {/-Content_[a-f0-9]+$/.test(row.name) ? (
                                                            <>
                                                                <span>{t('editorShell.install.unnamedWork')}</span>
                                                                <details className="text-fg-3">
                                                                    <summary>{t('editorShell.install.packageDetails')}</summary>
                                                                    {row.name}
                                                                </details>
                                                            </>
                                                        ) : (
                                                            row.name
                                                        )}
                                                    </td>
                                                    <td className={cn(td, 'font-mono tabular-nums text-fg-2')}>{row.version}</td>
                                                    <td className={cn(td, 'text-fg-3')}>
                                                        {t(row.forge ? 'editorShell.install.forge' : 'editorShell.install.other')}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </section>
                        )}
                    </section>
                    {(workKind === 'room' || workKind === 'behavior') && (
                        <a className="justify-self-start text-ui-sm text-accent underline" href="/map">
                            {t('editorShell.testStep.openMap')}
                        </a>
                    )}
                </>
            )}
        </div>
    );
}

interface ChoiceOption {
    id: string;
    title: string;
    description?: string;
    status?: string;
    disabled?: boolean;
    details?: () => React.ReactNode;
}

/** 一组单选行（范围、去处）：整行可点，选中的一行用琥珀边与微染底；选中的一行有要填的东西时接在它下面。 */
function ChoiceGroup({
    label,
    options,
    value,
    onChange
}: {
    label: string;
    options: readonly ChoiceOption[];
    value: string | null;
    onChange: (id: string) => void;
}) {
    return (
        <RadioGroup aria-label={label} value={value} onValueChange={next => onChange(String(next))} className="w-full">
            {options.map(option => (
                <React.Fragment key={option.id}>
                    <Tooltip>
                        <TooltipTrigger
                            render={<label />}
                            data-disabled={option.disabled ? 'true' : undefined}
                            className={cn(
                                'flex w-full min-w-0 items-start gap-3 rounded-control border px-3 py-2.5 hover:bg-hover data-[disabled=true]:opacity-60',
                                value === option.id ? 'border-accent bg-accent-soft' : 'border-line-strong'
                            )}
                        >
                            <RadioGroupItem value={option.id} disabled={option.disabled} className="mt-0.5" />
                            <span className="flex min-w-0 flex-col gap-0.5">
                                <span className="text-ui font-medium text-fg-1">{option.title}</span>
                                {option.description && <span className="text-ui-sm text-fg-3">{option.description}</span>}
                                {option.status && <span className="text-ui-sm font-medium text-fg-2">{option.status}</span>}
                            </span>
                        </TooltipTrigger>
                        {option.disabled && option.status && <TooltipContent>{option.status}</TooltipContent>}
                    </Tooltip>
                    {/* 方向键留给里面的输入框移光标，不让单选组拿去换选中。 */}
                    {value === option.id && option.details && (
                        <div
                            data-slot="export-destination-details"
                            data-destination={option.id}
                            className="grid min-w-0 gap-3 border-l-2 border-accent/40 py-1 pl-4"
                            onKeyDown={event => {
                                if (/^(Arrow|Home$|End$)/.test(event.key)) event.stopPropagation();
                            }}
                        >
                            {option.details()}
                        </div>
                    )}
                </React.Fragment>
            ))}
        </RadioGroup>
    );
}
