import {useState} from 'react';
import {useInfiniteQuery, useQuery} from '@tanstack/react-query';
import {ChevronDown, ChevronRight} from 'lucide-react';
import {accountName} from '../../shared/api/community-resources.ts';
import {Button} from '../../shared/ui/button.tsx';
import {Pager} from '../../shared/ui/pager.tsx';
import {Skeleton} from '../../shared/ui/skeleton.tsx';
import {problemReportQuery, problemReportsQuery} from './community-api.ts';
import {ListState, dateTime, tr} from './community-parts.tsx';

// /admin#problems: the problem reports authors read and sent from their own computer (site_report, contract §3.7), newest first; staff with
// problems.read open one to read everything it carries.

function ProblemDetail({id}: {id: string}) {
    const detail = useQuery(problemReportQuery(id));
    if (detail.isPending) return <Skeleton className="mt-2 h-24" />;
    if (detail.error) return <p className="mt-2 mb-0 text-ui-sm text-danger-ink">{detail.error.message}</p>;
    const {report} = detail.data;
    return (
        <div className="mt-2 grid gap-2" data-problem-detail={id}>
            {report.steps.length > 0 && (
                <ol className="m-0 grid gap-0.5 pl-5 text-ui text-fg-1">
                    {report.steps.map((step, index) => (
                        <li key={index}>{step}</li>
                    ))}
                </ol>
            )}
            {report.expected && (
                <p className="m-0 text-ui text-fg-1">
                    <span className="text-fg-3">{tr('problemExpected')} · </span>
                    {report.expected}
                </p>
            )}
            {report.actual && (
                <p className="m-0 text-ui text-fg-1">
                    <span className="text-fg-3">{tr('problemActual')} · </span>
                    {report.actual}
                </p>
            )}
            <pre className="m-0 max-h-[480px] overflow-auto rounded-control border border-line bg-panel p-2 text-ui-sm whitespace-pre-wrap break-all text-fg-2">
                {JSON.stringify(report.gathered, null, 2)}
            </pre>
        </div>
    );
}

export function ProblemsView() {
    const reports = useInfiniteQuery(problemReportsQuery),
        items = reports.data?.pages.flatMap(page => page.items) ?? [],
        [open, setOpen] = useState<string | null>(null);
    return (
        <section aria-label={tr('problems')}>
            <ListState pending={reports.isPending} error={reports.error} empty={!items.length} onRetry={() => void reports.refetch()}>
                {items.map(item => (
                    <article key={item.id} data-problem-report={item.id} className="border-b border-line py-4">
                        <div className="flex flex-wrap items-center gap-3">
                            <h3 className="m-0 min-w-0 flex-1 text-section text-fg-1 [overflow-wrap:anywhere]">{item.summary}</h3>
                            <Button variant="outline" size="sm" data-action="problem-open" onClick={() => setOpen(open === item.id ? null : item.id)}>
                                {open === item.id ? <ChevronDown /> : <ChevronRight />}
                                {tr('problemOpen')}
                            </Button>
                        </div>
                        <p className="m-0 text-ui-sm text-fg-3">
                            {accountName(item.reporter)} · {dateTime(item.created)}
                        </p>
                        {open === item.id && <ProblemDetail id={item.id} />}
                    </article>
                ))}
                <Pager
                    mode="more"
                    hasMore={!!reports.hasNextPage}
                    loading={reports.isFetchingNextPage}
                    onLoadMore={() => void reports.fetchNextPage()}
                    moreLabel={tr('more')}
                    loadingLabel={tr('loading')}
                    doneLabel=""
                />
            </ListState>
        </section>
    );
}
