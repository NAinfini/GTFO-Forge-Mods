import {Image as ImageIcon} from 'lucide-react';
import type {ReactNode} from 'react';
import type {CommunityImageResource} from '../../forge/api-contract.ts';
import {apiPath} from '../../forge/api-contract.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {ResourceStats, ResourceDetailsButton, ResourceDownloadButton} from './community-usage.tsx';
import {ToneBadge} from '../../shared/visual/pieces.tsx';
import {AuthorName, CommunityCard, DeleteAction, ReasonAction, RelativeTime, stateText, tr} from './community-parts.tsx';

/** Community image metadata deliberately does not preload the potentially large original PNG. */
export function ImageCard({
    item,
    status,
    onReport,
    onDelete
}: {
    item: CommunityImageResource;
    status?: ReactNode;
    onReport?: (reason: string) => Promise<void>;
    onDelete?: () => Promise<void>;
}) {
    const live = item.status === 'published';
    return (
        <CommunityCard
            data-community-image={item.id}
            tone="accent"
            icon={ImageIcon}
            title={item.name}
            badges={
                <>
                    <ToneBadge tone="neutral" icon={ImageIcon}>
                        {t('customImage.communityTitle')}
                    </ToneBadge>
                    {status}
                </>
            }
            meta={
                <>
                    {item.author && <AuthorName name={item.author} />}
                    <RelativeTime value={item.created} />
                    <span>
                        {item.width.toLocaleString()} × {item.height.toLocaleString()} px
                    </span>
                    {!live && !status && <span>{stateText(item.status)}</span>}
                </>
            }
            footer={
                live || item.status === 'unavailable' ? (
                    <>
                        <ResourceDownloadButton kind="image" id={item.id} name={item.name} />
                        <ResourceDetailsButton kind="image" id={item.id} name={item.name} author={item.author}>
                            <img
                                src={apiPath('community/images/' + encodeURIComponent(item.id) + '/download')}
                                alt={item.name}
                                className="max-h-96 max-w-full object-contain"
                            />
                        </ResourceDetailsButton>
                        <span aria-hidden="true" className="flex-1" />
                        {live && onReport && (
                            <ReasonAction
                                className="open:basis-full"
                                title="reportImage"
                                label={t('customImage.report')}
                                onSubmit={async reason => {
                                    await onReport(reason);
                                    return 'reportSent';
                                }}
                            />
                        )}
                        {live && onDelete && <DeleteAction help={tr('deleteResourceHelp')} onDelete={onDelete} />}
                    </>
                ) : undefined
            }
        >
            <ResourceStats counts={item} />
        </CommunityCard>
    );
}
