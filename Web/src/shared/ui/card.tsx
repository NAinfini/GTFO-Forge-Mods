import * as React from 'react';
import {cva, type VariantProps} from 'class-variance-authority';
import {cn} from '../lib/utils.ts';

// A tile that stands for one thing the reader can pick or open (FORGE-FRAMEWORK §3.6): a model in the
// resource browser, a published rundown, a "new project" entry on the home page.
// Three behaviours, and the DOM follows the behaviour rather than the other way round:
//   static      — a panel with a border; not focusable.
//   interactive — the whole card opens something; it is a <button> (or the caller's <a> via `render`).
//   selectable  — the card is a choice in a set; it is a <button aria-pressed>, marked by the amber
//                 outline the design gives selected tiles (§7), never by a colour swap alone.
// Hover only changes the border, because a card is a surface, not a control (§7).

const cardVariants = cva(
    'group/card relative flex min-w-0 flex-col overflow-hidden rounded-control border border-line bg-raised text-left text-fg-1 transition-[border-color,background-color] duration-(--ui-dur-fast) ease-standard',
    {
        variants: {
            behaviour: {
                static: '',
                interactive:
                    'cursor-pointer outline-none hover:border-line-strong focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-accent',
                selectable:
                    'cursor-pointer outline-none hover:border-line-strong focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-accent aria-pressed:bg-accent-soft aria-pressed:outline-2 aria-pressed:outline-solid aria-pressed:-outline-offset-2 aria-pressed:outline-accent'
            },
            padding: {none: '', default: 'p-3 gap-2'},
            disabled: {true: 'pointer-events-none opacity-45', false: ''}
        },
        defaultVariants: {behaviour: 'static', padding: 'default', disabled: false}
    }
);

type CardProps = React.ComponentProps<'button'> &
    VariantProps<typeof cardVariants> & {
        /** Only for `behaviour="selectable"`: whether this card is one of the picked ones. */
        selected?: boolean;
    };

function Card({className, behaviour = 'static', padding = 'default', disabled = false, selected, ...props}: CardProps) {
    const classes = cn(cardVariants({behaviour, padding, disabled}), className);
    if (behaviour === 'static')
        return <div data-slot="card" data-behaviour={behaviour} data-padding={padding} className={classes} {...(props as React.ComponentProps<'div'>)} />;
    return (
        <button
            data-slot="card"
            data-behaviour={behaviour}
            data-padding={padding}
            type="button"
            disabled={disabled === true || undefined}
            aria-pressed={behaviour === 'selectable' ? selected === true : undefined}
            className={classes}
            {...props}
        />
    );
}

/** The picture at the top of the card; it keeps its aspect so a grid of cards lines up. It sizes a plain `<img>`
 *  but never sets its fit: a descendant selector would outrank the image's own `object-contain` and crop it. */
function CardMedia({className, ...props}: React.ComponentProps<'div'>) {
    return (
        <div
            data-slot="card-media"
            className={cn(
                '-m-3 mb-0 flex aspect-video items-center justify-center overflow-hidden border-b border-line bg-stage group-data-[padding=none]/card:m-0 [&_img]:size-full',
                className
            )}
            {...props}
        />
    );
}

function CardBody({className, ...props}: React.ComponentProps<'div'>) {
    return <div data-slot="card-body" className={cn('flex min-w-0 flex-col gap-1', className)} {...props} />;
}

function CardTitle({className, ...props}: React.ComponentProps<'div'>) {
    return <div data-slot="card-title" className={cn('min-w-0 truncate text-section text-fg-1', className)} {...props} />;
}

/** The line under the title: author, size, date, id. Ids belong here, in the mono scale (§12). */
function CardMeta({className, ...props}: React.ComponentProps<'div'>) {
    return <div data-slot="card-meta" className={cn('flex min-w-0 items-center gap-2 text-ui-sm text-fg-3', className)} {...props} />;
}

export {Card, CardMedia, CardBody, CardTitle, CardMeta, cardVariants};
