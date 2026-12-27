import {useEffect, useState} from 'react';
import {useQuery, useQueryClient} from '@tanstack/react-query';
import {Button} from '../../shared/ui/button.tsx';
import {LoungeIssues} from './lounge-issues.tsx';
import {Input} from '../../shared/ui/input.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {loungeApi, loungeFailure} from './lounge-api.ts';
import {DialogShell} from '../../shared/editor/dialog-shell.tsx';
import {loungeKeys, lt} from './use-lounge.ts';

export {isAdministrator} from './use-lounge.ts';

/** The one administrator flow for changing an account prefix, shared by the lounge and account settings. */
export function PrefixDialog({memberId, operatorId, onClose}: {memberId: string | null; operatorId: string | null; onClose: () => void}) {
    const queryClient = useQueryClient(),
        prefixKey = ['lounge', 'prefix', operatorId, memberId] as const;
    const target = useQuery({queryKey: prefixKey, queryFn: ({signal}) => loungeApi.prefix(memberId!, signal), enabled: !!operatorId && !!memberId});
    const [prefix, setPrefix] = useState(''),
        [reason, setReason] = useState(''),
        [busy, setBusy] = useState(false),
        [error, setError] = useState<string | null>(null);
    useEffect(() => {
        if (memberId && target.data) {
            setPrefix(target.data.prefix);
            setReason('');
            setError(null);
        } else {
            setPrefix('');
            setReason('');
            setError(null);
        }
    }, [memberId, operatorId, target.data]);
    const save = async () => {
        if (!target.data || !operatorId) return;
        setBusy(true);
        setError(null);
        try {
            const next = await loungeApi.setPrefix(target.data, prefix.trim(), reason.trim(), operatorId);
            if (!next) {
                onClose();
                return;
            }
            queryClient.setQueryData(prefixKey, next);
            await Promise.allSettled([
                queryClient.invalidateQueries({queryKey: loungeKeys.profile}),
                queryClient.invalidateQueries({queryKey: ['settings', 'lounge-profile']})
            ]);
            notify(lt('prefix.saved'), {type: 'success', id: 'lounge-prefix'});
            onClose();
        } catch (failure) {
            setError(loungeFailure(failure));
            void target.refetch();
        } finally {
            setBusy(false);
        }
    };
    return (
        <DialogShell
            open={!!memberId}
            onOpenChange={next => {
                if (!next) onClose();
            }}
            title={lt('prefix.title') + (target.data ? ' · ' + target.data.name : '')}
            size="sm"
            primary={{label: lt('prefix.save'), onClick: () => void save(), disabled: busy || !operatorId || !target.data || !reason.trim()}}
        >
            <div className="grid content-start gap-3">
                {target.isError && <LoungeIssues messages={[loungeFailure(target.error)]} />}
                <label className="grid gap-1 text-ui-sm font-medium text-fg-2">
                    {lt('prefix.value')}
                    <span className="flex gap-2">
                        <Input maxLength={24} value={prefix} disabled={!target.data} onChange={event => setPrefix(event.target.value)} />
                        <Button variant="ghost" disabled={!target.data || !prefix} onClick={() => setPrefix('')}>
                            {lt('prefix.clear')}
                        </Button>
                    </span>
                </label>
                <label className="grid gap-1 text-ui-sm font-medium text-fg-2">
                    {lt('prefix.reason')}
                    <Input required maxLength={1000} value={reason} disabled={!target.data} onChange={event => setReason(event.target.value)} />
                </label>
                {error && <LoungeIssues messages={[error]} />}
            </div>
        </DialogShell>
    );
}
