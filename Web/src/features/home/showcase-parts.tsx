import {useEffect, useRef, useState, useSyncExternalStore, type ReactNode} from 'react';
import {Link} from '@tanstack/react-router';
import {ArrowRight, Pause, Play} from 'lucide-react';
import type {AudioClip} from '../../forge/api-contract.ts';
import type {PagePath} from '../../forge/page-routes.ts';
import {formatSeconds} from '../../shared/i18n/format.ts';
import {localized, t} from '../../shared/i18n/i18n.ts';
import {cn} from '../../shared/lib/utils.ts';
import {contentLooks, type Look} from '../../shared/visual/kinds.ts';
import {toneInk} from '../../shared/visual/tone.ts';
import {audioSource} from '../audio/audio-data.ts';
import {audioPlayback} from '../audio/audio-playback.ts';
import {useWaveform, Waveform} from '../audio/audio-waveform.tsx';
import {installApps} from '../install/install-model.ts';
import type {ShowcaseLevel} from './home-showcase.ts';

// 网站首页用的几样东西：区块标题、关卡方块图、能直接听的声音行、社区等次要入口。

export const homeFocus = 'outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-accent';

/** 区块标题就是进去的入口：图标、名字、数量，右端一个箭头。 */
export function PlaceTitle({look, title, meta, to}: {look: Look; title: string; meta?: ReactNode; to: PagePath}) {
    const Icon = look.icon;
    return (
        <h2 className="m-0 px-2 text-section">
            <Link to={to} className={cn('group/title flex min-w-0 items-center gap-3 rounded-control text-inherit no-underline', homeFocus)}>
                <Icon aria-hidden="true" className={cn('size-6 shrink-0', toneInk[look.tone])} />
                <span className="shrink-0">{title}</span>
                {meta && <span className="min-w-0 truncate font-mono text-ui-sm font-normal text-fg-3 tabular-nums">{meta}</span>}
                <ArrowRight
                    aria-hidden="true"
                    className="ml-auto size-5 shrink-0 text-fg-3 transition-[color,translate] duration-(--ui-dur-fast) ease-standard group-hover/title:translate-x-1 group-hover/title:text-accent-ink"
                />
            </Link>
        </h2>
    );
}

const layerFill = ['fill-fg-3', 'fill-objective-secondary', 'fill-objective-overload'] as const;
/** 一关的区域方块图：和攻略图同一份坐标，主要目标的区域是中性色，次要、附加用各自的层色。 */
export function LevelPlan({level, className}: {level: ShowcaseLevel; className?: string}) {
    const left = Math.min(...level.zones.map(([x, , w]) => x - w / 2)),
        right = Math.max(...level.zones.map(([x, , w]) => x + w / 2)),
        top = Math.min(...level.zones.map(([, y, , h]) => -y - h / 2)),
        bottom = Math.max(...level.zones.map(([, y, , h]) => -y + h / 2));
    // 缩到几十像素时，太细的走廊也留得住。
    const thin = Math.max(right - left, bottom - top) / 20;
    return (
        <svg
            aria-hidden="true"
            viewBox={`${left} ${top} ${right - left} ${bottom - top}`}
            className={cn('stroke-panel [stroke-width:.6px] [&_rect]:[vector-effect:non-scaling-stroke]', className)}
        >
            {level.zones.map(([x, y, w, h, layer], index) => {
                const width = Math.max(w, thin),
                    height = Math.max(h, thin);
                return <rect key={index} x={x - width / 2} y={-y - height / 2} width={width} height={height} className={layerFill[layer]} />;
            })}
        </svg>
    );
}

/** 滚到附近、页面也闲下来以后才变成 true：波形要下载声音才画得出来，不和首屏抢。 */
function useNear() {
    const ref = useRef<HTMLLIElement>(null),
        [near, setNear] = useState(false);
    useEffect(() => {
        if (near || !ref.current) return;
        const observer = new IntersectionObserver(entries => {
            if (!entries.some(entry => entry.isIntersecting)) return;
            observer.disconnect();
            if ('requestIdleCallback' in window) requestIdleCallback(() => setNear(true), {timeout: 3000});
            else setTimeout(() => setNear(true), 500);
        });
        observer.observe(ref.current);
        return () => observer.disconnect();
    }, [near]);
    return [ref, near] as const;
}

/** 一条能直接听的声音：整行就是播放键，后面是它真实的波形和时长。 */
export function SoundRow({name, clip}: {name: string; clip: AudioClip}) {
    const playback = audioPlayback(),
        list = useSyncExternalStore(playback.subscribe, playback.getListSnapshot),
        current = list.clip?.id === clip.id,
        progress = useSyncExternalStore(playback.subscribe, () => {
            const {time, duration} = playback.getSnapshot();
            return current && duration ? time / duration : 0;
        });
    const playing = current && list.playing;
    const [ref, near] = useNear(),
        peaks = useWaveform(near ? audioSource(clip) : null);
    return (
        <li ref={ref} className="flex min-w-0">
            <button
                type="button"
                aria-pressed={playing}
                aria-label={t(playing ? 'projects.siteHome.pause' : 'projects.siteHome.play', {name})}
                onClick={() => (current ? playback.toggle() : void playback.playClip(clip))}
                className={cn(
                    'group/sound grid min-h-14 min-w-0 flex-1 cursor-pointer grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-x-3 rounded-control border-0 bg-transparent px-2 py-1.5 text-left text-fg-1 transition-colors duration-(--ui-dur-fast) ease-standard hover:bg-hover active:bg-raised',
                    homeFocus
                )}
            >
                <span
                    className={cn(
                        'grid size-8 place-items-center rounded-full border transition-colors duration-(--ui-dur-fast) ease-standard [&_svg]:size-4',
                        current ? 'border-accent bg-accent-soft text-accent-soft-ink' : 'border-line-strong text-fg-2 group-hover/sound:text-fg-1'
                    )}
                >
                    {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" className="translate-x-px" />}
                </span>
                <span className="flex min-w-0 flex-col gap-0.5 self-stretch">
                    <span className="truncate text-ui">{name}</span>
                    <span className="block max-h-16 min-h-6 flex-1 basis-6">
                        {peaks && <Waveform peaks={peaks} progress={progress} className="block size-full" />}
                    </span>
                </span>
                <span className="min-w-14 text-right font-mono text-ui-sm text-fg-3 tabular-nums">{formatSeconds(clip.duration)}</span>
            </button>
        </li>
    );
}
/** 离开首页就停下正在放的声音。 */
export function useStopOnLeave() {
    useEffect(() => () => audioPlayback().pause(), []);
}

const morePlaces = [
    {id: 'community', path: '/community', look: contentLooks.community},
    {id: 'lounge', path: '/lounge', look: contentLooks.lounge},
    {id: 'tools', path: '/tools', look: contentLooks.tools}
] as const;
/** 次一级的去处：社区、休息室、工具箱一排，右边是两个桌面程序，点了去安装页。 */
export function MorePlaces() {
    return (
        <nav
            aria-label={t('projects.siteHome.more')}
            className="grid grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,1.6fr)] divide-x divide-line overflow-hidden rounded-overlay border border-line bg-panel max-[900px]:grid-cols-3 max-[900px]:divide-x-0 max-[560px]:grid-cols-1"
        >
            {morePlaces.map(({id, path, look: {icon: Icon, tone}}) => (
                <Link
                    key={id}
                    to={path}
                    className={cn(
                        'flex min-h-16 min-w-0 items-center gap-3 px-5 text-ui font-medium text-fg-1 no-underline transition-colors duration-(--ui-dur-fast) ease-standard hover:bg-hover active:bg-raised max-[560px]:min-h-14',
                        homeFocus
                    )}
                >
                    <Icon aria-hidden="true" className={cn('size-5 shrink-0', toneInk[tone])} />
                    <span className="truncate">{t('site.' + id)}</span>
                </Link>
            ))}
            <Link
                to="/install"
                className={cn(
                    'flex min-h-16 min-w-0 items-center gap-3 px-5 text-ui font-medium text-fg-1 no-underline transition-colors duration-(--ui-dur-fast) ease-standard hover:bg-hover active:bg-raised max-[900px]:col-span-full max-[900px]:border-t max-[900px]:border-line',
                    homeFocus
                )}
            >
                <span className="flex shrink-0 gap-1.5">
                    {installApps.map(app => (
                        <img key={app.id} src={app.icon} alt="" width={28} height={28} loading="lazy" className="size-7 object-contain" />
                    ))}
                </span>
                <span className="min-w-0 truncate">{t('projects.siteHome.apps')}</span>
                <ArrowRight aria-hidden="true" className="ml-auto size-4 shrink-0 text-fg-3" />
            </Link>
        </nav>
    );
}

export const showcaseName = (item: {zh: string; en: string}) => localized(item);
/** 武器只写是哪一类（目录里的名字是「型号 · 类型」）。 */
export const weaponType = (item: {zh: string; en: string}) => localized(item).split(' · ').at(-1)!;
