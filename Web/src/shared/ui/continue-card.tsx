import * as React from 'react';
import {ArrowRight} from 'lucide-react';
import {t} from '../i18n/i18n.ts';
import {cn} from '../lib/utils.ts';
import {contentArt, projectLook} from '../visual/kinds.ts';
import {EmptyIllustration} from '../visual/empty-state.tsx';
import {IconTile} from '../visual/pieces.tsx';
import {toneColor, toneInk} from '../visual/tone.ts';
import {Button} from './button.tsx';
import {FieldHelp} from './field-help.tsx';
import {Lamp} from './status-badge.tsx';
import {relativeTime, useLocaleTag} from './work-card.tsx';

// 继续卡（规范 C33）：首页和六个工坊着陆页「继续上次」那一块，全站只有这一种。
// 底：作品自己的截图放大、虚化后铺满整张卡（没有截图就用调用方给的真实游戏画面），上面一层类别色光晕、一层点阵和顶边一道细光，
// 所以哪怕没有任何图，卡也不是一块空灰。前景：左边是装裱好的作品截图（没有就用种类插画），右边是种类、名字、问题灯、多久前改过
// 和唯一的主按钮「继续」；`actions` 接在它后面，`aside` 放在最右（窄屏落到下面）。作品打不开时没有「继续」，那里写「打不开」。

export interface ContinueCardProps {
    name: string;
    /** 作品种类（rundown、enemy……），决定图标与颜色。 */
    kind: string;
    kindLabel: string;
    /** 打开作品：链接或回调，二选一。 */
    href?: string;
    onOpen?: () => void;
    /** 作品自己的截图地址。 */
    capture?: string | null;
    /** 调用方自己画好的图（着陆页作品卡的图），优先于 capture。 */
    media?: React.ReactNode;
    /** 铺在底上的真实游戏画面；默认是 gameBackdrop。 */
    backdrop?: string | null;
    updatedAt?: number;
    /** 检查出的问题数；还没检查过就不给。 */
    problems?: number;
    /** 作品打不开的原因（由它所在工坊的读取判定）：给了就不出现「继续」，换成「打不开」和放原因的 info 图标。 */
    unreadable?: string | null;
    /** 接在「继续」后面的次要按钮。 */
    actions?: React.ReactNode;
    /** 最右边的一块真实内容（首页放最近那份 Rundown）。 */
    aside?: React.ReactNode;
    className?: string;
}

/** 没有截图时铺在底上的原版画面（Mining portal HA 01 房间的缩略图）：全站继续卡和首页空状态共用。 */
export const gameBackdrop = '/assets/thumbnails/maps/eaa54fa793ed30f864ecf2edee8067ac165ac5af200477f780b30b4039a0ecd8-dd82e501f81c.webp';

function useImage(src: string | null | undefined) {
    const [broken, setBroken] = React.useState<string | null>(null);
    return {src: src && broken !== src ? src : null, fail: () => setBroken(src ?? null)};
}

export function ContinueCard({
    name,
    kind,
    kindLabel,
    href,
    onOpen,
    capture,
    media,
    backdrop = gameBackdrop,
    updatedAt,
    problems,
    unreadable,
    actions,
    aside,
    className
}: ContinueCardProps) {
    const look = projectLook(kind),
        locale = useLocaleTag();
    const title = name || t('sharedUi.work.untitled');
    const shot = useImage(capture),
        scene = useImage(backdrop);
    const picture =
        media ??
        (shot.src ? (
            <img src={shot.src} alt="" width={384} height={240} decoding="async" onError={shot.fail} className="size-full object-cover" />
        ) : (
            <span data-preview="placeholder" className="grid size-full place-items-center bg-hue-current-soft">
                <EmptyIllustration compact art={contentArt(kind)} tone={look.tone} />
            </span>
        ));
    // 底图两层：最下面是真实游戏画面，上面是作品自己的图（截图，或调用方画的图里真有 <img> 时）；作品的图没有就只看到游戏画面。
    const own = shot.src ? <img src={shot.src} alt="" decoding="async" className="size-full object-cover" /> : media;
    return (
        <section
            data-slot="continue-card"
            data-kind={kind}
            data-unreadable={unreadable ? '' : undefined}
            aria-label={t('sharedUi.continue.label')}
            data-hue={look.tone}
            style={{'--kind': toneColor[look.tone]} as React.CSSProperties}
            className={cn(
                'relative isolate min-w-0 overflow-hidden rounded-overlay border border-line bg-panel shadow-e2 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-500',
                className
            )}
        >
            <span aria-hidden="true" data-slot="continue-backdrop" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
                <span className="absolute inset-y-0 right-0 w-[80%] overflow-hidden [mask-image:linear-gradient(to_left,black_35%,transparent_95%)] max-sm:inset-x-0 max-sm:w-full max-sm:[mask-image:linear-gradient(to_top,black_20%,transparent_90%)]">
                    {scene.src && (
                        <img
                            src={scene.src}
                            alt=""
                            decoding="async"
                            onError={scene.fail}
                            className="absolute inset-0 size-full object-cover opacity-90 mix-blend-screen contrast-125 grayscale-[.25] in-[[data-theme=light]]:opacity-60 in-[[data-theme=light]]:mix-blend-multiply in-[[data-theme=light]]:brightness-125"
                        />
                    )}
                    {own && (
                        <span className="absolute -inset-6 bg-panel opacity-80 blur-sm saturate-125 not-has-[img]:hidden [&_[data-preview-failure]]:hidden [&_[data-preview=placeholder]]:hidden [&_img]:size-full [&_img]:object-cover [&>*]:size-full">
                            {own}
                        </span>
                    )}
                </span>
                <span className="absolute inset-0 bg-[radial-gradient(80%_140%_at_100%_0%,color-mix(in_oklab,var(--kind)_32%,transparent),transparent_60%),linear-gradient(100deg,var(--ui-bg-panel)_20%,color-mix(in_oklab,var(--ui-bg-panel)_50%,transparent)_55%,transparent_90%)]" />
                <span className="absolute inset-0 opacity-50 [background-image:radial-gradient(var(--ui-line-strong)_1px,transparent_1.5px)] [background-size:16px_16px] [mask-image:linear-gradient(100deg,transparent_20%,black_70%)]" />
                <span className="absolute inset-x-0 top-0 h-px bg-[linear-gradient(90deg,transparent,var(--kind)_40%,transparent)] shadow-[0_0_16px_var(--kind)]" />
            </span>
            <div className={cn('grid min-h-64 min-w-0 items-center gap-6 p-5 sm:min-h-72 sm:p-8', aside ? 'xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]' : '')}>
                <div className="grid min-w-0 items-center gap-6 sm:grid-cols-[auto_minmax(0,1fr)]">
                    <div
                        className={cn(
                            'aspect-[16/10] min-w-0 overflow-hidden rounded-control has-[[data-preview=placeholder]]:hidden sm:w-60 max-sm:aspect-[16/7] border border-line bg-stage shadow-e2 ring-1 ring-[color-mix(in_oklab,var(--kind)_35%,transparent)] [&_[data-preview=placeholder]]:text-inherit',
                            toneInk[look.tone]
                        )}
                    >
                        {picture}
                    </div>
                    <div className="grid min-w-0 content-center gap-3">
                        <span className="flex min-w-0 items-center gap-2 text-ui-sm text-fg-2">
                            <IconTile icon={look.icon} tone={look.tone} size="sm" />
                            {kindLabel}
                            <span aria-hidden="true" className="h-px min-w-6 flex-1 bg-[linear-gradient(90deg,var(--kind),transparent)] opacity-60" />
                        </span>
                        <h2 className="m-0 min-w-0 max-w-[36rem] text-title text-fg-1 [overflow-wrap:anywhere] sm:text-display sm:leading-tight" title={title}>
                            {title}
                        </h2>
                        <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-ui-sm text-fg-3">
                            {problems != null && (
                                <span className="inline-flex items-center gap-1.5">
                                    <Lamp tone={problems ? 'warn' : 'ok'} />
                                    {problems ? t('sharedUi.check.problems', {count: problems}) : t('sharedUi.check.ok')}
                                </span>
                            )}
                            {updatedAt != null && (
                                <time dateTime={new Date(updatedAt).toISOString()} title={new Date(updatedAt).toLocaleString(locale)} className="tabular-nums">
                                    {t('sharedUi.continue.edited', {time: relativeTime(updatedAt, Date.now(), locale)})}
                                </time>
                            )}
                        </span>
                        <div className="flex flex-wrap gap-2 pt-1">
                            {unreadable ? (
                                <span
                                    data-continue-state="unreadable"
                                    className="inline-flex h-10 items-center gap-2 rounded-control border border-danger/40 bg-danger-soft pr-1.5 pl-3 text-ui font-medium text-danger-ink"
                                >
                                    <Lamp tone="danger" />
                                    {t('sharedUi.continue.unsupported')}
                                    <FieldHelp
                                        text={
                                            <>
                                                <span className="block">{unreadable}</span>
                                                <span className="mt-1 block">{t('sharedUi.continue.unreadableHint')}</span>
                                            </>
                                        }
                                        label={t('sharedUi.help.label')}
                                    />
                                </span>
                            ) : (
                                <Button
                                    size="lg"
                                    data-action="continue-work"
                                    nativeButton={!href}
                                    render={href ? <a href={href} /> : undefined}
                                    onClick={onOpen}
                                >
                                    {t('sharedUi.continue.open')}
                                    <ArrowRight />
                                </Button>
                            )}
                            {actions}
                        </div>
                    </div>
                </div>
                {aside && <div className="min-w-0">{aside}</div>}
            </div>
        </section>
    );
}
