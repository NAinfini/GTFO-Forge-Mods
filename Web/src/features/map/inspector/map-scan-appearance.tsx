import {scanColorModes, scanShapeKinds, scanShapeRadius, scanShapeValid, scanTextMaximumLength, setScanShape} from '../../../forge/map/map-scan-appearance.ts';
import {TextField} from './map-fields.tsx';
import type {MapScanColor, MapScanCoverage, MapScanShape, MapScanPlayers} from '../../../forge/map/map-types.ts';
import {nativeScanFacts} from '../../../forge/map/map-scan-preview.ts';
import {nativeScanPlayers} from '../../../forge/map/map-scan-coverage.ts';
import {MapSelectField} from './map-select-field.tsx';
import {NumberField} from '../../../shared/ui/number-field.tsx';
import {Button} from '../../../shared/ui/button.tsx';
import {PairCells, PropertyGroup, PropertyRow} from '../../../shared/ui/property-row.tsx';
import {ColorField} from '../../../shared/ui/color-field.tsx';
import {t} from '../../../shared/i18n/i18n.ts';

/** A field changes the same row as coverage/radius/routes. Unset colours never overwrite a preset mode. */
export function ScanAppearanceFields({
    row,
    type,
    edit,
    select
}: {
    row: MapScanCoverage | undefined;
    type: number | undefined;
    edit: (change: (row: MapScanCoverage) => void) => void;
    select?: () => void;
}) {
    const players: MapScanPlayers = row?.players ?? nativeScanPlayers(type),
        shape = row?.shape;
    const preset = nativeScanFacts.get().presets.find(p => p.id === type),
        defaults = preset?.graphics[0]?.colors ?? [];
    const radius = row?.radius ?? preset?.scanners[0]?.radius ?? 4;
    const shapeLabels: Record<MapScanShape['kind'], string> = {
        circle: t('mapInspector.scanAppearance.shapes.circle'),
        hexagon: t('mapInspector.scanAppearance.shapes.hexagon'),
        square: t('mapInspector.scanAppearance.shapes.square'),
        rectangle: t('mapInspector.scanAppearance.shapes.rectangle'),
        ellipse: t('mapInspector.scanAppearance.shapes.ellipse'),
        heart: t('mapInspector.scanAppearance.shapes.heart')
    };
    const setShape = (next: MapScanShape | undefined) => edit(base => setScanShape(base, next));
    const dimensions = (kind: MapScanShape['kind']): MapScanShape => {
        const base = {kind, width: 2 * radius, depth: 2 * radius, yaw: shape?.yaw ?? 0};
        const ratio = radius / scanShapeRadius(base);
        base.width *= ratio;
        base.depth *= ratio;
        return base;
    };
    const rangeSelect = (range: Extract<MapScanPlayers, {rule: 'range'}>, key: 'min' | 'max') => (
        <MapSelectField
            inline
            label={t('mapInspector.scanAppearance.' + key)}
            value={String(range[key])}
            items={[1, 2, 3, 4].map(n => ({
                value: String(n),
                label: String(n),
                disabled: key === 'min' ? n > range.max : n < range.min
            }))}
            onValueChange={value => {
                if (value)
                    edit(base => {
                        base.players = {...range, [key]: Number(value)};
                    });
            }}
        />
    );
    return (
        <div className="grid gap-0.5" data-scan-appearance="">
            <PropertyRow label={t('mapInspector.scanAppearance.players')}>
                <MapSelectField
                    inline
                    label={t('mapInspector.scanAppearance.players')}
                    value={players.rule}
                    items={[
                        {value: 'any', label: t('mapInspector.scanAppearance.any')},
                        {value: 'range', label: t('mapInspector.scanAppearance.range')},
                        {value: 'team', label: t('mapInspector.scanAppearance.team')}
                    ]}
                    onValueChange={rule => {
                        if (rule)
                            edit(base => {
                                base.players = rule === 'range' ? {rule, min: 1, max: 1} : {rule: rule as 'any' | 'team'};
                            });
                    }}
                />
            </PropertyRow>
            {players.rule === 'range' ? (
                <PropertyRow label={t('mapInspector.scanAppearance.range')} data-scan-player-range="">
                    <PairCells labels={[t('mapInspector.scanAppearance.min'), t('mapInspector.scanAppearance.max')]}>
                        {[rangeSelect(players, 'min'), rangeSelect(players, 'max')]}
                    </PairCells>
                </PropertyRow>
            ) : null}
            <PropertyRow label={t('mapInspector.scanAppearance.shape')}>
                <MapSelectField
                    inline
                    label={t('mapInspector.scanAppearance.shape')}
                    value={shape?.kind ?? 'native'}
                    items={[
                        {value: 'native', label: t('mapInspector.scanAppearance.shapes.native')},
                        ...scanShapeKinds.map(value => ({value, label: shapeLabels[value]}))
                    ]}
                    onValueChange={value => {
                        if (value) setShape(value === 'native' ? undefined : dimensions(value as MapScanShape['kind']));
                    }}
                />
            </PropertyRow>
            {shape ? (
                <>
                    {(shape.kind === 'rectangle' || shape.kind === 'ellipse' ? (['width', 'depth'] as const) : (['width'] as const)).map(key => (
                        <PropertyRow key={key} label={t('mapInspector.scanAppearance.' + key)}>
                            <NumberField
                                inline
                                value={shape[key]}
                                step={0.1}
                                validate={n =>
                                    scanShapeValid({...shape, [key]: n, ...(shape.kind === 'rectangle' || shape.kind === 'ellipse' ? {} : {depth: n})})
                                        ? undefined
                                        : t('mapInspector.scanAppearance.positive')
                                }
                                onValueChange={n => {
                                    if (n !== null)
                                        setShape({...shape, [key]: n, ...(shape.kind === 'rectangle' || shape.kind === 'ellipse' ? {} : {depth: n})});
                                }}
                            />
                        </PropertyRow>
                    ))}
                    <PropertyRow label={t('mapInspector.scanAppearance.yaw')}>
                        <NumberField
                            inline
                            value={(shape.yaw * 180) / Math.PI}
                            step={1}
                            onValueChange={n => {
                                if (n !== null) setShape({...shape, yaw: (n * Math.PI) / 180});
                            }}
                        />
                    </PropertyRow>
                </>
            ) : null}
            <TextField
                label={t('mapInspector.scanAppearance.text')}
                help={t('mapInspector.scanAppearance.textHelp')}
                value={row?.text ?? ''}
                maxLength={scanTextMaximumLength}
                onCommit={value =>
                    edit(base => {
                        const text = value.replace(/\s+/g, ' ').trim();
                        if (text) base.text = text;
                        else delete base.text;
                    })
                }
            />
            {select ? (
                <Button size="sm" variant="secondary" className="justify-self-start" onClick={select}>
                    {t('mapInspector.scanAppearance.edit3d')}
                </Button>
            ) : null}
            <ScanColorFields
                colors={row?.colors}
                defaults={defaults as MapScanColor[]}
                onChange={next =>
                    edit(base => {
                        if (next) base.colors = next;
                        else delete base.colors;
                    })
                }
            />
        </div>
    );
}

/** 扫描颜色（原生扫描的颜色模式 1 到 6）：没改过的模式沿用预设自己的颜色；defaults 是预设给出的颜色。 */
export function ScanColorFields({
    colors,
    defaults,
    onChange
}: {
    colors: readonly MapScanColor[] | undefined;
    defaults: readonly MapScanColor[];
    onChange: (next: MapScanColor[] | undefined) => void;
}) {
    return (
        <PropertyGroup
            collapsible
            defaultOpen={false}
            title={t('mapInspector.scanAppearance.colors')}
            meta={colors?.length ? t('mapInspector.scanAppearance.colorsChanged', {n: colors.length}) : undefined}
            data-scan-colors=""
        >
            {scanColorModes.map(mode => {
                const authored = colors?.find(c => c.mode === mode),
                    native = defaults.find(c => c.mode === mode)?.color;
                const label = t('mapInspector.scanAppearance.modes.' + mode);
                return (
                    <PropertyRow key={mode} label={label}>
                        <ColorField
                            label={label}
                            channel="alpha"
                            value={authored?.color ? [...authored.color] : native ? [...native] : undefined}
                            edited={!!authored}
                            valid={next => next.length === 4 && next.every(Number.isFinite)}
                            onCommit={next =>
                                onChange(
                                    [...(colors ?? []).filter(c => c.mode !== mode), {mode, color: next as [number, number, number, number]}].sort(
                                        (a, b) => a.mode - b.mode
                                    )
                                )
                            }
                        />
                    </PropertyRow>
                );
            })}
            <Button size="sm" variant="secondary" className="justify-self-start" disabled={!colors} onClick={() => onChange(undefined)}>
                {t('mapInspector.scanAppearance.resetColors')}
            </Button>
        </PropertyGroup>
    );
}
