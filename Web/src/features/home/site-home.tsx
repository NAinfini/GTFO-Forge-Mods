import {lazy, Suspense, useEffect, useRef, useState} from 'react';
import {Link, useNavigate, useRouterState} from '@tanstack/react-router';
import {formatNumber} from '../../shared/i18n/format.ts';
import {getLanguage, readyLanguage, t} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {cn} from '../../shared/lib/utils.ts';
import {LoadingRows} from '../../shared/ui/loading-state.tsx';
import {SearchInput} from '../../shared/ui/search-input.tsx';
import {contentLooks} from '../../shared/visual/kinds.ts';
import {homeShowcase, type ShowcaseLevel, type ShowcaseModel} from './home-showcase.ts';
import {homeFocus, LevelPlan, MorePlaces, PlaceTitle, showcaseName, SoundRow, useStopOnLeave, weaponType} from './showcase-parts.tsx';

// 网站的首页：中间一个大搜索框，同时找模型、声音和关卡；没输入时三栏各摆几样常看的，最下面是社区、休息室、工具箱和两个桌面程序。
// 六个编辑器的旧地址都转到这里（routes/__root.tsx）。
// 整份模型目录和声音目录在点进搜索框以后才读。

const loadResults = async () => {
    // 声音的名字和模型的分类名是另外两份文案，搜索要用，一起取。
    const copy = readyLanguage(getLanguage(), ['audioName', 'review']);
    const module = await import('./site-home-results.tsx');
    await copy;
    return {default: module.SiteHomeResults};
};
const SiteHomeResults = lazy(loadResults);

/** 搜索词跟着地址走（`/?q=坦克`）：从结果点进去再返回时还在，点「首页」回到没搜的样子。 */
function useQueryInAddress() {
    const navigate = useNavigate(),
        address = useRouterState({select: state => String((state.location.search as Record<string, unknown>).q ?? '')});
    const [query, setQuery] = useState(address),
        written = useRef(address);
    // 地址不是这里改的（后退、点了首页）：以地址为准。
    useEffect(() => {
        if (address === written.current) return;
        written.current = address;
        setQuery(address);
    }, [address]);
    const change = (value: string) => {
        setQuery(value);
        written.current = value.trim();
        void navigate({to: '/', search: written.current ? {q: written.current} : {}, replace: true, resetScroll: false});
    };
    return [query, change] as const;
}

export function ModelTile({model, name = showcaseName(model)}: {model: ShowcaseModel; name?: string}) {
    return (
        <li className="min-w-0">
            <Link
                to="/models/$modelId"
                params={{modelId: model.id}}
                className={cn(
                    'group/tile relative block overflow-hidden rounded-control bg-stage-3d no-underline ring-1 ring-line transition-shadow duration-(--ui-dur-fast) ring-inset hover:ring-line-strong',
                    homeFocus
                )}
            >
                <img
                    src={model.image}
                    alt=""
                    width={320}
                    height={320}
                    loading="lazy"
                    decoding="async"
                    className="block aspect-square h-auto w-full scale-125 object-cover transition-[scale] duration-(--ui-dur-panel) ease-standard group-hover/tile:scale-135"
                />
                <span className="absolute inset-x-0 bottom-0 truncate bg-linear-to-t from-black/70 to-transparent px-2 pt-5 pb-1.5 text-center text-ui-sm text-white">
                    {name}
                </span>
            </Link>
        </li>
    );
}
export function LevelTile({level}: {level: ShowcaseLevel}) {
    return (
        <li className="min-w-0">
            <Link
                to="/level-guides"
                search={{level: level.code}}
                className={cn(
                    'group/level grid grid-cols-[2.5rem_minmax(0,1fr)] items-center gap-3 rounded-control px-2 py-1.5 text-fg-1 no-underline transition-colors duration-(--ui-dur-fast) ease-standard hover:bg-hover active:bg-raised',
                    homeFocus
                )}
            >
                <LevelPlan level={level} className="h-10 w-full group-hover/level:[&_rect]:fill-accent" />
                <span className="grid min-w-0">
                    <strong className="font-mono text-ui font-semibold">{level.code}</strong>
                    <span className="truncate text-ui-sm text-fg-3">{level.name}</span>
                </span>
            </Link>
        </li>
    );
}
export const homeColumns = 'grid grid-cols-3 gap-4 max-[1000px]:grid-cols-1';
export const homeColumn = 'min-w-0 content-start rounded-overlay border border-line bg-panel px-4 py-5 max-[760px]:px-3';

export function SiteHome() {
    useLanguage();
    const [query, setQuery] = useQueryInAddress();
    useStopOnLeave();
    const {counts, enemies, weapons, sounds, levels} = homeShowcase;
    const backdrop = levels.reduce((widest, level) => (level.zones.length > widest.zones.length ? level : widest));
    const suggestions = [...enemies.slice(2, 4).map(showcaseName), showcaseName(sounds[2]!), levels[9]!.code, weaponType(weapons[0]!)];
    return (
        <main data-slot="site-home" className="mx-auto grid w-full max-w-[1320px] content-start gap-4 px-6 py-6 max-[760px]:px-4 max-[760px]:py-4">
            <section className="relative isolate grid justify-items-center gap-4 overflow-hidden rounded-overlay border border-line bg-panel px-6 py-14 max-[760px]:px-4 max-[760px]:py-8">
                <LevelPlan
                    level={backdrop}
                    className="pointer-events-none absolute top-1/2 left-1/2 -z-10 h-[260%] w-[120%] -translate-1/2 rotate-90 opacity-8"
                />
                <h2 className="m-0 text-center text-display text-fg-1 max-[760px]:text-title">{t('projects.siteHome.find')}</h2>
                <SearchInput
                    value={query}
                    onValueChange={setQuery}
                    onFocus={() => void loadResults()}
                    label={t('projects.siteHome.find')}
                    clearLabel={t('projects.siteHome.clear')}
                    placeholder={t('projects.siteHome.findPlaceholder')}
                    shortcutKey="/"
                    className="h-12 max-w-2xl text-doc"
                />
                <div className="flex flex-wrap justify-center gap-2">
                    {suggestions.map(word => (
                        <button
                            key={word}
                            type="button"
                            onClick={() => setQuery(word)}
                            className={cn(
                                'h-8 cursor-pointer rounded-full border border-line bg-raised px-3 text-ui-sm text-fg-2 transition-colors duration-(--ui-dur-fast) hover:border-line-strong hover:text-fg-1 active:bg-hover pointer-coarse:h-touch',
                                homeFocus
                            )}
                        >
                            {word}
                        </button>
                    ))}
                </div>
            </section>
            {query.trim() ? (
                <Suspense fallback={<LoadingRows label={t('projects.siteHome.finding')} count={6} />}>
                    <SiteHomeResults query={query.trim()} />
                </Suspense>
            ) : (
                <div className={homeColumns}>
                    <section className={homeColumn}>
                        <PlaceTitle
                            look={contentLooks.model}
                            title={t('site.library')}
                            meta={t('projects.siteHome.modelCount', {count: counts.models, total: formatNumber(counts.models)})}
                            to="/models"
                        />
                        <ul className="m-0 mt-3 grid list-none grid-cols-3 gap-2 p-0">
                            {enemies.map(model => (
                                <ModelTile key={model.id} model={model} />
                            ))}
                            {weapons.map(model => (
                                <ModelTile key={model.id} model={model} name={weaponType(model)} />
                            ))}
                        </ul>
                    </section>
                    <section className={homeColumn}>
                        <PlaceTitle
                            look={contentLooks.audio}
                            title={t('site.audio')}
                            meta={t('projects.siteHome.soundCount', {count: counts.sounds, total: formatNumber(counts.sounds)})}
                            to="/audio"
                        />
                        <ul className="m-0 mt-3 grid list-none gap-1 p-0">
                            {sounds.map(sound => (
                                <SoundRow key={sound.key} name={showcaseName(sound)} clip={sound.clip} />
                            ))}
                        </ul>
                    </section>
                    <section className={homeColumn}>
                        <PlaceTitle
                            look={contentLooks.guide}
                            title={t('site.level-guides')}
                            meta={t('projects.siteHome.levelCount', {count: levels.length})}
                            to="/level-guides"
                        />
                        <ul className="m-0 mt-3 grid list-none grid-cols-2 gap-1 p-0">
                            {[...new Set(levels.map(level => level.rundown))]
                                .flatMap(rundown => levels.filter(level => level.rundown === rundown).slice(0, 2))
                                .slice(0, 16)
                                .map(level => (
                                    <LevelTile key={level.code} level={level} />
                                ))}
                        </ul>
                    </section>
                </div>
            )}
            <MorePlaces />
        </main>
    );
}
