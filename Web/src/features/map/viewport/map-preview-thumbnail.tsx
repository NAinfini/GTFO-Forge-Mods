import {useEffect, useState} from 'react';
import {t} from '../../../shared/i18n/i18n.ts';
import type {RoomPreviewSource} from '../../../shared/render/map-room-viewer.ts';

// 图片预览不取几何；缺图保持明确，3D 由单独的按需入口打开。

export interface MapPreviewSource extends RoomPreviewSource {
    id?: string;
    geometryHash?: string;
    detail?: string;
    previewLayout?: string;
    layoutPreview?: string;
    thumbnail?: string | null;
}

export function MapPreviewThumbnail({template}: {template: Pick<MapPreviewSource, 'thumbnail'>}) {
    const [failed, setFailed] = useState(false);
    const thumbnail = template?.thumbnail;
    useEffect(() => setFailed(false), [thumbnail]);
    if (!thumbnail) return <span className="map-preview">{t('mapPreview.noThumbnail')}</span>;
    if (failed) return <span className="map-preview">{t('mapPreview.thumbnailUnavailable')}</span>;
    return (
        <span className="map-preview">
            <img src={thumbnail} alt="" width={1024} height={768} loading="lazy" decoding="async" onError={() => setFailed(true)} />
        </span>
    );
}
