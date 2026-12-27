import {useState} from 'react';
import {NamedIcon} from './controls.tsx';
import {isLocalPreviewSource} from './preview-source.ts';
import {ImageHoverCard} from './hover-card.tsx';

/** A missing preview never breaks the source row or starts a failing magnifier loop. */
export function PreviewThumbnail({
    src,
    label,
    icon = 'room',
    className,
    ratio = 'room',
    hoverPreview = true
}: {
    src?: string | null;
    label: string;
    icon?: string;
    className: string;
    ratio?: 'room' | 'square';
    hoverPreview?: boolean;
}) {
    return <Thumbnail key={src ?? 'none'} src={src} label={label} icon={icon} className={className} ratio={ratio} hoverPreview={hoverPreview} />;
}
function Thumbnail({
    src,
    label,
    icon,
    className,
    ratio,
    hoverPreview
}: {
    src?: string | null;
    label: string;
    icon: string;
    className: string;
    ratio: 'room' | 'square';
    hoverPreview: boolean;
}) {
    const [state, setState] = useState<'loading' | 'ready' | 'missing'>(src ? 'loading' : 'missing');
    const safe = isLocalPreviewSource(src);
    // 图标垫底、图片盖满；缩略图的尺寸由调用方的 className 给，这里只管裁切，原图 144px 不许溢出。
    const thumbnail = (
        <span
            className={
                className +
                ' relative grid! place-items-center overflow-hidden bg-[var(--ui-bg-panel)] data-[preview-state=missing]:bg-[linear-gradient(135deg,var(--ui-bg-panel),var(--ui-bg-raised))] [&>svg]:absolute [&>svg]:size-6 [&>svg]:text-[var(--ui-fg-2)] [&>img]:relative [&>img]:size-full [&>img]:object-cover'
            }
            data-preview-state={safe ? state : 'missing'}
        >
            <NamedIcon name={icon} />
            {safe && state !== 'missing' && (
                <img
                    src={src}
                    alt=""
                    width={144}
                    height={ratio === 'square' ? 144 : 108}
                    loading="lazy"
                    decoding="async"
                    style={{visibility: state === 'ready' ? 'visible' : 'hidden'}}
                    onLoad={() => setState('ready')}
                    onError={() => setState('missing')}
                />
            )}
        </span>
    );
    return hoverPreview && state === 'ready' && safe && src ? (
        <ImageHoverCard src={src} title={label} ratio={ratio} fit="cover">
            {thumbnail}
        </ImageHoverCard>
    ) : (
        thumbnail
    );
}
