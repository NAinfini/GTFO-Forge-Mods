import * as React from 'react';
import {Tabs as TabsPrimitive} from '@base-ui/react/tabs';
import {cn} from '../lib/utils.ts';

// One tab strip (FORGE-FRAMEWORK §3.6): the dock and the inspector both use it. The active tab is
// marked by the amber underline, which is the same "this is what you are looking at" meaning amber
// has everywhere else. `size` picks the 32px or the 26px strip.

type TabsSize = 'default' | 'sm';
const TabsSizeContext = React.createContext<TabsSize>('default');

interface TabsProps extends TabsPrimitive.Root.Props {
    size?: TabsSize;
}

function Tabs({className, size = 'default', ...props}: TabsProps) {
    return (
        <TabsSizeContext.Provider value={size}>
            <TabsPrimitive.Root data-slot="tabs" data-size={size} className={cn('flex flex-col gap-2', className)} {...props} />
        </TabsSizeContext.Provider>
    );
}

function TabsList({className, children, ...props}: TabsPrimitive.List.Props) {
    const size = React.useContext(TabsSizeContext);
    return (
        <TabsPrimitive.List
            data-slot="tabs-list"
            data-size={size}
            className={cn(
                'relative flex gap-1',
                'data-[orientation=horizontal]:items-center data-[orientation=horizontal]:border-b data-[orientation=horizontal]:border-line',
                'data-[orientation=vertical]:flex-col data-[orientation=vertical]:items-stretch data-[orientation=vertical]:border-r data-[orientation=vertical]:border-line',
                size === 'default' ? 'data-[orientation=horizontal]:h-control' : 'data-[orientation=horizontal]:h-control-sm',
                className
            )}
            {...props}
        >
            {children}
        </TabsPrimitive.List>
    );
}

function TabsTrigger({className, ...props}: TabsPrimitive.Tab.Props) {
    const size = React.useContext(TabsSizeContext);
    return (
        <TabsPrimitive.Tab
            data-slot="tabs-trigger"
            data-size={size}
            className={cn(
                'relative inline-flex items-center gap-1.5 px-2.5 font-sans font-medium whitespace-nowrap select-none',
                'in-data-[orientation=horizontal]:h-full in-data-[orientation=horizontal]:justify-center in-data-[orientation=horizontal]:rounded-t-control',
                'in-data-[orientation=vertical]:h-row in-data-[orientation=vertical]:justify-start in-data-[orientation=vertical]:rounded-l-control',
                // The active underline needs no render-time measurement of tab geometry.
                "after:pointer-events-none after:absolute after:bg-accent after:opacity-0 after:content-[''] data-active:after:opacity-100",
                'in-data-[orientation=horizontal]:after:inset-x-0 in-data-[orientation=horizontal]:after:bottom-0 in-data-[orientation=horizontal]:after:h-0.5',
                'in-data-[orientation=vertical]:after:inset-y-0 in-data-[orientation=vertical]:after:right-0 in-data-[orientation=vertical]:after:w-0.5',
                'text-fg-2 transition-colors duration-(--ui-dur-fast) ease-standard hover:text-fg-1 data-active:text-fg-1',
                size === 'default' ? 'text-ui' : 'text-ui-sm',
                'outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-accent',
                'data-disabled:pointer-events-none data-disabled:text-fg-4',
                "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
                className
            )}
            {...props}
        />
    );
}

function TabsContent({className, ...props}: TabsPrimitive.Panel.Props) {
    return (
        <TabsPrimitive.Panel
            data-slot="tabs-content"
            className={cn(
                'outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-accent',
                className
            )}
            {...props}
        />
    );
}

export {Tabs, TabsList, TabsTrigger, TabsContent};
