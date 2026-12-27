import * as React from 'react';
import {CircleHelp} from 'lucide-react';
import {t} from '../i18n/i18n.ts';
import {cn} from '../lib/utils.ts';
import {Button} from './button.tsx';
import {Popover, PopoverContent, PopoverTrigger} from './popover.tsx';

// 标题旁边的「?」（§3.5）：点开是一句话的说明，页面上不常驻说明段落。点、Enter 或空格打开，Esc 或点别处关闭，
// 焦点回到「?」。说明只写一句、写结果不写步骤；更长的内容不属于这里。

export interface HelpPopoverProps {
    /** 一句话说明。 */
    children: string;
    /** 「?」按钮的读屏名字，例如「扫描是什么」；默认「说明」。 */
    label?: string;
    side?: 'top' | 'bottom' | 'left' | 'right';
    align?: 'start' | 'center' | 'end';
    className?: string;
}

/** 一句话帮助：标题旁的「?」。 */
export function HelpPopover({children, label, side = 'bottom', align = 'start', className}: HelpPopoverProps) {
    return (
        <Popover>
            <PopoverTrigger
                data-slot="help-popover"
                render={
                    <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={label ?? t('sharedUi.help.label')}
                        className={cn('rounded-full text-fg-3 hover:text-fg-1 aria-expanded:text-fg-1', className)}
                    />
                }
            >
                <CircleHelp />
            </PopoverTrigger>
            <PopoverContent side={side} align={align} className="w-auto max-w-[min(18rem,calc(100vw-2rem))] px-3 py-2 text-ui-sm leading-[1.5] text-fg-2">
                {children}
            </PopoverContent>
        </Popover>
    );
}

/** 标题和它的「?」排在一行。 */
export function HeadingWithHelp({children, help, helpLabel, className}: {children: React.ReactNode; help: string; helpLabel?: string; className?: string}) {
    return (
        <span className={cn('inline-flex min-w-0 items-center gap-1', className)}>
            <span className="min-w-0 truncate">{children}</span>
            <HelpPopover label={helpLabel}>{help}</HelpPopover>
        </span>
    );
}
