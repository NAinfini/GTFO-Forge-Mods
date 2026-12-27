import * as React from 'react';
import {CircleAlert, CircleCheck, Info, LocateFixed, TriangleAlert} from 'lucide-react';
import {t} from '../i18n/i18n.ts';
import {cn} from '../lib/utils.ts';
import {Empty} from '../ui/empty.tsx';
import {Button} from '../ui/button.tsx';
import type {InspectorPageId} from './inspector.tsx';

// 问题模型与唯一的问题列表（FORGE-FRAMEWORK §3.6、§4.5 W1）。发布清单、地图发布检查与发布报告合成这一份：
// 每条问题说清哪里不对，带一个结构化的字段地址；点它，外壳选中那个对象、切到那一页、把那个字段滚到
// 眼前并聚焦。顶栏「检查」、状态栏的问题数与导出确认的「检查」步都读同一份问题。

/** 「必须修改」挡住导出与发布；「建议修改」与「提示」不挡。 */
export type ProblemSeverity = 'blocker' | 'warning' | 'info';

/** 问题指向的字段：哪个对象（null 是整件作品）、右栏哪一页、哪个字段（`editorField(id)` 的 id）。 */
export interface ProblemField {
    object: string | null;
    page: InspectorPageId;
    field: string;
}

/** A repair either opens its owning field or supplies the editor's direct repair control. */
type ProblemRepair = {kind: 'field'; label: string; field: ProblemField} | {kind: 'content'; content: React.ReactElement};

export interface EditorProblem {
    /** An unfinished or failed source read is not a completed validation count. */
    readState?: 'loading' | 'failed';
    /** 同一件作品里稳定的 id，列表的 key 与去重都用它。 */
    id: string;
    severity: ProblemSeverity;
    /** 哪里不对、怎么改，读者的话。 */
    message: string;
    /** 在哪里，例如「B2 区 · 终端 3」。 */
    where?: string;
    /** 没有具体字段可去的问题（整件作品拒绝导出）不给。 */
    field?: ProblemField;
    /** Shared repair slot for field navigation and direct editor actions. */
    fixAction?: ProblemRepair;
    waitingChecks?: {id: string; message: string}[];
    diagnostics?: {source: string; detail: string}[];
}

const SEVERITY_ORDER: readonly ProblemSeverity[] = ['blocker', 'warning', 'info'];

export function problemCounts(problems: readonly EditorProblem[]): Record<ProblemSeverity, number> {
    const counts = {blocker: 0, warning: 0, info: 0};
    for (const problem of problems) counts[problem.severity]++;
    return counts;
}

export function hasBlocker(problems: readonly EditorProblem[]): boolean {
    return problems.some(problem => problem.severity === 'blocker');
}

const severityStyle = {
    blocker: {icon: CircleAlert, ink: 'text-danger-ink'},
    warning: {icon: TriangleAlert, ink: 'text-warn'},
    info: {icon: Info, ink: 'text-info-ink'}
} as const;

export interface ProblemListProps {
    problems: readonly EditorProblem[];
    /** 点一条带字段的问题。没有字段的问题是一句话，不是按钮。 */
    onLocate: (problem: EditorProblem) => void;
    className?: string;
}

/** 按严重程度分组的问题列表；没有问题时说「没有发现问题」。 */
export function ProblemList({problems, onLocate, className}: ProblemListProps) {
    if (!problems.length)
        return <Empty variant="inline" icon={<CircleCheck className="text-ok" />} title={t('editorShell.problemsNone')} className={className} />;
    return (
        <div data-slot="problem-list" className={cn('grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3', className)}>
            {SEVERITY_ORDER.map(severity => {
                const rows = problems.filter(problem => problem.severity === severity);
                if (!rows.length) return null;
                const {icon: Icon, ink} = severityStyle[severity];
                return (
                    <section key={severity} data-severity={severity} aria-label={t('editorShell.severity.' + severity)} className="grid min-w-0 gap-1">
                        <h3 className="flex items-center gap-1.5 px-1 text-ui-sm font-medium text-fg-2">
                            <Icon aria-hidden="true" className={cn('size-3.5', ink)} />
                            {t('editorShell.severity.' + severity)}
                            <span className="tabular-nums text-fg-3">{rows.length}</span>
                        </h3>
                        <ul className="m-0 grid min-w-0 list-none gap-0.5 p-0">
                            {rows.map(problem => {
                                const repair = problem.fixAction;
                                return (
                                    <li key={problem.id} data-problem={problem.id} className="min-w-0">
                                        {problem.field ? (
                                            <button
                                                type="button"
                                                onClick={() => onLocate(problem)}
                                                className="group/problem flex w-full min-w-0 cursor-pointer appearance-none items-start gap-2 rounded-control border-0 bg-transparent px-2 py-1.5 text-left text-inherit [font:inherit] outline-none hover:bg-hover focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-accent"
                                            >
                                                <ProblemText problem={problem} />
                                                <span className="flex shrink-0 items-center gap-1 text-ui-sm text-fg-3 group-hover/problem:text-fg-1">
                                                    <LocateFixed aria-hidden="true" className="size-3.5" />
                                                    {t('common.action.locate')}
                                                </span>
                                            </button>
                                        ) : (
                                            <div className="flex min-w-0 items-start gap-2 px-2 py-1.5">
                                                <ProblemText problem={problem} />
                                            </div>
                                        )}
                                        {repair && (
                                            <div className="mx-2 mb-1">
                                                {repair.kind === 'content' ? (
                                                    repair.content
                                                ) : (
                                                    <Button size="sm" variant="outline" onClick={() => onLocate({...problem, field: repair.field})}>
                                                        {repair.label}
                                                    </Button>
                                                )}
                                            </div>
                                        )}
                                        <ProblemDetails problem={problem} />
                                    </li>
                                );
                            })}
                        </ul>
                    </section>
                );
            })}
        </div>
    );
}

function ProblemText({problem}: {problem: EditorProblem}) {
    return (
        <span className="flex min-w-0 flex-1 flex-col [overflow-wrap:anywhere]">
            <span className="whitespace-pre-line text-ui text-fg-1">{problem.message}</span>
            {problem.where && <span className="text-ui-sm text-fg-3">{problem.where}</span>}
        </span>
    );
}

/** Dependent checks do not add failures; raw identities stay behind the author's explicit disclosure. */
const diagnosticSourceKeys: Record<string, string> = {
    project: 'editorShell.problemsSource.project',
    design: 'editorShell.problemsSource.design',
    objective: 'editorShell.problemsSource.objective',
    waves: 'editorShell.problemsSource.waves',
    behavior: 'editorShell.problemsSource.behavior',
    validation: 'editorShell.problemsSource.validation',
    native: 'editorShell.problemsSource.native',
    gtfo: 'editorShell.problemsSource.gtfo',
    rules: 'editorShell.problemsSource.rules',
    'native-read': 'editorShell.problemsSource.native-read',
    'check-read': 'editorShell.problemsSource.check-read'
};

function ProblemDetails({problem}: {problem: EditorProblem}) {
    const waiting = problem.waitingChecks ?? [],
        diagnostics = problem.diagnostics ?? [];
    if (!waiting.length && !diagnostics.length) return null;
    return (
        <div className="mx-2 mb-2 grid min-w-0 gap-1">
            {!!waiting.length && (
                <ul className="m-0 grid list-none gap-1 p-0 text-ui-sm text-fg-3" data-problem-waiting="">
                    {waiting.map(check => (
                        <li key={check.id}>{check.message}</li>
                    ))}
                </ul>
            )}
            {!!diagnostics.length && (
                <details className="min-w-0 text-ui-sm text-fg-3" data-problem-diagnostics="">
                    <summary className="w-fit cursor-pointer rounded-control py-1 outline-none hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-accent">
                        {t('editorShell.problemsAuthorDetails')}
                    </summary>
                    <dl className="m-0 grid min-w-0 gap-2 rounded-control border border-line bg-raised p-2">
                        {diagnostics.map((entry, index) => (
                            <div key={index} className="min-w-0">
                                <dt>
                                    {t(
                                        Object.hasOwn(diagnosticSourceKeys, entry.source)
                                            ? diagnosticSourceKeys[entry.source]
                                            : 'editorShell.problemsSource.other'
                                    )}
                                </dt>
                                <dd className="m-0 whitespace-pre-wrap break-words font-mono [overflow-wrap:anywhere]">{entry.detail}</dd>
                            </div>
                        ))}
                    </dl>
                </details>
            )}
        </div>
    );
}
