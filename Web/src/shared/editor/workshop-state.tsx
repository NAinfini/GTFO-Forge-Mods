import {useEffect, useState} from 'react';
import {queryOptions, useQuery, useQueryClient} from '@tanstack/react-query';
import {errorMessage} from '../../forge/json.ts';
import {desktopHost, type DesktopState} from '../desktop-host.ts';
import {SelectField} from '../ui/select.tsx';
import {notify} from '../ui/toast.tsx';

// 工坊那边的状态（desktopState）在页面里只有这一份：设置页、导出窗口和试装包都读它。别处改了，工坊发事件，用着的地方一起变。

const host = () => desktopHost()!;
export const workshopStateQuery = queryOptions({
    queryKey: ['settings', 'desktop'],
    queryFn: () => host().desktopState(false),
    staleTime: 0,
    networkMode: 'always',
    retry: false
});

export function useWorkshopState(): {state: DesktopState | undefined; error: Error | null} {
    const client = useQueryClient();
    const {data: state, error} = useQuery(workshopStateQuery);
    useEffect(
        () =>
            host().onDesktopEvent(event => {
                if (event.kind === 'state') client.setQueryData(workshopStateQuery.queryKey, old => old && {...old, ...event.change});
                else if (event.kind === 'pack')
                    client.setQueryData(
                        workshopStateQuery.queryKey,
                        old => old && {...old, offlinePacks: old.offlinePacks.map(pack => (pack.id === event.id ? {...pack, active: event.active} : pack))}
                    );
            }),
        [client]
    );
    return {state, error};
}

/** 选中的游戏档案；没选或读不到时是 null。 */
export const chosenProfile = ({profile}: DesktopState) => (profile && !('unavailable' in profile) ? profile : null);

/** 换游戏档案。改的是工坊里唯一的那个值，设置页和导出窗口用的是同一个控件。 */
export function GameProfileSelect({state, label, empty, disabled}: {state: DesktopState; label: string; empty: string; disabled?: boolean}) {
    const [busy, setBusy] = useState(false);
    const chosen = chosenProfile(state);
    const choose = async (path: string) => {
        setBusy(true);
        try {
            await host().chooseProfile(path);
        } catch (error) {
            notify(errorMessage(error));
        } finally {
            setBusy(false);
        }
    };
    return (
        <SelectField
            id="setting-profile"
            label={label}
            disabled={disabled || busy || !state.profiles.length}
            value={chosen?.path ?? ''}
            items={[...(chosen ? [] : [{value: '', label: empty}]), ...state.profiles.map(row => ({value: row.path, label: row.name, description: row.path}))]}
            onValueChange={path => path && void choose(path)}
        />
    );
}
