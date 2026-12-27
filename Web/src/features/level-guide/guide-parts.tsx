import {objectLabel} from '../../shared/level-guide/guide-parts.tsx';
export {objectLabel};
import type {CSSProperties, ReactNode} from 'react';
import {Link} from '@tanstack/react-router';
import {ImageOff, Maximize2, XIcon} from 'lucide-react';
import {t} from '../../shared/i18n/i18n.ts';
import {Badge} from '../../shared/ui/badge.tsx';
import {IconButton} from '../../shared/ui/button.tsx';
import {Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger} from '../../shared/ui/dialog.tsx';
import type {PublicEntryLink, PublicShot} from '../../forge/level-guide/guide-public.ts';
import type {GuideDifficulty} from '../../forge/level-guide/guide-source.ts';
import {cn} from '../../shared/lib/utils.ts';
import {IconTile} from '../../shared/visual/pieces.tsx';
import type {Look} from '../../shared/visual/kinds.ts';
import {pick} from '../../shared/level-guide/guide-data.ts';

// 攻略页各处共用的小件：段落外壳、待补、图片、条目链接、关卡对象的叫法。

// 以正文字号计，最多约 50 个全角汉字；正文与图片共用外层内容栏的宽度。
export const guideContentWidth = 'w-full min-w-0 max-w-[50em]';
// 段落自带可读宽度上限（与 guideContentWidth 同一档）：放进铺满内容区的关卡页时也不会一行拉满。
export const paragraph = 'm-0 mb-4 w-full max-w-[50em] leading-[1.75] text-fg-1';
export const textLink = 'text-accent-ink underline-offset-4 hover:underline';

/** 一段的外壳：图标方块、标题与内容。id 用作页内锚点。 */
export function GuideSection({id, title, look, children}: {id: string; title: string; look?: Look; children: ReactNode}) {
    return (
        <section
            id={id}
            tabIndex={-1}
            className="mt-10 scroll-mt-6 border-t border-line pt-8 outline-none first-of-type:mt-0 first-of-type:border-t-0 first-of-type:pt-0"
        >
            <h2 className="m-0 mb-5 flex items-center gap-3 text-heading text-fg-1">
                {look && <IconTile icon={look.icon} tone={look.tone} />}
                <span className="min-w-0">{title}</span>
            </h2>
            {children}
        </section>
    );
}

/** 抬头角上的线稿：几个区域方块由门线连起来，像一张攻略图的局部；用本页的含义色，只是点缀，不接收指针。 */
function GuideAccent({tone, className}: {tone: Tone; className?: string}) {
    const color = toneColor[tone];
    return (
        <svg aria-hidden="true" viewBox="0 0 220 120" fill="none" className={cn('pointer-events-none absolute', className)}>
            <g stroke={color} strokeWidth="1.5" strokeLinejoin="round">
                <path d="M54 60h34M128 60h28M108 74v22" strokeDasharray="4 4" opacity=".55" />
                <rect x="12" y="38" width="42" height="44" rx="4" opacity=".55" />
                <rect x="88" y="30" width="40" height="44" rx="4" opacity=".8" />
                <rect x="156" y="42" width="52" height="36" rx="4" opacity=".45" />
                <rect x="90" y="96" width="36" height="20" rx="4" opacity=".35" />
            </g>
            <g fill={color}>
                <circle cx="71" cy="60" r="3" />
                <circle cx="142" cy="60" r="3" opacity=".7" />
                <circle cx="108" cy="52" r="5" opacity=".9" />
            </g>
        </svg>
    );
}

/** 攻略各页的抬头：本页含义色的线稿图标与标题；children 放关卡摘要与入口。
 *  页名「关卡攻略」只在站壳顶栏（全页唯一的 h1），这里是 h2。 */
export function GuideHeader({
    look,
    eyebrow,
    title,
    children,
    className
}: {
    look: Look;
    eyebrow?: ReactNode;
    title: ReactNode;
    children?: ReactNode;
    className?: string;
}) {
    return (
        <header className={cn('guide-page-header', className)} style={{'--guide-category': toneColor[look.tone]} as CSSProperties}>
            <GuideAccent tone={look.tone} className="guide-page-accent" />
            <div className="guide-page-heading">
                <look.icon aria-hidden="true" className="guide-page-symbol" />
                <div className="grid min-w-0 flex-1 gap-2">
                    <h2 className="m-0 text-display text-balance text-fg-1">{title}</h2>
                    {eyebrow && <p className="m-0 flex flex-wrap items-center gap-2 text-ui-sm text-fg-3">{eyebrow}</p>}
                </div>
            </div>
            {children && <div className="relative mt-5 grid gap-4">{children}</div>}
        </header>
    );
}

import {toneColor, toneFill, toneInk, toneSoft, type ObjectiveTone, type TierTone, type Tone} from '../../shared/visual/tone.ts';
export {toneEdge, toneInk, toneSoft} from '../../shared/visual/tone.ts';

/** 一项数值：标签在上，等宽数值在下。不画比例条——没有写明的标尺，条长对读者没有意义（DESIGN.md「条只给有标尺的量」）。 */
export function StatValue({label, value}: {label: ReactNode; value: ReactNode}) {
    return (
        <div className="grid min-w-0 gap-0.5">
            <dt className="truncate text-ui-sm text-fg-3">{label}</dt>
            <dd className="m-0 font-mono text-ui text-fg-1 tabular-nums">{value}</dd>
        </div>
    );
}

/** 关卡等级 A–E 在难度色阶上的位置：A 最轻、E 最重。 */
export const tierTone = (tier: string): TierTone => (['A', 'B', 'C', 'D', 'E'].includes(tier) ? 'tier-' + (tier.charCodeAt(0) - 64) : 'tier-1') as TierTone;
export const guideTiers = ['A', 'B', 'C', 'D', 'E'] as const;
export type GuideTier = (typeof guideTiers)[number];
/** 难度刻度：五格里点亮到本等级，每格是难度色阶上对应的一档（A 最轻、E 最重）。 */
export function TierGauge({tier, className}: {tier: GuideTier; className?: string}) {
    const level = guideTiers.indexOf(tier);
    return (
        <span aria-hidden="true" className={cn('flex h-1.5 w-11 gap-[3px]', className)}>
            {guideTiers.map((value, index) => (
                <span key={value} className={cn('min-w-0 flex-1 rounded-[1px]', index <= level ? toneFill[tierTone(value)] : 'bg-line')} />
            ))}
        </span>
    );
}
/** 任务层的颜色：和攻略图的层色、图例一致（ui.css --ui-z-*）。 */
export const layerTone: Record<string, ObjectiveTone> = {main: 'objective-main', secondary: 'objective-secondary', third: 'objective-overload'};

/** 条目难度：入门、中期、高阶取难度色阶的轻、中、重三档，徽章与分布图共用。 */
const difficultyTone: Record<GuideDifficulty, TierTone> = {beginner: 'tier-1', intermediate: 'tier-3', advanced: 'tier-5'};
export function DifficultyBadge({difficulty}: {difficulty: GuideDifficulty}) {
    const tone = difficultyTone[difficulty];
    return (
        <Badge variant="neutral" size="md" className={cn('border-transparent', toneSoft[tone], toneInk[tone])}>
            {t('levelGuide.difficulty.' + difficulty)}
        </Badge>
    );
}

/** 编号框的说明，按编号列出；编号圆点用和截图上编号框一样的琥珀色，
 *  两边一眼对得上，不随主题变。 */
function CalloutList({callouts}: {callouts: PublicShot['callouts']}) {
    return (
        <ol aria-label={t('levelGuide.calloutsLabel')} className="m-0 grid list-none gap-1.5 p-0">
            {callouts.map(callout => (
                <li key={callout.n} className="flex items-start gap-2 text-ui-sm text-fg-2">
                    <span
                        aria-hidden="true"
                        className="mt-px inline-flex size-[18px] shrink-0 items-center justify-center rounded-full bg-[#f2b33d] font-mono text-label text-[#141414] tabular-nums"
                    >
                        {callout.n}
                    </span>
                    <span>
                        <span className="sr-only">{callout.n}. </span>
                        {pick(callout)}
                    </span>
                </li>
            ))}
        </ol>
    );
}

/** 一张攻略图片：不超过正文栏宽度，高度封顶，竖图和大图都按原始比例缩到同一视觉尺度，贴边的编号框不会被裁掉；点开后在全屏遮罩里按原始分辨率、
 *  以不超出窗口为限显示，编号框画在图上，随图一起放大。没有图片的条目不显示图片栏。 */
function ShotFigure({shot}: {shot: PublicShot}) {
    if (!shot.src) return null;
    const caption = shot.kind === 'render' ? t('levelGuide.shotModelIllustration') + ' · ' + pick(shot.caption) : pick(shot.caption);
    return (
        <figure data-guide-shot={shot.id} className="m-0 flex w-full flex-col gap-2">
            <Dialog>
                <DialogTrigger
                    aria-label={t('levelGuide.shotEnlarge', {caption})}
                    className="group relative flex w-full cursor-zoom-in items-center justify-center overflow-hidden rounded-control border border-line bg-stage p-0 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                    <img src={shot.src} alt={caption} loading="lazy" className="block h-auto max-h-[min(56vh,460px)] w-auto max-w-full" />
                    <span
                        aria-hidden="true"
                        className="absolute top-2 right-2 inline-flex size-8 items-center justify-center rounded-control bg-black/60 text-white opacity-0 transition-opacity duration-(--ui-dur-fast) group-hover:opacity-100 group-focus-visible:opacity-100"
                    >
                        <Maximize2 className="size-4" />
                    </span>
                </DialogTrigger>
                {/* 横向用左右贴边加自动外边距居中，收缩宽度才按整个窗口算（left-1/2 会把可用宽度砍掉一半）。 */}
                <DialogContent size="xl" showCloseButton={false} data-guide-shot-viewer={shot.id} className="flex flex-col gap-3 overflow-y-auto p-3">
                    <div className="flex items-start justify-between gap-3 [contain:inline-size]">
                        <DialogTitle className="min-w-0 pt-1 text-ui text-fg-1">{caption}</DialogTitle>
                        <DialogClose render={<IconButton size="icon-sm" label={t('common.action.close')} icon={<XIcon />} className="shrink-0" />} />
                    </div>
                    <img src={shot.src} alt={caption} className="mx-auto block h-auto max-h-[calc(100dvh-11rem)] w-auto max-w-full rounded-control" />
                    {shot.callouts.length > 0 && (
                        <div className="[contain:inline-size]">
                            <CalloutList callouts={shot.callouts} />
                        </div>
                    )}
                </DialogContent>
            </Dialog>
            <figcaption className="text-ui-sm text-fg-2">{caption}</figcaption>
            {shot.callouts.length > 0 && <CalloutList callouts={shot.callouts} />}
        </figure>
    );
}
export function ShotGrid({shots}: {shots: readonly PublicShot[]}) {
    const available = shots.filter(shot => shot.src);
    if (!available.length) return null;
    return (
        <div className={cn('mb-5 grid gap-6', available.length > 1 && 'min-[900px]:grid-cols-2')}>
            {available.map(shot => (
                <ShotFigure key={shot.id} shot={shot} />
            ))}
        </div>
    );
}

/** 模型库同一件东西的缩略图（模型库统一出方图）：所有列表里一样大，按原比例完整显示；没有图时写明暂无，不拿别的图代替。 */
const thumbSize = {
    row: 'w-full aspect-square',
    card: 'w-full aspect-square',
    small: 'w-12 aspect-square',
    tool: 'w-14 aspect-square',
    mini: 'w-9 aspect-square',
    hero: 'w-36 aspect-square max-[600px]:w-20 [&_img]:brightness-[1.45] [&_img]:contrast-[1.05] [&_img]:saturate-[1.15]'
} as const;
export function Thumb({src, alt, size = 'row'}: {src: string | null; alt: string; size?: keyof typeof thumbSize}) {
    return (
        <span className={cn('flex shrink-0 items-center justify-center overflow-hidden rounded-control border border-line bg-stage', thumbSize[size])}>
            {src ? (
                <img src={src} alt={alt} loading="lazy" decoding="async" className="block size-full object-contain" />
            ) : (
                <>
                    <ImageOff aria-hidden="true" className="size-4 text-fg-3" />
                    <span className="sr-only">{t('levelGuide.thumbnailMissing')}</span>
                </>
            )}
        </span>
    );
}

/** 链接到机制条目：模块页上的那一条。 */
export function EntryLinks({entries}: {entries: readonly PublicEntryLink[]}) {
    if (!entries.length) return null;
    return (
        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-ui-sm">
            {entries.map(entry => (
                <Link key={entry.id} to="/level-guides" search={{module: entry.module}} hash={entry.id} className={textLink}>
                    {pick(entry.title)}
                </Link>
            ))}
        </div>
    );
}

/** 页头后的换行目录；正文保留完整阅读宽度，不挤进窄栏。 */
export function SectionNav({items, className}: {items: readonly {id: string; title: string}[]; className?: string}) {
    return (
        <nav aria-label={t('levelGuide.sectionNav')} className={cn('guide-page-outline min-w-0', className)}>
            <ol className="m-0 flex list-none gap-1.5 p-0">
                {items.map(item => (
                    <li key={item.id} className="shrink-0">
                        <a
                            href={'#' + item.id}
                            data-native-navigation=""
                            className="flex items-center gap-2 rounded-control px-2 py-1 text-ui text-fg-2 no-underline hover:bg-hover hover:text-fg-1 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                        >
                            {item.title}
                        </a>
                    </li>
                ))}
            </ol>
        </nav>
    );
}
