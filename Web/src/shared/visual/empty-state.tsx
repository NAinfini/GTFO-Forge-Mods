// 空状态的插图：一幅手绘的小线稿（含义色 + 线色，随主题变），放进 Empty 的插图位。
// 线稿只是认出「这里该放什么」，不画假的截图或数据。
import {cn} from '../lib/utils.ts';
import {toneColor, type Tone} from './tone.ts';

export type EmptyArt = 'works' | 'search' | 'community' | 'rundown' | 'behavior' | 'weapon' | 'audio' | 'model' | 'room' | 'enemy' | 'mechanism';

const line = 'var(--ui-line-strong)',
    fine = 'var(--ui-line)';
/** 每幅 120×80，主线用含义色，辅助线用线色。 */
function Art({art, color}: {art: EmptyArt; color: string}) {
    switch (art) {
        case 'works':
            return (
                <>
                    <rect x="30" y="22" width="52" height="40" rx="5" fill="none" stroke={fine} strokeWidth="2" />
                    <rect x="38" y="16" width="52" height="40" rx="5" fill="var(--ui-bg-panel)" stroke={line} strokeWidth="2" />
                    <rect x="46" y="10" width="52" height="40" rx="5" fill="var(--ui-bg-panel)" stroke={color} strokeWidth="2" />
                    <path d="M72 22v16M64 30h16" stroke={color} strokeWidth="2.5" strokeLinecap="round" />
                </>
            );
        case 'search':
            return (
                <>
                    <path d="M14 66h92M14 54h60M14 42h40" stroke={fine} strokeWidth="2" strokeLinecap="round" />
                    <circle cx="72" cy="34" r="16" fill="var(--ui-bg-panel)" stroke={color} strokeWidth="2.5" />
                    <path d="M84 46l12 12" stroke={color} strokeWidth="3" strokeLinecap="round" />
                    <path d="M66 34h12" stroke={line} strokeWidth="2" strokeLinecap="round" />
                </>
            );
        case 'community':
            return (
                <>
                    <path d="M30 52L60 26L90 52M30 52h60" stroke={line} strokeWidth="2" fill="none" />
                    <circle cx="60" cy="26" r="10" fill="var(--ui-bg-panel)" stroke={color} strokeWidth="2.5" />
                    <circle cx="30" cy="52" r="8" fill="var(--ui-bg-panel)" stroke={line} strokeWidth="2" />
                    <circle cx="90" cy="52" r="8" fill="var(--ui-bg-panel)" stroke={line} strokeWidth="2" />
                    <path d="M56 26h8M60 22v8" stroke={color} strokeWidth="2" strokeLinecap="round" />
                </>
            );
        case 'rundown':
            return (
                <>
                    {['A', 'B', 'C', 'D', 'E'].map((tier, index) => (
                        <g key={tier}>
                            <text
                                stroke="none"
                                x="14"
                                y={14 + index * 13}
                                dominantBaseline="central"
                                fill={index ? line : color}
                                style={{font: '600 9px var(--ui-font-mono)'}}
                            >
                                {tier}
                            </text>
                            <path
                                d={`M26 ${14 + index * 13}H${index ? 96 - index * 8 : 104}`}
                                stroke={index ? fine : color}
                                strokeWidth="2"
                                strokeDasharray={index ? '4 5' : undefined}
                                strokeLinecap="round"
                            />
                            {!index &&
                                [40, 62, 84].map(x => (
                                    <rect key={x} x={x - 4} y="10" width="8" height="8" rx="1.5" fill="var(--ui-bg-panel)" stroke={color} strokeWidth="2" />
                                ))}
                        </g>
                    ))}
                </>
            );
        case 'behavior':
            return (
                <>
                    <path d="M38 24C54 24 52 40 68 40M38 56C54 56 52 40 68 40" stroke={line} strokeWidth="2" fill="none" />
                    <rect x="14" y="16" width="24" height="16" rx="3" fill="var(--ui-bg-panel)" stroke={line} strokeWidth="2" />
                    <rect x="14" y="48" width="24" height="16" rx="3" fill="var(--ui-bg-panel)" stroke={line} strokeWidth="2" />
                    <rect x="68" y="30" width="36" height="20" rx="3" fill="var(--ui-bg-panel)" stroke={color} strokeWidth="2.5" />
                    <circle cx="68" cy="40" r="3" fill={color} />
                </>
            );
        case 'weapon':
            return (
                <>
                    <circle cx="60" cy="40" r="22" fill="none" stroke={line} strokeWidth="2" />
                    <circle cx="60" cy="40" r="10" fill="none" stroke={color} strokeWidth="2.5" />
                    <path d="M60 10v14M60 56v14M30 40h14M76 40h14" stroke={color} strokeWidth="2.5" strokeLinecap="round" />
                    <circle cx="60" cy="40" r="2" fill={color} />
                </>
            );
        case 'audio':
            return (
                <>
                    <path d="M14 40h92" stroke={fine} strokeWidth="2" />
                    {[22, 30, 38, 46, 54, 62, 70, 78, 86, 94].map((x, index) => {
                        const h = [8, 18, 28, 14, 34, 22, 30, 12, 20, 6][index]!;
                        return <path key={x} d={`M${x} ${40 - h / 2}v${h}`} stroke={index % 3 ? line : color} strokeWidth="3" strokeLinecap="round" />;
                    })}
                </>
            );
        case 'model':
            return (
                <>
                    <path d="M20 66h80" stroke={fine} strokeWidth="2" strokeLinecap="round" />
                    <path d="M60 12L84 24V50L60 62L36 50V24Z" fill="var(--ui-bg-panel)" stroke={color} strokeWidth="2.5" strokeLinejoin="round" />
                    <path d="M36 24L60 36L84 24M60 36V62" stroke={line} strokeWidth="2" strokeLinejoin="round" />
                </>
            );
        case 'room':
            return (
                <>
                    <path d="M14 66h92" stroke={fine} strokeWidth="2" strokeLinecap="round" />
                    <rect x="22" y="18" width="76" height="48" rx="3" fill="none" stroke={line} strokeWidth="2" />
                    <path d="M48 66V30h24v36" fill="var(--ui-bg-panel)" stroke={color} strokeWidth="2.5" strokeLinejoin="round" />
                    <circle cx="66" cy="49" r="2" fill={color} />
                </>
            );
        case 'enemy':
            return (
                <>
                    <path d="M14 70h92" stroke={fine} strokeWidth="2" strokeLinecap="round" />
                    <path d="M42 30a18 18 0 0 1 36 0v14l-6 6v8H48v-8l-6-6Z" fill="var(--ui-bg-panel)" stroke={color} strokeWidth="2.5" strokeLinejoin="round" />
                    <circle cx="52" cy="36" r="4" fill={color} />
                    <circle cx="68" cy="36" r="4" fill={color} />
                    <path d="M54 58v-4M60 58v-4M66 58v-4" stroke={line} strokeWidth="2" strokeLinecap="round" />
                </>
            );
        case 'mechanism':
            return (
                <>
                    <rect x="16" y="44" width="24" height="20" rx="3" fill="var(--ui-bg-panel)" stroke={line} strokeWidth="2" />
                    <rect x="44" y="44" width="24" height="20" rx="3" fill="var(--ui-bg-panel)" stroke={line} strokeWidth="2" />
                    <rect x="30" y="20" width="24" height="20" rx="3" fill="var(--ui-bg-panel)" stroke={color} strokeWidth="2.5" />
                    <rect x="76" y="20" width="26" height="20" rx="3" fill="var(--ui-bg-panel)" stroke={color} strokeWidth="2.5" strokeDasharray="5 4" />
                    <path d="M72 54h14v-10" stroke={line} strokeWidth="2" strokeLinecap="round" fill="none" />
                </>
            );
    }
}

/** 空状态的插图：放进 shared/ui/empty 的 `icon` 插图位（data-art 让它按自己的尺寸画）。空状态本身只有一个，就是 Empty。 */
export function EmptyIllustration({art, tone, compact = false}: {art: EmptyArt; tone: Tone; compact?: boolean}) {
    return (
        <svg data-art={art} viewBox="0 0 120 80" aria-hidden="true" className={cn('h-auto', compact ? 'w-[96px]' : 'w-[132px]')} fill="none">
            <Art art={art} color={toneColor[tone]} />
        </svg>
    );
}
