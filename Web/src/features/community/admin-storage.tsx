import {useState} from 'react';
import {useInfiniteQuery, useQuery, useQueryClient} from '@tanstack/react-query';
import {HardDrive, RefreshCw, Settings} from 'lucide-react';
import type {Permission, PublicationAccountStorage, PublicationStoragePolicyUpdate, SessionResponse} from '../../forge/api-contract.ts';
import {Button} from '../../shared/ui/button.tsx';
import {Checkbox} from '../../shared/ui/checkbox.tsx';
import {Input, Textarea} from '../../shared/ui/input.tsx';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {Pager} from '../../shared/ui/pager.tsx';
import {DialogShell} from '../../shared/editor/dialog-shell.tsx';
import {ToneBadge} from '../../shared/visual/pieces.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {Choice, Toolbar} from './community-browse.tsx';
import {accountStorageQuery, communityKeys, publicationStorageQuery, updatePublicationStorage, type StorageFilter} from './community-api.ts';
import {ListState, fieldLabel, tr, useDirty, useRun} from './community-parts.tsx';
import {governanceFailure, governanceText as copy, publicationPeriod} from './community-governance-copy.ts';
import {formatBytes} from '../../shared/i18n/format.ts';
import {t} from '../../shared/i18n/i18n.ts';

const filters = ['all', 'over-limit', 'suspected', 'restricted'] as const;
const meta = 'm-0 text-ui-sm text-fg-3 [overflow-wrap:anywhere]';
function limitValue(value: string) {
    if (!value.trim()) return null;
    if (!/^\d+$/.test(value.trim()) || !Number.isSafeInteger(Number(value))) throw Error(copy('invalidLimit'));
    return Number(value);
}

function StoragePolicyForm({account, session, onClose}: {account: PublicationAccountStorage; session: SessionResponse; onClose: () => void}) {
    const client = useQueryClient(),
        setDirty = useDirty(),
        {busy, run} = useRun();
    const [bytes, setBytes] = useState(account.policy.storageBytes?.toString() ?? ''),
        [rate, setRate] = useState(account.policy.publicationsPerWork?.toString() ?? '');
    const [paused, setPaused] = useState(account.policy.paused),
        [expectedVersion] = useState(account.policy.version),
        [reason, setReason] = useState(''),
        [failure, setFailure] = useState('');
    const change = (setter: (value: string) => void) => (value: string) => {
        setter(value);
        setDirty(true);
    };
    const close = () => {
        if (!busy) {
            setDirty(false);
            onClose();
        }
    };
    return (
        <DialogShell
            size="md"
            open
            onOpenChange={open => {
                if (!open) close();
            }}
            title={account.name + ' · ' + copy('manage')}
        >
            <form
                data-storage-policy={account.id}
                className="grid min-w-0 gap-4"
                onSubmit={event => {
                    event.preventDefault();
                    void run(async () => {
                        setFailure('');
                        try {
                            const body: PublicationStoragePolicyUpdate = {
                                expectedVersion,
                                storageBytes: limitValue(bytes),
                                publicationsPerWork: limitValue(rate),
                                paused,
                                reason: reason.trim()
                            };
                            const result = await updatePublicationStorage(account.id, body, session.csrf);
                            client.setQueryData(accountStorageQuery(account.id).queryKey, result);
                            setDirty(false);
                            notify(copy('saved'), {type: 'success'});
                            onClose();
                            await client.invalidateQueries({queryKey: communityKeys.all});
                        } catch (error) {
                            setFailure(governanceFailure(error));
                        }
                    });
                }}
            >
                <p className={meta}>{copy('policyHelp')}</p>
                <p className={meta}>{copy('inherit')}</p>
                <label className={fieldLabel}>
                    {copy('storageBytes')}
                    <Input
                        name="storageBytes"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        disabled={busy}
                        value={bytes}
                        onChange={event => change(setBytes)(event.target.value)}
                    />
                    <span className={meta}>{t('glance.labelValue', {label: copy('effective'), value: formatBytes(account.effective.storageBytes)})}</span>
                </label>
                <label className={fieldLabel}>
                    {tr('publicationRate', {period: publicationPeriod(account.effective.publicationWindowMs)})}
                    <Input
                        name="publicationsPerWork"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        disabled={busy}
                        value={rate}
                        onChange={event => change(setRate)(event.target.value)}
                    />
                    <span className={meta}>
                        {t('glance.labelValue', {
                            label: copy('effective'),
                            value: tr('publicationLimit', {
                                limit: account.effective.publicationsPerWork,
                                period: publicationPeriod(account.effective.publicationWindowMs)
                            })
                        })}
                    </span>
                </label>
                <label className="flex items-center gap-3 text-ui text-fg-1">
                    <Checkbox
                        checked={paused}
                        disabled={busy}
                        onCheckedChange={value => {
                            setPaused(value);
                            setDirty(true);
                        }}
                    />
                    {copy('pause')}
                </label>
                <label className={fieldLabel}>
                    {tr('changeReason')}
                    <Textarea
                        name="reason"
                        required
                        maxLength={1000}
                        disabled={busy}
                        value={reason}
                        onChange={event => change(setReason)(event.target.value)}
                    />
                </label>
                {failure && <InlineNotice tone="danger" title={failure} />}
                <div className="flex flex-wrap gap-2">
                    <Button type="submit" disabled={busy || !reason.trim()}>
                        {copy('save')}
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        disabled={busy}
                        onClick={() => {
                            setDirty(false);
                            onClose();
                        }}
                    >
                        {tr('cancel')}
                    </Button>
                </div>
            </form>
        </DialogShell>
    );
}

function StoragePolicyDialog({id, session, onClose}: {id: string; session: SessionResponse; onClose: () => void}) {
    const account = useQuery(accountStorageQuery(id));
    if (account.data) return <StoragePolicyForm account={account.data} session={session} onClose={onClose} />;
    return (
        <DialogShell
            size="md"
            open
            onOpenChange={open => {
                if (!open) onClose();
            }}
            title={copy('manage')}
        >
            <ListState pending={account.isPending} error={account.error} empty={false} onRetry={() => void account.refetch()}>
                {null}
            </ListState>
        </DialogShell>
    );
}

/** Staff reads and writes use the same server policy. The API rechecks staff protection,
 * the policy revision and recent passkey verification at the write boundary. */
export function AdminStorageView({session, can}: {session: SessionResponse; can: (permission: Permission) => boolean}) {
    const [filter, setFilter] = useState<StorageFilter>('all'),
        [managing, setManaging] = useState<string | null>(null);
    const storage = useInfiniteQuery(publicationStorageQuery(filter)),
        site = storage.data?.pages[0]?.site,
        items = storage.data?.pages.flatMap(page => page.items) ?? [];
    return (
        <section aria-label={copy('storage')} data-community-storage="" className="grid min-w-0 gap-4">
            {site && (
                <div className="grid min-w-0 gap-2">
                    <h2 className="m-0 flex items-center gap-2 text-section font-semibold text-fg-1">
                        <HardDrive className="size-4" />
                        {copy('siteUsage')}
                    </h2>
                    <p className="m-0 text-ui tabular-nums text-fg-2">
                        {t('glance.labelValue', {label: copy('used'), value: formatBytes(site.usedBytes)})} /{' '}
                        {t('glance.labelValue', {label: copy('limit'), value: formatBytes(site.limitBytes)})}
                    </p>
                    {(site.warning || site.full) && <InlineNotice tone={site.full ? 'danger' : 'warn'} title={copy(site.full ? 'full' : 'warning')} />}
                </div>
            )}
            <Toolbar>
                <Choice
                    id="storage-filter"
                    label={copy('storage')}
                    value={filter}
                    onChange={value => {
                        if (filters.some(filter => filter === value)) setFilter(value as StorageFilter);
                    }}
                    items={filters.map(value => ({value, label: copy(value)}))}
                />
                <Button variant="outline" disabled={storage.isFetching} onClick={() => void storage.refetch()}>
                    <RefreshCw />
                    {tr('refresh')}
                </Button>
            </Toolbar>
            <ListState pending={storage.isPending} error={storage.error} empty={false} onRetry={() => void storage.refetch()}>
                {!items.length && <p className={meta}>{copy('emptyAccounts')}</p>}
                <ul className="m-0 grid list-none gap-0 p-0">
                    {items.map(account => (
                        <li key={account.id} data-storage-account={account.id} className="grid min-w-0 gap-2 border-b border-line py-4">
                            <div className="flex flex-wrap items-center gap-2">
                                <h3 className="m-0 min-w-0 text-section font-semibold text-fg-1 [overflow-wrap:anywhere]">{account.name}</h3>
                                {account.overLimit && <ToneBadge tone="warn">{copy('over-limit')}</ToneBadge>}
                                {account.suspected && <ToneBadge tone="warn">{copy('suspected')}</ToneBadge>}
                                <ToneBadge tone={account.policy.paused ? 'warn' : 'neutral'}>{copy(account.policy.paused ? 'paused' : 'active')}</ToneBadge>
                                {(account.policy.storageBytes !== null || account.policy.publicationsPerWork !== null) && (
                                    <ToneBadge tone="neutral">{copy('restricted')}</ToneBadge>
                                )}
                            </div>
                            <p className={meta}>
                                {t('glance.labelValue', {label: copy('used'), value: formatBytes(account.usedBytes)})} /{' '}
                                {t('glance.labelValue', {label: copy('limit'), value: formatBytes(account.limitBytes)})} ·{' '}
                                {t('glance.labelValue', {label: copy('uploads'), value: account.dailyUploads})}
                            </p>
                            <p className={meta}>
                                {tr('publicationLimit', {
                                    limit: account.effective.publicationsPerWork,
                                    period: publicationPeriod(account.effective.publicationWindowMs)
                                })}
                            </p>
                            {account.signals.length > 0 && (
                                <ul className="m-0 list-inside list-disc p-0 text-ui-sm text-fg-2">
                                    {account.signals.map(signal => (
                                        <li key={signal}>{copy(signal)}</li>
                                    ))}
                                </ul>
                            )}
                            {can('members.suspend') && account.id !== session.user.id && (
                                <div>
                                    <Button data-action="edit-publication-limits" size="sm" variant="outline" onClick={() => setManaging(account.id)}>
                                        <Settings />
                                        {copy('manage')}
                                    </Button>
                                </div>
                            )}
                        </li>
                    ))}
                </ul>
                <Pager
                    mode="more"
                    hasMore={!!storage.hasNextPage}
                    loading={storage.isFetchingNextPage}
                    onLoadMore={() => void storage.fetchNextPage()}
                    moreLabel={tr('more')}
                    loadingLabel={tr('loading')}
                    doneLabel=""
                />
            </ListState>
            {managing && <StoragePolicyDialog key={managing} id={managing} session={session} onClose={() => setManaging(null)} />}
        </section>
    );
}
