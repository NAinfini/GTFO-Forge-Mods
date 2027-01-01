import {Fragment, useSyncExternalStore, type ReactNode} from 'react';
import {Link} from '@tanstack/react-router';
import {ArrowRight, Download, Gamepad2, HardDrive, LayoutGrid, LifeBuoy, TriangleAlert, type LucideIcon} from 'lucide-react';
import {getLanguage, onLanguageChange, t} from '../../shared/i18n/i18n.ts';
import {editorsHere} from '../../shared/desktop-host.ts';
import {Button} from '../../shared/ui/button.tsx';
import {Facts} from '../../shared/ui/doc-facts.tsx';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {ListRow} from '../../shared/ui/list-row.tsx';
import {OwnerContact} from '../../shared/ui/owner-contact.tsx';
import {ScrollArea} from '../../shared/ui/scroll-area.tsx';
import {useReadingPage} from '../../shared/ui/reading-section.ts';
import {IconTile} from '../../shared/visual/pieces.tsx';
import {contentLooks, type WorkshopKind, workshopKinds} from '../../shared/visual/kinds.ts';
import {toneInk, toneSoft, type Tone} from '../../shared/visual/tone.ts';
import {cn} from '../../shared/lib/utils.ts';
import type {PagePath} from '../../forge/page-routes.ts';

/** 工坊里讲怎么做图、装进游戏和发布；网站上讲怎么看模型、听音频、查攻略和下载。 */
const workshopSections = ['start', 'workshops', 'play', 'share', 'save', 'messages', 'contact'] as const;
const siteSections = ['models', 'audio', 'guides', 'download', 'community', 'account', 'messages', 'contact'] as const;
type SectionId = (typeof workshopSections)[number] | (typeof siteSections)[number];
const sectionLooks: Record<SectionId, {icon: LucideIcon; tone: Tone}> = {
    start: contentLooks.map,
    workshops: {icon: LayoutGrid, tone: 'mechanism'},
    play: {icon: Gamepad2, tone: 'ok'},
    share: contentLooks.community,
    save: {icon: HardDrive, tone: 'info'},
    models: contentLooks.model,
    audio: contentLooks.audio,
    guides: contentLooks.guide,
    download: {icon: Download, tone: 'info'},
    community: contentLooks.community,
    account: contentLooks.account,
    messages: {icon: TriangleAlert, tone: 'warn'},
    contact: {icon: LifeBuoy, tone: 'accent'}
};
const workshopLook: Record<WorkshopKind, {page: string; path: PagePath; look: {icon: LucideIcon; tone: Tone}}> = {
    map: {page: 'map', path: '/map', look: contentLooks.map},
    room: {page: 'room-editor', path: '/room-editor', look: contentLooks.room},
    enemy: {page: 'enemy-editor', path: '/enemy-editor', look: contentLooks.enemy},
    gear: {page: 'workshop', path: '/workshop', look: contentLooks.weapon},
    behavior: {page: 'logic', path: '/logic', look: contentLooks.behavior},
    model: {page: 'model-workshop', path: '/model-workshop', look: contentLooks.model}
};
const workshopProblems = ['notInGame', 'noEffect', 'repair', 'localOnly', 'tooLarge', 'downloadLimit', 'missing'] as const;
const siteProblems = ['blank', 'slow', 'downloadLimit', 'repair', 'make'] as const;
/** 网站上六段各讲几句，最后一个按钮去那一页。 */
const sitePlaces = [
    {id: 'models', lines: 3, to: '/models'},
    {id: 'audio', lines: 3, to: '/audio'},
    {id: 'guides', lines: 4, to: '/level-guides'},
    {id: 'download', lines: 3, to: '/settings'},
    {id: 'community', lines: 3, to: '/community'},
    {id: 'account', lines: 3, to: '/account'}
] as const satisfies readonly {id: SectionId; lines: number; to: PagePath}[];
const prefix = 'help-';

/** Numbered steps: the number sits in the section's colour, the text is one action per line. */
function Steps({lines, tone}: {lines: readonly string[]; tone: Tone}) {
    return (
        <ol className="m-0 grid list-none gap-3 p-0">
            {lines.map((text, index) => (
                <li key={index} className="flex items-start gap-3 text-doc leading-[1.65] text-fg-1">
                    <span
                        aria-hidden="true"
                        className={cn(
                            'flex size-7 shrink-0 items-center justify-center rounded-full font-mono text-ui font-semibold tabular-nums',
                            toneSoft[tone],
                            toneInk[tone]
                        )}
                    >
                        {index + 1}
                    </span>
                    <span className="min-w-0 pt-0.5">{text}</span>
                </li>
            ))}
        </ol>
    );
}

function Go({to, hash, children, variant = 'outline'}: {to: PagePath; hash?: string; children: ReactNode; variant?: 'default' | 'outline'}) {
    return (
        <Button
            variant={variant}
            className="justify-self-start"
            nativeButton={false}
            role="link"
            render={<Link to={to} hash={hash} className="no-underline" />}
        >
            {children}
            <ArrowRight />
        </Button>
    );
}

export default function HelpPage() {
    useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    const making = editorsHere(),
        sections: readonly SectionId[] = making ? workshopSections : siteSections,
        problems = making ? workshopProblems : siteProblems;
    const {twoColumn, pane, current, reveal} = useReadingPage(sections, prefix);

    const title = (id: SectionId) => t('help.section.' + id);
    const tocLink = (id: SectionId) => <Link to="/help" hash={id} className="no-underline" onClick={() => requestAnimationFrame(() => reveal(id))} />;
    const rail = (
        <nav aria-label={t('help.toc')} className="flex w-[clamp(200px,18vw,248px)] shrink-0 flex-col border-r border-line py-8 pr-5">
            <strong className="mb-3 px-2 text-label text-fg-3">{t('help.toc')}</strong>
            <div className="grid gap-0.5">
                {sections.map(id => {
                    const {icon: Icon, tone} = sectionLooks[id];
                    return <ListRow key={id} title={title(id)} icon={<Icon className={toneInk[tone]} />} selected={current === id} render={tocLink(id)} />;
                })}
            </div>
        </nav>
    );
    // Narrow screens: the contents become one scrolling row of chips above the text, never a fold-out.
    const strip = (
        <nav aria-label={t('help.toc')} className="shrink-0 border-b border-line">
            <ScrollArea orientation="horizontal" viewportClassName="px-4 py-2.5">
                <div className="flex w-max gap-2">
                    {sections.map(id => {
                        const {icon: Icon, tone} = sectionLooks[id];
                        return (
                            <Link
                                key={id}
                                to="/help"
                                hash={id}
                                onClick={() => requestAnimationFrame(() => reveal(id))}
                                aria-current={current === id ? 'location' : undefined}
                                className="flex h-8 items-center gap-1.5 rounded-full border border-line bg-panel px-3 text-ui-sm whitespace-nowrap text-fg-2 no-underline aria-[current=location]:border-accent-line aria-[current=location]:bg-accent-soft aria-[current=location]:text-accent-soft-ink pointer-coarse:h-touch"
                            >
                                <Icon aria-hidden="true" className={cn('size-3.5', toneInk[tone])} />
                                {title(id)}
                            </Link>
                        );
                    })}
                </div>
            </ScrollArea>
        </nav>
    );
    const section = (id: SectionId, children: ReactNode) => {
        const {icon, tone} = sectionLooks[id];
        return (
            <section
                id={prefix + id}
                tabIndex={-1}
                aria-labelledby={prefix + id + '-title'}
                className="grid scroll-mt-6 gap-5 border-t border-line pt-8 outline-none first:border-t-0 first:pt-0"
            >
                <h2 id={prefix + id + '-title'} className="m-0 flex items-center gap-3 text-title text-fg-1">
                    <IconTile icon={icon} tone={tone} size="lg" />
                    {title(id)}
                </h2>
                {children}
            </section>
        );
    };

    return (
        <main
            data-ready="true"
            className={cn('mx-auto flex h-full min-h-0 w-full max-w-[1400px]', twoColumn ? 'gap-[clamp(24px,3vw,40px)] px-[clamp(20px,3vw,40px)]' : 'flex-col')}
        >
            {twoColumn ? rail : strip}
            <ScrollArea viewportRef={pane} className="min-h-0 min-w-0 flex-1" viewportClassName="[scrollbar-gutter:stable]">
                <article className="mx-auto grid w-full max-w-[84ch] gap-8 py-8 wrap-anywhere max-[1050px]:px-5 max-[1050px]:pt-6 max-[600px]:px-4">
                    {!making &&
                        sitePlaces.map(({id, lines, to}) => (
                            <Fragment key={id}>
                                {section(
                                    id,
                                    <>
                                        <Facts lines={Array.from({length: lines}, (_, index) => t('help.' + id + '.' + (index + 1)))} />
                                        <Go to={to}>{t('help.' + id + '.action')}</Go>
                                    </>
                                )}
                            </Fragment>
                        ))}
                    {making && (
                        <>
                            {section(
                                'start',
                                <>
                                    <Steps lines={[t('help.start.1'), t('help.start.2'), t('help.start.3'), t('help.start.4'), t('help.start.5')]} tone="map" />
                                    <Go to="/map" variant="default">
                                        {t('help.start.action')}
                                    </Go>
                                </>
                            )}

                            {section(
                                'workshops',
                                <div className="grid grid-cols-2 gap-3 max-[700px]:grid-cols-1">
                                    {workshopKinds.map(kind => {
                                        const {page, path, look} = workshopLook[kind];
                                        return (
                                            <Link
                                                key={kind}
                                                to={path}
                                                className="group flex items-start gap-3 rounded-control border border-line bg-panel p-4 text-fg-1 no-underline transition-colors duration-(--ui-dur-fast) ease-standard hover:border-line-strong hover:bg-hover focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent"
                                            >
                                                <IconTile icon={look.icon} tone={look.tone} size="lg" />
                                                <span className="grid min-w-0 gap-1">
                                                    <strong className="flex items-center gap-1.5 text-section text-fg-1">
                                                        {t('site.' + page)}
                                                        <ArrowRight
                                                            aria-hidden="true"
                                                            className="size-4 text-fg-3 transition-transform duration-(--ui-dur-fast) group-hover:translate-x-0.5"
                                                        />
                                                    </strong>
                                                    <span className="text-ui leading-[1.6] text-fg-2">{t('help.workshop.' + kind)}</span>
                                                </span>
                                            </Link>
                                        );
                                    })}
                                </div>
                            )}

                            {section(
                                'play',
                                <>
                                    <Steps lines={[t('help.play.1'), t('help.play.2'), t('help.play.3'), t('help.play.4'), t('help.play.5')]} tone="ok" />
                                    <InlineNotice tone="info" title={t('help.play.note')} />
                                    <Go to="/settings" hash="settings-profile">
                                        {t('help.play.action')}
                                    </Go>
                                </>
                            )}

                            {section(
                                'share',
                                <>
                                    <Steps
                                        lines={[
                                            t('help.share.1'),
                                            t('help.share.2'),
                                            t('help.share.3'),
                                            t('help.share.4'),
                                            t('help.share.5'),
                                            t('help.share.6')
                                        ]}
                                        tone="community"
                                    />
                                    <Go to="/community">{t('help.share.action')}</Go>
                                </>
                            )}

                            {section(
                                'save',
                                <>
                                    <Facts lines={[t('help.save.1'), t('help.save.2'), t('help.save.3')]} />
                                    <Go to="/">{t('help.save.action')}</Go>
                                </>
                            )}
                        </>
                    )}

                    {section(
                        'messages',
                        <dl className="m-0 grid overflow-hidden rounded-control border border-line bg-panel">
                            {problems.map(key => (
                                <div
                                    key={key}
                                    className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-6 gap-y-1 border-t border-line px-4 py-3.5 first:border-t-0 max-[700px]:grid-cols-1"
                                >
                                    <dt className="flex items-start gap-2 text-ui font-semibold leading-[1.55] text-fg-1">
                                        <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warn" />
                                        {t('help.problem.' + key)}
                                    </dt>
                                    <dd className="m-0 text-ui leading-[1.6] text-fg-2 max-[700px]:pl-6">{t('help.fix.' + key)}</dd>
                                </div>
                            ))}
                        </dl>
                    )}

                    {section(
                        'contact',
                        <div className="grid gap-3 text-doc leading-[1.65] text-fg-1">
                            <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-1">
                                {t('help.contact.1')}
                                <OwnerContact className="rounded-control border border-line bg-panel px-2 py-0.5 text-ui" />
                            </p>
                            <p className="m-0">{t('help.contact.2')}</p>
                            <p className="m-0 text-fg-2">{t('help.contact.3')}</p>
                        </div>
                    )}
                </article>
            </ScrollArea>
        </main>
    );
}
