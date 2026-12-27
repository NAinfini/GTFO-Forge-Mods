import {ChevronLeft, ChevronRight, LoaderCircle} from 'lucide-react';
import {cn} from '../lib/utils.ts';
import {pageNumbers} from '../lib/pagination.ts';
import {Button} from './button.tsx';

// The only pager of the site (FORGE-FRAMEWORK §3.6). Browse pages number their pages; the community
// list loads more. Both are ordinary flow content: no sticky, no absolute positioning, so a list is
// never covered by its own pager (FORGE-FRAMEWORK §3.6).

type PagesPagerProps = {
    mode: 'pages';
    /** 0-based page index, the same convention as pageNumbers() in shared/lib/pagination.ts. */
    page: number;
    pages: number;
    onPageChange: (page: number) => void;
    /** Accessible name of the pager itself. */
    label: string;
    previousLabel: string;
    nextLabel: string;
    /** Accessible name of one page button, e.g. page => `第 ${page+1} 页`. */
    pageLabel: (page: number) => string;
    className?: string;
};

type MorePagerProps = {
    mode: 'more';
    hasMore: boolean;
    loading?: boolean;
    onLoadMore: () => void;
    moreLabel: string;
    loadingLabel: string;
    /** Shown in place of the button once everything is loaded. */
    doneLabel: string;
    className?: string;
};

type PagerProps = PagesPagerProps | MorePagerProps;

function PagesPager({page, pages, onPageChange, label, previousLabel, nextLabel, pageLabel, className}: PagesPagerProps) {
    return (
        <nav data-slot="pager" data-mode="pages" aria-label={label} className={cn('flex flex-wrap items-center justify-center gap-1 py-2', className)}>
            <Button variant="ghost" size="sm" disabled={page <= 0} onClick={() => onPageChange(page - 1)}>
                <ChevronLeft />
                {previousLabel}
            </Button>
            {pageNumbers(page, pages).map((entry, index) =>
                entry === 'gap' ? (
                    <span key={'gap-' + index} data-slot="pager-gap" aria-hidden className="px-1 text-fg-4">
                        …
                    </span>
                ) : (
                    <Button
                        key={entry}
                        size="sm"
                        variant="ghost"
                        aria-current={entry === page ? 'page' : undefined}
                        aria-label={pageLabel(entry)}
                        className={entry === page ? 'border-accent-line bg-accent-soft text-accent-soft-ink' : undefined}
                        onClick={() => onPageChange(entry)}
                    >
                        {entry + 1}
                    </Button>
                )
            )}
            <Button variant="ghost" size="sm" disabled={page >= pages - 1} onClick={() => onPageChange(page + 1)}>
                {nextLabel}
                <ChevronRight />
            </Button>
        </nav>
    );
}

function MorePager({hasMore, loading = false, onLoadMore, moreLabel, loadingLabel, doneLabel, className}: MorePagerProps) {
    return (
        <div data-slot="pager" data-mode="more" className={cn('flex items-center justify-center py-2', className)}>
            {hasMore ? (
                <Button variant="secondary" size="sm" disabled={loading} aria-busy={loading || undefined} onClick={onLoadMore}>
                    {loading && <LoaderCircle className="motion-safe:animate-spin" />}
                    {loading ? loadingLabel : moreLabel}
                </Button>
            ) : (
                <p data-slot="pager-done" className="text-ui-sm text-fg-3">
                    {doneLabel}
                </p>
            )}
        </div>
    );
}

function Pager(props: PagerProps) {
    return props.mode === 'pages' ? <PagesPager {...props} /> : <MorePager {...props} />;
}

export {Pager};
