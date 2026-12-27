import {useQuery} from '@tanstack/react-query';
import {useRouter} from '@tanstack/react-router';
import {MapPin, Plus} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import {t} from '../../shared/i18n/i18n.ts';
import {placeInLevel} from '../../shared/editor/use-in-level.tsx';
import type {LevelWork} from '../../shared/editor/use-in-level-intent.ts';
import {Button} from '../../shared/ui/button.tsx';
import {Popover, PopoverContent, PopoverTitle, PopoverTrigger} from '../../shared/ui/popover.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {hitText} from '../where-used/where-used-button.tsx';
import type {UseTarget} from '../where-used/where-used.ts';
import {logicShellText as shell} from './logic-shell-copy.ts';
import {errorMessage} from '../../forge/json.ts';

// 顶栏唯一的次要操作「用在哪 N」：点开列出引用这份行为的每一处，点一处跳过去；最后一行「放进关卡…」走共享的选关流程。

const loadWhereUsed = async (target: UseTarget) => (await import('../where-used/where-used.ts')).loadWhereUsed(target);

export function LogicUsedWhere({target, prepare, compact = false}: {target: UseTarget | null; prepare: () => Promise<LevelWork>; compact?: boolean}) {
    const router = useRouter(),
        [open, setOpen] = useState(false),
        [busy, setBusy] = useState(false),
        lifetime = useRef<AbortController | null>(null);
    useEffect(() => {
        const own = new AbortController();
        lifetime.current = own;
        return () => own.abort();
    }, []);
    const query = useQuery({
        queryKey: target ? ['where-used', target] : ['where-used', 'none'],
        queryFn: () => loadWhereUsed(target!),
        enabled: !!target,
        staleTime: 15_000
    });
    const hits = query.data?.hits ?? [],
        unreadable = query.data?.unreadable ?? [];
    async function place() {
        const signal = lifetime.current?.signal;
        if (!signal || busy) return;
        setOpen(false);
        setBusy(true);
        try {
            const work = await prepare();
            if (signal.aborted) return;
            const back = new URL(location.href);
            back.searchParams.delete('useInLevel');
            await placeInLevel(router, {work, signal, back: back.pathname + back.search + back.hash});
        } catch (error) {
            if (!signal.aborted) notify(errorMessage(error), {id: 'use-in-level'});
        } finally {
            if (!signal.aborted) setBusy(false);
        }
    }
    return (
        <Popover
            open={open}
            onOpenChange={next => {
                setOpen(next);
                if (next && target) void query.refetch();
            }}
        >
            <PopoverTrigger
                render={
                    <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        aria-label={compact ? shell('usedWhere') : undefined}
                        data-logic-used-where={query.isPending ? 'loading' : hits.length}
                    />
                }
            >
                <MapPin />
                {!compact && shell('usedWhere')}
                <span className="font-mono text-fg-2">{query.isPending && target ? '…' : query.isError ? '–' : hits.length}</span>
            </PopoverTrigger>
            <PopoverContent align="end" className="grid w-80 gap-1 p-1.5">
                <PopoverTitle className="px-2 pt-1">{shell('usedWhere')}</PopoverTitle>
                {query.isError && <p className="m-0 px-2 text-ui-sm text-danger-ink">{t('glance.uses.failed')}</p>}
                {!query.isPending && !query.isError && !hits.length && (
                    <p className="m-0 px-2 py-1 text-ui-sm text-fg-3">{t(unreadable.length ? 'glance.uses.noneConfirmed' : 'glance.uses.none')}</p>
                )}
                {hits.length > 0 && (
                    <ul className="m-0 grid max-h-72 list-none gap-0.5 overflow-auto p-0">
                        {hits.map((hit, index) => {
                            const {where, detail} = hitText(hit);
                            return (
                                <li key={index}>
                                    <a
                                        href={hit.href}
                                        className="grid rounded-key px-2 py-1 hover:bg-hover"
                                        onClick={event => {
                                            event.preventDefault();
                                            setOpen(false);
                                            void router.navigate({href: hit.href});
                                        }}
                                    >
                                        <span className="truncate text-ui text-fg-1">
                                            {hit.rundownName} · {where}
                                        </span>
                                        {detail && <span className="truncate text-ui-sm text-fg-3">{detail}</span>}
                                    </a>
                                </li>
                            );
                        })}
                    </ul>
                )}
                {unreadable.length > 0 && (
                    <p className="m-0 px-2 text-ui-sm text-warn">{t('glance.uses.unreadable', {names: unreadable.join(t('glance.listSeparator'))})}</p>
                )}
                <div className="mt-0.5 border-t border-hairline pt-1">
                    <Button variant="ghost" size="sm" className="w-full justify-start" data-logic-put-in-level="" onClick={() => void place()}>
                        <Plus />
                        {shell('putInLevel')}
                    </Button>
                </div>
            </PopoverContent>
        </Popover>
    );
}
