import {PersonStanding} from 'lucide-react';
import type {ReactNode} from 'react';
import type {CommunityAnimationResource, CommunityModelResource} from '../../forge/api-contract.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {contentLooks} from '../../shared/visual/kinds.ts';
import {AuthorName, CommunityCard, DeleteAction, ReasonAction, RelativeTime, stateText, tr} from './community-parts.tsx';
import {formatBytes} from '../../shared/i18n/format.ts';

/** 社区里的一个模型或动作：别人可以举报，作者自己可以删除。在编辑器里按名字选用，不单独下载。 */
export function ResourceCard({
    kind,
    item,
    status,
    onReport,
    onDelete
}: {
    kind: 'model' | 'animation';
    item: CommunityModelResource | CommunityAnimationResource;
    status?: ReactNode;
    onReport?: (reason: string) => Promise<void>;
    onDelete?: () => Promise<void>;
}) {
    const look = kind === 'model' ? contentLooks.model : {icon: PersonStanding, tone: 'model' as const},
        live = item.status === 'published';
    const detail = 'frames' in item ? t('enemy.actions.seconds', {seconds: ((item.frames - 1) * item.rate).toFixed(1)}) : formatBytes(item.bytes);
    return (
        <CommunityCard
            {...{['data-community-' + kind]: item.id}}
            tone={look.tone}
            icon={look.icon}
            title={item.name}
            badges={status}
            meta={
                <>
                    {item.author && <AuthorName name={item.author} />}
                    <RelativeTime value={item.created} />
                    <span className="font-mono">{detail}</span>
                    {!live && !status && <span>{stateText(item.status)}</span>}
                </>
            }
            footer={
                live && (onReport || onDelete) ? (
                    <>
                        <span aria-hidden="true" className="flex-1" />
                        {onReport && (
                            <ReasonAction
                                className="open:basis-full"
                                title="reportResource"
                                onSubmit={async reason => {
                                    await onReport(reason);
                                    return 'reportSent';
                                }}
                            />
                        )}
                        {onDelete && <DeleteAction help={tr('deleteResourceHelp')} onDelete={onDelete} />}
                    </>
                ) : undefined
            }
        />
    );
}
