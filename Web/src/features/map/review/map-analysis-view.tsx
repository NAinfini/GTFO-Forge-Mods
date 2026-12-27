import {useSyncExternalStore, type ReactNode} from 'react';
import {getLanguage, onLanguageChange, t} from '../../../shared/i18n/i18n.ts';
import {zoneBoundaries, zoneBoundaryKind, zoneRooms} from '../../../forge/map/map-placement.ts';
import {ArrowDown, Lock} from 'lucide-react';
import type {MapProject} from '../../../forge/map/map-types.ts';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {extractionRoomId} from '../../../forge/map/map-extraction.ts';

export interface RouteGraphOptions {
    project: MapProject;
    zoneId: string;
    selectZone: (id: string) => void;
    selectDoor: (id: string) => void;
}
/**
 * 路线：从出生区域到撤离一条竖直步骤列表，按侧栏宽度排，不横向滚动。一行区域，一行通往下一个区域的门；
 * 有分叉时各支往里缩一级。点一行选中那个区域或那扇门。
 */
export function RouteGraph({project, zoneId, selectZone, selectDoor}: RouteGraphOptions) {
    useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    if (!project.rooms.length) return <p className="map-help">{t('map.requireNativeEntry')}</p>;
    const boundaries = zoneBoundaries(project);
    const zoneIds = new Set(project.zones.map(zone => zone.id));
    const children = new Map<string, typeof boundaries>();
    for (const row of boundaries) if (row.parentZoneId) children.set(row.parentZoneId, [...(children.get(row.parentZoneId) ?? []), row]);
    const hasParent = new Set(boundaries.filter(row => row.parentZoneId && zoneIds.has(row.parentZoneId)).map(row => row.id));
    const rows: ReactNode[] = [],
        seen = new Set<string>();
    const walk = (id: string, depth: number) => {
        if (seen.has(id)) return;
        seen.add(id);
        const rooms = zoneRooms(project, id);
        const tags = [
            rooms.some(room => room.id === project.entryRoomId) ? t('map.entry') : '',
            rooms.some(room => room.id === extractionRoomId(project)) ? t('map.exit') : ''
        ].filter(Boolean);
        rows.push(
            <li key={'z:' + id} style={{paddingInlineStart: depth * 16}}>
                <button
                    type="button"
                    className={'map-route-step map-route-zone' + (zoneId === id ? ' active' : '')}
                    onClick={() => selectZone(id)}
                    data-route-zone={id}
                >
                    <span className="min-w-0 flex-1 truncate">{zoneTitle(project, id)}</span>
                    {tags.map(tag => (
                        <span key={tag} className="map-route-tag">
                            {tag}
                        </span>
                    ))}
                </button>
            </li>
        );
        const next = children.get(id) ?? [],
            indent = depth + (next.length > 1 ? 1 : 0);
        for (const boundary of next) {
            const door = boundary.door,
                locked = zoneBoundaryKind(project, boundary.id).kind !== 'open';
            if (door)
                rows.push(
                    <li key={'d:' + boundary.id} style={{paddingInlineStart: indent * 16}}>
                        <button type="button" className="map-route-step map-route-door" onClick={() => selectDoor(door.id)} data-route-door={door.id}>
                            {locked ? <Lock aria-hidden="true" /> : <ArrowDown aria-hidden="true" />}
                            <span className="min-w-0 flex-1 truncate">{door.name}</span>
                        </button>
                    </li>
                );
            walk(boundary.id, indent);
        }
    };
    for (const zone of project.zones) if (!hasParent.has(zone.id)) walk(zone.id, 0);
    return (
        <div id="route-graph" className="grid min-w-0 gap-2" role="group" aria-label={t('mapReview.routePreview')}>
            <ol className="map-route-steps">{rows}</ol>
        </div>
    );
}
