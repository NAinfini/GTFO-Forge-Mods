import {useEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import * as THREE from 'three';
import type {MapView} from '../../shared/render/map-view.ts';
import {createMapFogOverlay, type FogReferenceBounds} from '../../shared/render/map-fog-overlay.ts';
import {renderFogReferenceSurface} from '../../shared/render/map-fog-reference.ts';
import {fogWorldHeight} from '../../forge/map/map-fog-preview.ts';
import {guideFogPreview} from '../../forge/level-guide/guide-fog.ts';
import {t} from '../../shared/i18n/i18n.ts';
import type {ReadyGuideTerrain} from '../../forge/level-guide/guide-terrain.ts';
import {formatNumber} from './map-format.ts';
import {useGuideFogInput} from './guide-fog-summary.ts';
import {Checkbox} from '../../shared/ui/checkbox.tsx';
import {SelectField} from '../../shared/ui/select.tsx';

const copy = (key: string) => t('levelGuide.levelGuideMap.fog.' + key);
/** The guide scene knows each zone's extent, so the surface spans the visible zones. */
function fogBounds(zoneBounds: ReadonlyMap<string, THREE.Box3>, zones: readonly string[]): FogReferenceBounds | null {
    const box = new THREE.Box3();
    for (const zone of zones) {
        const bounds = zoneBounds.get(zone);
        if (bounds) box.union(bounds);
    }
    return box.isEmpty() ? null : {minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z};
}

/**
 * Reference fog surface for one guide dimension. A stage is offered only when its final height resolves against the exact
 * terrain generation's measured ground; with no such stage, or no terrain to draw on, `children` receives null and the
 * fog tab does not exist.
 */
export function GuideMapFog({
    view,
    terrain,
    dimension,
    visible,
    zoneBounds,
    children
}: {
    view: MapView;
    terrain: ReadyGuideTerrain;
    dimension: number;
    visible: ReadonlySet<string>;
    zoneBounds: ReadonlyMap<string, THREE.Box3>;
    children: (controls: ReactNode | null) => ReactNode;
}) {
    const input = useGuideFogInput();
    const [enabled, setEnabled] = useState(false),
        [selection, setSelection] = useState('initial');
    const projection = useMemo(() => {
        if (!input) return null;
        try {
            return guideFogPreview(terrain, input.data, input.library, dimension);
        } catch {
            return null;
        }
    }, [input, terrain, dimension]);
    const groundY = projection?.groundY ?? null;
    const stages = useMemo(
        () =>
            (projection?.stages ?? []).flatMap(row => {
                if (row.dimension !== projection?.dimension || row.delay === null || row.duration === null || row.delay < 0 || row.duration < 0) return [];
                const seconds = row.delay + row.duration,
                    height = fogWorldHeight(row, seconds, groundY);
                return height === null ? [] : [{row, seconds, height}];
            }),
        [projection, groundY]
    );
    const chosen = stages.find(entry => entry.row.id === selection) ?? stages[0];
    const visibleKey = [...visible].join('|');
    const bounds = useMemo(() => fogBounds(zoneBounds, visibleKey ? visibleKey.split('|') : []), [zoneBounds, visibleKey]);
    const overlay = useRef<ReturnType<typeof createMapFogOverlay> | null>(null);
    useEffect(() => {
        const layer = createMapFogOverlay(view.scene);
        overlay.current = layer;
        return () => {
            layer.dispose();
            overlay.current = null;
        };
    }, [view]);
    useEffect(() => {
        const layer = overlay.current;
        if (!layer) return;
        renderFogReferenceSurface(layer, view, projection, chosen?.row, chosen?.seconds ?? 0, bounds, enabled && !!chosen);
    }, [view, projection, chosen, bounds, enabled]);
    if (!projection || !chosen || bounds === null) return children(null);
    const groups = {
        initial: copy('initial'),
        door: copy('door'),
        terminal: copy('terminal'),
        objective: copy('objective'),
        scan: copy('scan'),
        world: copy('world'),
        behavior: copy('behavior')
    };
    return children(
        <div className="grid gap-2 pt-2 text-ui-sm">
            <label className="flex items-center gap-2">
                <Checkbox checked={enabled} aria-label={copy('showSurface')} onCheckedChange={checked => setEnabled(checked === true)} /> {copy('showSurface')}
            </label>
            <div className="grid gap-1">
                <span>{copy('stage')}</span>
                <SelectField
                    className="max-w-full"
                    label={copy('stage')}
                    value={chosen.row.id}
                    onValueChange={setSelection}
                    items={stages.map(({row}, index) => ({
                        value: row.id,
                        label:
                            groups[row.group] +
                            (index ? ' ' + index : '') +
                            (row.command ? ' · ' + row.command : '') +
                            ' · ' +
                            formatNumber(row.target!.height) +
                            ' m'
                    }))}
                />
            </div>
        </div>
    );
}
