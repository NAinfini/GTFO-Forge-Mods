/** 雾的选择器：每个原版雾画成一块示意（颜色、整体浓度、低处或高处加浓层、有毒、流动），名字由数值生成，
 *  按颜色分组，可按浓度、有毒筛选，也能搜原英文名。画廊本身是五类原版块共用的 `BlockPicker`。 */
import {useMemo, useState} from 'react';
import {Biohazard, Wind} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {cn} from '../../../shared/lib/utils.ts';
import {ToggleGroup, ToggleGroupItem} from '../../../shared/ui/toggle-group.tsx';
import {Toggle} from '../../../shared/ui/toggle.tsx';
import {nativeEnvironmentLabels} from '../../../forge/map/map-environment-names.ts';
import {fogFamilies, fogLook, type FogLook} from '../../../forge/map/map-fog-look.ts';
import type {NativeDataBlock} from '../../../forge/map/map-native-types.ts';
import {BlockPicker, type BlockCard, type BlockGroup} from './map-block-picker.tsx';
import './map-fog-picker.css';

const tl = (key: string, params?: Record<string, unknown>) => t('mapEnvironment.fogLook.' + key, params as never);
const metres = (value: number) => (value > 0 ? '+' : value < 0 ? '−' : '') + Number(Math.abs(value).toFixed(1)) + ' m';

/** 由数值生成的可读名：「冷白 · 淡雾 · 低处加浓 −3 m · 有毒」。 */
export function fogTitle(look: FogLook): string {
    const parts = [tl('family.' + look.family)];
    if (look.strength > 0) parts.push(tl('strength.' + look.strength));
    if (look.layer)
        parts.push(
            tl(look.strength > 0 ? 'layer.' + look.layer.side + '.' + look.layer.strength : 'only.' + look.layer.side, {height: metres(look.layer.height)})
        );
    if (!look.strength && !look.layer) parts.push(tl('strength.0'));
    if (look.toxic) parts.push(tl('toxic'));
    return parts.join(' · ');
}

/** 一块示意：深色场景上铺雾色，整体浓度是不透明度；加浓层画在雾面以下（或以上），雾面高度按 −10…+10 m 摆。 */
export function FogTile({look, className}: {look: FogLook; className?: string}) {
    const line = look.layer ? Math.min(88, Math.max(12, 50 - look.layer.height * 4)) : null;
    return (
        <span className={cn('map-fog-tile', className)} aria-hidden="true" style={{'--fog': look.color} as React.CSSProperties}>
            <span className="map-fog-tile-base" style={{opacity: look.base}} />
            {look.layer && line !== null ? (
                <span
                    className="map-fog-tile-layer"
                    data-side={look.layer.side}
                    style={look.layer.side === 'down' ? {top: line + '%', bottom: 0, opacity: look.boost} : {top: 0, height: line + '%', opacity: look.boost}}
                />
            ) : null}
            {look.layer && line !== null ? <span className="map-fog-tile-line" style={{top: line + '%'}} /> : null}
            <span className="map-fog-tile-marks">
                {look.toxic ? <Biohazard /> : null}
                {look.fast ? <Wind /> : null}
            </span>
        </span>
    );
}

export interface FogOption extends BlockCard {
    block: NativeDataBlock;
    look: FogLook;
}
export function fogOptions(blocks: readonly NativeDataBlock[]): FogOption[] {
    const enabled = blocks.filter(block => block.internalEnabled !== false);
    const names = nativeEnvironmentLabels(enabled, 'fog');
    return enabled
        .map(block => {
            const look = fogLook(block);
            return {
                id: block.persistentID,
                block,
                look,
                title: fogTitle(look),
                name: names.get(block.persistentID)!,
                alias: String(block.name ?? block.persistentID),
                group: look.family,
                tile: <FogTile look={look} />
            };
        })
        .sort((a, b) => a.look.strength - b.look.strength || (a.look.layer?.height ?? 0) - (b.look.layer?.height ?? 0));
}

const fogGroups: BlockGroup[] = fogFamilies.map(family => ({
    id: family,
    label: tl('family.' + family),
    dot: <span className="map-fog-family-dot" data-family={family} />
}));

type StrengthFilter = 'all' | 'light' | 'medium' | 'heavy';
const strengthMatch: Record<StrengthFilter, (look: FogLook) => boolean> = {
    all: () => true,
    light: look => look.strength <= 2,
    medium: look => look.strength === 3,
    heavy: look => look.strength === 4
};

/** 侧栏里的一行：示意 + 生成名，点开是雾样画廊。`none` 是画廊第一张（「保持不变」「自定义」等）。 */
export function FogPicker({
    label,
    options,
    value,
    none,
    customized,
    onPick,
    onTune,
    onRevert
}: {
    label: string;
    options: readonly FogOption[];
    value: number;
    none?: {label: string; look?: FogLook};
    /** 已经以某个原版雾为起点改过：显示「改了 N 项」与一键回到原版。 */ customized?: {changes: number; look: FogLook};
    onPick: (id: number) => void;
    onTune?: () => void;
    onRevert?: () => void;
}) {
    const [strength, setStrength] = useState<StrengthFilter>('all'),
        [toxic, setToxic] = useState(false);
    const accept = useMemo(
        () => (card: BlockCard) => {
            const look = (card as FogOption).look;
            return strengthMatch[strength](look) && (!toxic || look.toxic);
        },
        [strength, toxic]
    );
    return (
        <BlockPicker
            label={label}
            help={tl('help')}
            cards={options}
            groups={fogGroups}
            value={value}
            searchLabel={tl('search')}
            accept={accept}
            none={none ? {label: none.label, tile: none.look ? <FogTile look={none.look} /> : undefined} : undefined}
            customized={customized ? {changes: customized.changes, title: fogTitle(customized.look), tile: <FogTile look={customized.look} />} : undefined}
            extraFilters={
                <div className="flex flex-wrap items-center gap-1">
                    <ToggleGroup
                        size="sm"
                        variant="segmented"
                        value={[strength]}
                        onValueChange={next => {
                            if (next[0]) setStrength(next[0] as StrengthFilter);
                        }}
                        aria-label={tl('strengthFilter')}
                    >
                        {(['all', 'light', 'medium', 'heavy'] as const).map(key => (
                            <ToggleGroupItem key={key} value={key}>
                                {tl('filter.' + key)}
                            </ToggleGroupItem>
                        ))}
                    </ToggleGroup>
                    <Toggle size="sm" pressed={toxic} onPressedChange={setToxic} aria-label={tl('toxic')}>
                        <Biohazard />
                        {tl('toxic')}
                    </Toggle>
                </div>
            }
            onPick={onPick}
            onTune={onTune}
            onRevert={onRevert}
        />
    );
}
