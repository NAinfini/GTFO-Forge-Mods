import {cn} from '../lib/utils.ts';

// The status lamp (FORGE-FRAMEWORK §3.6): a coloured dot that always sits beside a word.
// The saving dot is the only thing on screen that pulses, and the reduced-motion switch stops it.

type StatusTone = 'ok' | 'info' | 'warn' | 'danger' | 'neutral';

// 状态灯 6px，形状本身就说明含义，色弱也分得清：圆 = 正常 / 信息，菱形 = 提醒，方形 = 错误，空心圈 = 未运行。
// 深色主题下带一圈同色微光（--ui-lamp-halo），浅色下没有。
const lampShape: Record<StatusTone, string> = {
    ok: 'rounded-full bg-lamp-ok text-lamp-ok',
    info: 'rounded-full bg-lamp-info text-lamp-info',
    warn: 'rotate-45 scale-90 bg-lamp-warn text-lamp-warn',
    danger: 'bg-lamp-danger text-lamp-danger',
    neutral: 'rounded-full border border-lamp-idle text-transparent'
};

/** 一盏状态灯。灯从不单独出现：旁边总有一个词，灯只是让人一眼扫到。 */
function Lamp({tone, pulse = false, className}: {tone: StatusTone; pulse?: boolean; className?: string}) {
    return (
        <span
            data-slot="lamp"
            data-tone={tone}
            aria-hidden="true"
            className={cn(
                'inline-block size-1.5 shrink-0 shadow-[var(--ui-lamp-halo)_currentColor]',
                lampShape[tone],
                pulse && 'motion-safe:animate-pulse',
                className
            )}
        />
    );
}

export {Lamp};
export type {StatusTone};
