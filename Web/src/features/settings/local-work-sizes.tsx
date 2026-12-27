import {useQuery} from '@tanstack/react-query';
import {localWorkSizes} from '../../shared/storage/local-works.ts';
import {contentLooks} from '../../shared/visual/kinds.ts';
import {IconTile} from '../../shared/visual/pieces.tsx';
import {t} from '../../shared/i18n/i18n.ts';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {LoadingRows} from '../../shared/ui/loading-state.tsx';
import {SettingsBlock} from './settings-section.tsx';
import {formatBytes} from '../../shared/i18n/format.ts';

/** 设置页上本机作品的件数与占用：各类合计和逐件清单是同一次读取。 */
export const localWorkSizesQuery = {queryKey: ['settings', 'works'], queryFn: localWorkSizes, staleTime: 0, networkMode: 'always' as const};

export function LocalWorkSizes() {
    const usage = useQuery(localWorkSizesQuery);
    return (
        <SettingsBlock data-store="work-sizes" title={t('settings.workSizes')}>
            <p className="m-0 text-ui-sm text-fg-2">{t('settings.workSizesHelp')}</p>
            {(usage.isError || usage.data?.failed) && <InlineNotice tone="warn" title={t('settings.workSizesFailed')} />}
            {usage.isPending && <LoadingRows label={t('settings.checking')} />}
            {usage.data?.works.length === 0 && !usage.data.failed && <p className="text-ui-sm text-fg-3">{t('settings.workSizesEmpty')}</p>}
            <ul className="m-0 grid list-none p-0">
                {usage.data?.works.map(work => {
                    const look = contentLooks[work.kind];
                    return (
                        <li key={work.key} className="flex min-w-0 items-center gap-3 border-b border-line py-2 last:border-b-0">
                            <IconTile icon={look.icon} tone={look.tone} size="sm" />
                            <span className="min-w-0 flex-1 break-words text-ui-sm text-fg-1">{work.name}</span>
                            <span className="shrink-0 text-ui-sm text-fg-2 tabular-nums">{formatBytes(work.bytes)}</span>
                        </li>
                    );
                })}
            </ul>
        </SettingsBlock>
    );
}
