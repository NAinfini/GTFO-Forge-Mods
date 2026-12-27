import {Link} from '@tanstack/react-router';
import {ArrowRight} from 'lucide-react';
import {t} from '../../shared/i18n/i18n.ts';
import {cn} from '../../shared/lib/utils.ts';
import {guideEnemyGroups, type GuideModule} from '../../forge/level-guide/guide-source.ts';
import type {PublicEntry} from '../../forge/level-guide/guide-public.ts';
import {LoadingCard} from '../../shared/ui/loading-state.tsx';
import {pick} from '../../shared/level-guide/guide-data.ts';
import {DifficultyBadge, EntryLinks, guideContentWidth, GuideHeader, paragraph, SectionNav, ShotGrid, textLink} from './guide-parts.tsx';
import {lazy, Suspense} from 'react';
import {moduleLooks} from './guide-looks.ts';

const GuideTerminal = lazy(() => import('./terminal/guide-terminal.tsx').then(module => ({default: module.GuideTerminal})));

// 机制模块页：只读本模块的公开条目，目录换行排列，每关攻略按条目锚点链接过来。

function Entry({entry, grouped = false, showTerminal = false}: {entry: PublicEntry; grouped?: boolean; showTerminal?: boolean}) {
    const Heading = grouped ? 'h3' : 'h2';
    return (
        <article id={entry.id} tabIndex={-1} data-guide-entry={entry.id} className="guide-page-entry scroll-mt-6 outline-none first-of-type:mt-0">
            <header className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <Heading className="m-0 text-heading text-fg-1">{pick(entry.title)}</Heading>
                <span className="flex flex-wrap items-center gap-2">
                    <DifficultyBadge difficulty={entry.difficulty} />
                </span>
            </header>
            {entry.body.map((text, index) => (
                <p key={index} className={paragraph}>
                    {pick(text)}
                </p>
            ))}
            {showTerminal && (entry.id === 'terminal-commands' || entry.id === 'terminal-logs') && (
                <div className="my-6">
                    <Suspense fallback={<LoadingCard label={t('guideTerminal.loading')} />}>
                        <GuideTerminal level="R1B1" />
                    </Suspense>
                </div>
            )}
            <EntryLinks entries={entry.mechanics} />
            <ShotGrid shots={entry.shots} />
        </article>
    );
}

export function ModuleView({module, entries}: {module: GuideModule; entries: readonly PublicEntry[]}) {
    const list = entries.filter(entry => entry.module === module && entry.status === 'verified');
    const groups =
        module === 'enemies'
            ? guideEnemyGroups.map(group => ({group, members: list.filter(entry => entry.enemyGroup === group)})).filter(row => row.members.length)
            : [];
    const nav =
        module === 'enemies'
            ? groups.map(row => ({id: 'enemy-group-' + row.group, title: t('levelGuide.enemyGroup.' + row.group)}))
            : list.map(entry => ({id: entry.id, title: pick(entry.title)}));
    const look = moduleLooks[module];
    const terminalEntry = list.find(entry => entry.id === 'terminal-commands' || entry.id === 'terminal-logs')?.id;
    return (
        <article
            data-guide-module={module}
            className="mx-auto w-full min-w-0 max-w-[1120px] py-9 text-doc wrap-anywhere text-fg-1 max-[1050px]:pt-5 max-[1050px]:pb-8"
        >
            <GuideHeader look={look} title={t('levelGuide.module.' + module + '.title')}>
                {(module === 'enemies' || module === 'combat') && (
                    <Link
                        to="/level-guides"
                        search={{reference: module === 'enemies' ? 'combat-enemies' : 'combat-guns'}}
                        className={cn(textLink, 'inline-flex items-center gap-1.5 text-ui')}
                    >
                        {t('levelGuide.reference.combat.title')}
                        <ArrowRight aria-hidden="true" className="size-4" />
                    </Link>
                )}
            </GuideHeader>
            <div className="guide-page-reading">
                {nav.length > 1 && <SectionNav items={nav} />}
                <div className={guideContentWidth}>
                    {!list.length
                        ? null
                        : module === 'enemies'
                          ? groups.map(({group, members}) => (
                                <section
                                    key={group}
                                    id={'enemy-group-' + group}
                                    tabIndex={-1}
                                    aria-labelledby={'enemy-group-title-' + group}
                                    className="mb-12 scroll-mt-6 outline-none"
                                    data-enemy-group={group}
                                >
                                    <h2 id={'enemy-group-title-' + group} className="m-0 mb-6 border-b border-line pb-3 text-section font-semibold text-fg-2">
                                        {t('levelGuide.enemyGroup.' + group)}
                                    </h2>
                                    {members.map(entry => (
                                        <Entry key={entry.id} entry={entry} grouped />
                                    ))}
                                </section>
                            ))
                          : list.map(entry => <Entry key={entry.id} entry={entry} showTerminal={entry.id === terminalEntry} />)}
                </div>
            </div>
        </article>
    );
}
