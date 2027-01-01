import {useEffect, useSyncExternalStore, type ReactNode} from 'react';
import {Link, useRouterState} from '@tanstack/react-router';
import {ArrowLeftRight, ArrowRight, Clock3, Database, LifeBuoy, Monitor, Server, Trash2, type LucideIcon} from 'lucide-react';
import {getLanguage, onLanguageChange, t} from '../../shared/i18n/i18n.ts';
import {Button} from '../../shared/ui/button.tsx';
import {Facts} from '../../shared/ui/doc-facts.tsx';
import {OwnerContact} from '../../shared/ui/owner-contact.tsx';
import {ScrollArea} from '../../shared/ui/scroll-area.tsx';
import {IconTile, ToneBadge} from '../../shared/visual/pieces.tsx';
import {contentLooks} from '../../shared/visual/kinds.ts';
import type {Tone} from '../../shared/visual/tone.ts';

const tr = (key: string) => t('legal.' + key);
const sections = ['data', 'rights', 'delete', 'contact'] as const;
type SectionId = (typeof sections)[number];
const sectionLooks: Record<SectionId, {icon: LucideIcon; tone: Tone}> = {
    data: {icon: Database, tone: 'info'},
    rights: contentLooks.community,
    delete: {icon: Trash2, tone: 'danger'},
    contact: {icon: LifeBuoy, tone: 'accent'}
};
// What is stored, where and for how long: one row per kind of data, each checked against the server and the browser storage.
const stored = [
    ['browser', 'browser'],
    ['account', 'server'],
    ['published', 'server'],
    ['posts', 'server'],
    ['reports', 'server'],
    ['downloads', 'server'],
    ['activity', 'server'],
    ['session', 'both'],
    ['network', 'server'],
    ['networkLog', 'server']
] as const;
const places = {
    browser: {icon: Monitor, tone: 'ok'},
    server: {icon: Server, tone: 'info'},
    both: {icon: ArrowLeftRight, tone: 'neutral'}
} as const satisfies Record<string, {icon: LucideIcon; tone: Tone}>;
const prefix = 'legal-';
const columns = 'grid grid-cols-[minmax(0,5fr)_minmax(0,3fr)_minmax(0,3fr)] gap-x-5 max-[700px]:grid-cols-[auto_minmax(0,1fr)] max-[700px]:gap-x-3';

export default function PrivacyPage() {
    useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    const hash = useRouterState({select: state => state.location.hash});
    useEffect(() => {
        let id: string;
        try {
            id = decodeURIComponent(hash.replace(/^#/, ''));
        } catch {
            return;
        }
        if (id.startsWith(prefix)) document.getElementById(id)?.scrollIntoView({block: 'start'});
    }, [hash]);
    const section = (id: SectionId, children: ReactNode) => {
        const {icon, tone} = sectionLooks[id];
        return (
            <section
                id={prefix + id}
                aria-labelledby={prefix + id + '-title'}
                className="grid scroll-mt-6 gap-5 border-t border-line pt-8 first:border-t-0 first:pt-0"
            >
                <h2 id={prefix + id + '-title'} className="m-0 flex items-center gap-3 text-title text-fg-1">
                    <IconTile icon={icon} tone={tone} size="lg" />
                    {tr('section.' + id)}
                </h2>
                {children}
            </section>
        );
    };
    return (
        <ScrollArea className="h-full" viewportClassName="[scrollbar-gutter:stable]">
            <main data-ready="true" className="mx-auto grid w-full max-w-[920px] content-start gap-8 px-6 py-8 wrap-anywhere max-[600px]:px-4 max-[600px]:py-6">
                {section(
                    'data',
                    <>
                        <div role="table" aria-labelledby={prefix + 'data-title'} className="grid overflow-hidden rounded-control border border-line bg-panel">
                            <div role="row" className={columns + ' border-b border-line bg-raised px-4 py-2 text-label text-fg-3 max-[700px]:hidden'}>
                                <span role="columnheader">{tr('column.what')}</span>
                                <span role="columnheader">{tr('column.where')}</span>
                                <span role="columnheader">{tr('column.keep')}</span>
                            </div>
                            {stored.map(([row, where]) => (
                                <div role="row" key={row} className={columns + ' gap-y-2 border-t border-line px-4 py-3 first-of-type:border-t-0'}>
                                    <span role="cell" className="text-ui font-medium leading-[1.55] text-fg-1 max-[700px]:col-span-2">
                                        {tr('data.' + row)}
                                    </span>
                                    <span role="cell" className="flex items-start">
                                        <ToneBadge tone={places[where].tone} icon={places[where].icon}>
                                            {tr('where.' + where)}
                                        </ToneBadge>
                                    </span>
                                    <span role="cell" className="flex items-start gap-1.5 text-ui leading-[1.55] text-fg-2">
                                        <Clock3 aria-hidden="true" className="mt-[3px] size-3.5 shrink-0 text-fg-3 min-[701px]:hidden" />
                                        {tr('keep.' + row)}
                                    </span>
                                </div>
                            ))}
                        </div>
                        <Facts lines={[tr('data.noTracking'), tr('data.avatar'), tr('data.errorLog'), tr('data.errorCount'), tr('data.host')]} />
                    </>
                )}

                {section(
                    'rights',
                    <Facts lines={[tr('rights.1'), tr('rights.2'), tr('rights.3'), tr('rights.4'), tr('rights.5'), tr('rights.6'), tr('rights.7')]} />
                )}

                {section(
                    'delete',
                    <>
                        <Facts
                            lines={[
                                tr('delete.withdraw'),
                                tr('delete.account'),
                                tr('delete.retained'),
                                tr('delete.backup'),
                                tr('delete.export'),
                                tr('delete.local')
                            ]}
                        />
                        <Button
                            variant="outline"
                            className="justify-self-start"
                            nativeButton={false}
                            role="link"
                            render={<Link to="/account" className="no-underline" />}
                        >
                            {tr('delete.action')}
                            <ArrowRight />
                        </Button>
                    </>
                )}

                {section(
                    'contact',
                    <div className="grid gap-3 text-doc leading-[1.65] text-fg-1">
                        <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-1">
                            {tr('contact.1')}
                            <OwnerContact className="rounded-control border border-line bg-panel px-2 py-0.5 text-ui" />
                        </p>
                        <p className="m-0">{tr('contact.2')}</p>
                        <p className="m-0 text-fg-2">{tr('contact.3')}</p>
                    </div>
                )}
            </main>
        </ScrollArea>
    );
}
