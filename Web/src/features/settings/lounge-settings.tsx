import {useState} from 'react';
import {useInfiniteQuery} from '@tanstack/react-query';
import {Link} from '@tanstack/react-router';
import {Armchair} from 'lucide-react';
import type {SessionResponse} from '../../forge/api-contract.ts';
import {useSession} from '../../shared/api/queries.ts';
import {getSession} from '../../shared/lib/session.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {Button} from '../../shared/ui/button.tsx';
import {LoadingCard, LoadingRows} from '../../shared/ui/loading-state.tsx';
import {LoungeIssues} from '../lounge/lounge-issues.tsx';
import {Input} from '../../shared/ui/input.tsx';
import {loungeFailure} from '../lounge/lounge-api.ts';
import {PrefixDialog, isAdministrator} from '../lounge/lounge-prefix.tsx';
import {membersQuery} from '../community/community-api.ts';
import {lt} from '../lounge/use-lounge.ts';
import {SettingsActions, SettingsBlock, SettingsRow, SettingsSection} from './settings-section.tsx';

const tr = (key: string) => t('settings.' + key);

/** Visibility, name colour, wardrobe and rack are set in the lounge itself; settings only points there. */
function OpenLounge() {
    return (
        <SettingsActions>
            <Button variant="outline" nativeButton={false} render={<Link to="/lounge" />}>
                <Armchair />
                {tr('loungeOpen')}
            </Button>
        </SettingsActions>
    );
}

/** Administrators can find registered players even when they are offline or keep presence private. */
function LoungePrefixSettings({session}: {session: SessionResponse}) {
    const [text, setText] = useState(''),
        [search, setSearch] = useState(''),
        [memberId, setMemberId] = useState<string | null>(null);
    const options = membersQuery(search),
        operatorId = session.user.id;
    const members = useInfiniteQuery({
        ...options,
        queryKey: ['lounge', 'prefix-members', operatorId, search],
        enabled: !!search,
        queryFn: async context => {
            const before = await getSession(true, {strict: true});
            if (before?.user.id !== operatorId || !isAdministrator(before)) throw Error('STATE_CHANGED');
            const result = await options.queryFn!(context);
            const after = await getSession(true, {strict: true});
            if (after?.user.id !== operatorId || !isAdministrator(after)) throw Error('STATE_CHANGED');
            return result;
        }
    });
    const matches = [...new Map((members.data?.pages ?? []).flatMap(page => page.items).map(member => [member.id, member])).values()];
    return (
        <SettingsBlock title={lt('prefix.title')}>
            <p className="m-0 max-w-[65ch] text-ui-sm text-fg-2">{lt('prefix.findHelp')}</p>
            <SettingsActions>
                <Button variant="outline" onClick={() => setMemberId(operatorId)}>
                    {lt('prefix.self')}
                </Button>
            </SettingsActions>
            <form
                className="flex min-w-0 flex-wrap items-end gap-2"
                onSubmit={event => {
                    event.preventDefault();
                    setSearch(text.trim());
                }}
            >
                <label className="grid min-w-0 flex-1 gap-1 text-ui-sm font-medium text-fg-2">
                    <span>{lt('prefix.find')}</span>
                    <Input value={text} maxLength={256} autoComplete="off" onChange={event => setText(event.target.value)} />
                </label>
                <Button type="submit" variant="outline" disabled={!text.trim()}>
                    {lt('prefix.search')}
                </Button>
            </form>
            {search && members.isPending && <LoadingRows label={tr('loungeLoading')} count={2} />}
            {search && members.isError && (
                <LoungeIssues
                    messages={[loungeFailure(members.error)]}
                    action={
                        <Button size="sm" variant="outline" onClick={() => void members.refetch()}>
                            {tr('loungeRetry')}
                        </Button>
                    }
                />
            )}
            {search && members.isSuccess && !matches.length && <p className="m-0 text-ui-sm text-fg-3">{lt('prefix.noMatches')}</p>}
            {!!matches.length && (
                <ul className="m-0 grid list-none gap-1 p-0">
                    {matches.map(member => (
                        <li key={member.id}>
                            <Button
                                variant="ghost"
                                className="h-auto min-h-11 w-full flex-wrap justify-between gap-2 text-left"
                                onClick={() => setMemberId(member.id)}
                            >
                                <span className="min-w-0 break-words">{member.name}</span>
                                <span className="text-ui-sm text-fg-3">{lt('prefix.accountSuffix', {number: member.id.slice(-8)})}</span>
                            </Button>
                        </li>
                    ))}
                </ul>
            )}
            {members.hasNextPage && (
                <Button variant="outline" disabled={members.isFetchingNextPage} onClick={() => void members.fetchNextPage()}>
                    {lt('board.more')}
                </Button>
            )}
            <PrefixDialog memberId={memberId} operatorId={operatorId} onClose={() => setMemberId(null)} />
        </SettingsBlock>
    );
}

export function LoungeSettings({current}: {current: boolean}) {
    const session = useSession();
    return (
        <SettingsSection id="settings-lounge" current={current} title={tr('lounge')} icon={<Armchair />} description={tr('loungeDescription')}>
            {session.isError ? (
                <SettingsBlock>
                    <LoungeIssues
                        messages={[tr('loungeSessionFailed')]}
                        action={
                            <Button size="sm" variant="outline" onClick={() => void session.refetch()}>
                                {tr('loungeRetry')}
                            </Button>
                        }
                    />
                </SettingsBlock>
            ) : session.isPending ? (
                <SettingsBlock>
                    <LoadingCard label={tr('loungeLoading')} className="min-h-0 py-2" />
                </SettingsBlock>
            ) : (
                <>
                    {session.data && (
                        <SettingsRow label={tr('loungeName')}>
                            <span className="min-w-0 break-words text-ui text-fg-1" data-field="lounge-name">
                                {session.data.user.name}
                            </span>
                        </SettingsRow>
                    )}
                    <SettingsBlock>
                        <OpenLounge />
                    </SettingsBlock>
                    {session.data && isAdministrator(session.data) && <LoungePrefixSettings key={session.data.user.id} session={session.data} />}
                </>
            )}
        </SettingsSection>
    );
}
