import * as React from 'react';
import {cn} from '../lib/utils.ts';

// shadcn Table on the design tokens (FORGE-FRAMEWORK §3.6). A row is exactly one h-row line
// (border-collapse keeps the separator inside that height, so virtualized row math stays exact)
// and the header cells stick to the top of whatever scrolls the table.
// `containerProps` exists because the container is the table's scrollport: DataTable turns it into a
// bounded-height viewport, and a scrollport between the table and the scroller would break both the
// sticky header and the virtualizer's offsets.

function Table({className, containerProps, ...props}: React.ComponentProps<'table'> & {containerProps?: React.ComponentProps<'div'>}) {
    const {className: containerClassName, ...container} = containerProps ?? {};
    return (
        <div data-slot="table-container" className={cn('relative w-full overflow-x-auto text-fg-1', containerClassName)} {...container}>
            <table data-slot="table" className={cn('w-full caption-bottom border-collapse text-ui', className)} {...props} />
        </div>
    );
}

function TableHeader({className, ...props}: React.ComponentProps<'thead'>) {
    return (
        <thead
            data-slot="table-header"
            className={cn('border-b border-line text-fg-3 [&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-panel [&_th]:font-medium', className)}
            {...props}
        />
    );
}

function TableBody({className, ...props}: React.ComponentProps<'tbody'>) {
    return <tbody data-slot="table-body" className={cn('[&_tr:last-child]:border-0', className)} {...props} />;
}

/** `data-state="selected"` is the site's selection mark: the amber soft row (FORGE-FRAMEWORK §3.6). */
function TableRow({className, ...props}: React.ComponentProps<'tr'>) {
    return (
        <tr
            data-slot="table-row"
            className={cn(
                'h-row border-b border-line transition-colors duration-(--ui-dur-fast) ease-standard hover:bg-hover/50 data-[state=selected]:bg-accent-soft data-[state=selected]:shadow-[inset_2px_0_0_var(--ui-accent)] data-[state=selected]:hover:bg-accent-soft',
                className
            )}
            {...props}
        />
    );
}

function TableHead({className, ...props}: React.ComponentProps<'th'>) {
    return <th data-slot="table-head" scope="col" className={cn('h-row px-3 text-left align-middle text-label', className)} {...props} />;
}

function TableCell({className, ...props}: React.ComponentProps<'td'>) {
    return <td data-slot="table-cell" className={cn('px-3 align-middle', className)} {...props} />;
}

function TableCaption({className, ...props}: React.ComponentProps<'caption'>) {
    return <caption data-slot="table-caption" className={cn('mt-2 text-ui-sm text-fg-3', className)} {...props} />;
}

export {Table, TableHeader, TableBody, TableRow, TableHead, TableCell, TableCaption};
