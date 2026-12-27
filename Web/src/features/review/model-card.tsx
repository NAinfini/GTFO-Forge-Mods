import {useState} from 'react';
import {Link} from '@tanstack/react-router';
import {Box} from 'lucide-react';
import {cn} from '../../shared/lib/utils.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {Lamp} from '../../shared/ui/status-badge.tsx';
import type {LibraryCard} from '../../forge/library-cards.ts';
import {cardName} from './library-look.tsx';

// 模型库的卡片：列表网格和详情页的「同类模型」用同一张。整张卡就是去详情页的链接。

const asset = (path: string) => '/' + path.replace(/^\//, '');

/** 卡片上的缩略图：深色展台，底部一圈很淡的地面光，模型像站在台上。没有图时是一个淡淡的方块图标。 */
function ModelThumb({card, className}: {card: LibraryCard; className?: string}) {
    const [image, setImage] = useState<'loading' | 'loaded' | 'error'>('loading');
    const source = card.available && card.thumbnail ? asset(card.thumbnail) : null;
    return (
        <div className={cn('relative grid place-items-center overflow-hidden bg-stage-3d', className)}>
            <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-[radial-gradient(ellipse_at_50%_100%,rgb(255_255_255/.07),transparent_70%)]"
            />
            {source && image !== 'error' && (
                <img
                    src={source}
                    alt=""
                    width={320}
                    height={320}
                    loading="lazy"
                    decoding="async"
                    onLoad={() => setImage('loaded')}
                    onError={() => setImage('error')}
                    className={cn(
                        'absolute inset-0 size-full object-contain p-2 transition-transform duration-(--ui-dur-panel) ease-standard group-hover/card:scale-[1.04] motion-reduce:group-hover/card:scale-100',
                        image !== 'loaded' && 'opacity-0'
                    )}
                />
            )}
            {(!source || image === 'error') && <Box aria-hidden="true" className="relative size-8 text-stage-ink-2 opacity-50" />}
            {source && image === 'loading' && (
                <span aria-hidden="true" className="relative size-10 animate-pulse rounded-full bg-[rgb(255_255_255/.06)] motion-reduce:animate-none" />
            )}
        </div>
    );
}

export function ModelCard({card, onOpen}: {card: LibraryCard; onOpen?: () => void}) {
    const room = card.areaCount !== undefined,
        name = cardName(card);
    return (
        <Link
            to="/models/$modelId"
            params={{modelId: card.id}}
            data-model-card={card.id}
            aria-label={name}
            onClick={onOpen}
            className="group/card relative flex h-full min-w-0 flex-col overflow-hidden rounded-control border border-line bg-panel text-left text-fg-1 no-underline
            transition-[border-color,box-shadow,translate] duration-(--ui-dur-fast) ease-standard hover:-translate-y-px hover:border-line-strong hover:shadow-e2
            outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:hover:translate-y-0"
        >
            <ModelThumb card={card} className="aspect-square" />
            <span className="flex min-w-0 flex-col gap-1 px-3 pt-2 pb-2.5">
                <span className="line-clamp-2 text-ui font-medium whitespace-normal [overflow-wrap:anywhere]">{name}</span>
                {room && (
                    <span className="text-ui-sm text-fg-3">
                        {card.category === 'grouped-room' ? t('review.stat.interiorRooms', {count: card.areaCount ?? 0}) : t('review.stat.furnishedRoom')}
                    </span>
                )}
                {!(card.available && card.thumbnail) && (
                    <span data-card-no-preview="" className="flex items-center gap-1.5 text-ui-sm text-warn">
                        <Lamp tone="warn" />
                        {t('review.lib.noPreview')}
                    </span>
                )}
            </span>
        </Link>
    );
}
