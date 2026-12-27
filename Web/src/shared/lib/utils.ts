import {clsx, type ClassValue} from 'clsx';
import {extendTailwindMerge} from 'tailwind-merge';

// tailwind-merge only knows Tailwind's default scales. The design tokens (Web/src/shared/ui/ui.css @theme) add
// named font sizes, spacing, radii, shadows, easings and an animation; without them `text-ui-sm` is read as a
// colour and silently drops `text-fg-2`, and `h-control` never replaces `h-9`. Every name below has to match
// a `--text-*`/`--spacing-*`/… entry of that @theme block: the two lists are one list in two files
// (Tests/Architecture/Contracts/design-tokens.test.ts compares them).
export const mergeTheme = {
    text: ['eyebrow', 'label', 'ui-sm', 'mono', 'ui', 'doc', 'section', 'brand', 'title', 'display', 'readout', 'readout-lg'],
    spacing: [
        'control',
        'control-sm',
        'control-xs',
        'field',
        'row',
        'touch',
        'topbar',
        'site-header',
        'rail',
        'statusbar',
        'sidebar-row',
        'sidebar',
        'sidebar-collapsed',
        'left',
        'inspector',
        'detail',
        'strip',
        'dock',
        'dock-open',
        'dock-tabs',
        'viewport-strip',
        'viewport-min',
        'brand-mark',
        'icon',
        'icon-sm',
        'panel',
        'page',
        'row-gap',
        'section'
    ],
    radius: ['key', 'control', 'toolbar', 'overlay'],
    shadow: ['e1', 'e2', 'e3', 'e4', 'glow-sm', 'glow-md'],
    ease: ['standard', 'exit'],
    animate: ['progress-slide']
};
const twMerge = extendTailwindMerge({extend: {theme: mergeTheme}});

export function cn(...inputs: ClassValue[]) {
    return twMerge(clsx(inputs));
}
