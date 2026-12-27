/** 灯光的选择与调整：原版 LightSettings 块画成一排灯色条（颜色、强度），名字由数值生成（颜色族 · 强度档 · 是否易坏），
 *  小字是原版名翻成的显示名（原英文名不显示，仍可搜索）。画廊是五类原版块共用的 `BlockPicker`；「以此为起点调整」展开块里每条类别设置的全部字段。 */
import {useMemo} from 'react';
import {t} from '../../../shared/i18n/i18n.ts';
import {PropertyGroup, PropertyRow} from '../../../shared/ui/property-row.tsx';
import {Switch} from '../../../shared/ui/switch.tsx';
import {toHex} from '../../../forge/lib/color-value.ts';
import {fogFamilies} from '../../../forge/map/map-fog-look.ts';
import {nativeEnvironmentLabels} from '../../../forge/map/map-environment-names.ts';
import {lightLook, type LightLook} from '../../../forge/map/map-light-look.ts';
import {nativeNumber, nativeObject, nativeObjects} from '../../../forge/map/map-native-values.ts';
import {zoneLightBrokenChanceRange, zoneLightCategories} from '../../../forge/map/map-zone-light.ts';
import type {NativeDataBlock} from '../../../forge/map/map-native-types.ts';
import type {NativeBlock} from '../../../forge/map/map-types.ts';
import {ChoiceField, NumberInput, WithBaseline, type FieldBaselineValue} from '../inspector/map-fields.tsx';
import {FogColorField} from '../level/map-environment-panel.tsx';
import {BlockPicker, type BlockCard, type BlockGroup} from './map-block-picker.tsx';
import './map-light-picker.css';

const tl = (key: string, params?: Record<string, unknown>) => t('mapEnvironment.lightLook.' + key, params as never);
const family = (key: string) => t('mapEnvironment.fogLook.family.' + key);

/** 由数值生成的可读名：「暖白 · 标准亮度 · 易坏」。 */
export function lightTitle(look: LightLook): string {
    return [family(look.family), tl('level.' + look.level), ...(look.broken ? [tl('broken')] : [])].join(' · ');
}

/** 一块示意：深色场景里每条设置一根灯色条，颜色是灯色，高度是强度。 */
export function LightTile({look}: {look: LightLook}) {
    return (
        <span className="map-light-tile" aria-hidden="true">
            {look.bars.length ? (
                look.bars.map((bar, index) => <span key={index} className="map-light-bar" style={{background: bar.color, height: bar.height + '%'}} />)
            ) : (
                <span className="map-light-off" />
            )}
            {look.broken ? <span className="map-light-broken" /> : null}
        </span>
    );
}

export interface LightOption extends BlockCard {
    look: LightLook;
}
export function lightOptions(blocks: readonly NativeDataBlock[]): LightOption[] {
    const enabled = blocks.filter(block => block.internalEnabled !== false);
    const names = nativeEnvironmentLabels(enabled, 'light');
    return enabled
        .map(block => {
            const look = lightLook(block);
            return {
                id: block.persistentID,
                look,
                title: lightTitle(look),
                name: names.get(block.persistentID)!,
                alias: String(block.name ?? block.persistentID),
                group: look.family,
                tile: <LightTile look={look} />
            };
        })
        .sort((a, b) => a.look.level - b.look.level || a.look.brightness - b.look.brightness);
}
const lightGroups: BlockGroup[] = fogFamilies.map(key => ({id: key, label: family(key), dot: <span className="map-fog-family-dot" data-family={key} />}));

/** 选灯光：`customized` 是已经以某个原版块为起点改过的灯光。 */
export function LightPicker({
    label,
    blocks,
    value,
    none,
    customized,
    onPick,
    onTune,
    onRevert
}: {
    label: string;
    blocks: readonly NativeDataBlock[];
    value: number;
    none?: {label: string};
    customized?: {changes: number; block: NativeBlock};
    onPick: (id: number) => void;
    onTune?: () => void;
    onRevert?: () => void;
}) {
    const cards = useMemo(() => lightOptions(blocks), [blocks]);
    const look = customized ? lightLook(customized.block) : undefined;
    return (
        <BlockPicker
            label={label}
            help={tl('help')}
            cards={cards}
            groups={lightGroups}
            value={value}
            searchLabel={tl('search')}
            none={none}
            customized={customized && look ? {changes: customized.changes, title: lightTitle(look), tile: <LightTile look={look} />} : undefined}
            onPick={onPick}
            onTune={onTune}
            onRevert={onRevert}
        />
    );
}

const rowKeys = ['On', 'Category', 'Chance', 'ChanceBroken', 'Color', 'IntensityMul', 'Weight'] as const;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** 和起点相比，改了几项字段（逐条设置、逐个字段数）。 */
export function lightChanges(rows: readonly NativeBlock[], base: readonly NativeBlock[]): number {
    let count = 0;
    rows.forEach((row, index) => {
        for (const key of rowKeys)
            if (
                !same(
                    key === 'Color' ? {r: nativeObject(row.Color)?.r, g: nativeObject(row.Color)?.g, b: nativeObject(row.Color)?.b} : row[key],
                    key === 'Color'
                        ? {r: nativeObject(base[index]?.Color)?.r, g: nativeObject(base[index]?.Color)?.g, b: nativeObject(base[index]?.Color)?.b}
                        : base[index]?.[key]
                )
            )
                count++;
    });
    return count;
}

const channelHex = (color: NativeBlock | undefined) => toHex((['r', 'g', 'b'] as const).map(key => nativeNumber(color?.[key]) ?? 0));
const channels = (hex: string) => ({r: parseInt(hex.slice(1, 3), 16) / 255, g: parseInt(hex.slice(3, 5), 16) / 255, b: parseInt(hex.slice(5, 7), 16) / 255});

/** 以原版灯光块为起点调整后的全部类别设置：一条设置一组，改过的行有标记、可单项恢复。 */
export function LightRows({rows, base, onCommit}: {rows: readonly NativeBlock[]; base: readonly NativeBlock[]; onCommit: (next: NativeBlock[]) => void}) {
    const edit = (index: number, patch: NativeBlock) => onCommit(rows.map((row, at) => (at === index ? {...row, ...patch} : row)));
    return (
        <div className="map-light-rows grid min-w-0" data-light-rows="">
            {rows.map((row, index) => {
                const origin = base[index],
                    mark = (key: (typeof rowKeys)[number], color = false): FieldBaselineValue | undefined =>
                        origin
                            ? {
                                  changed: color
                                      ? channelHex(nativeObject(row.Color)) !== channelHex(nativeObject(origin.Color))
                                      : !same(row[key], origin[key]),
                                  original: color ? channelHex(nativeObject(origin.Color)) : origin[key],
                                  onRestore: () => edit(index, {[key]: structuredClone(origin[key])})
                              }
                            : undefined;
                const category = nativeNumber(row.Category) ?? 0;
                return (
                    <PropertyGroup
                        key={index}
                        collapsible
                        title={tl('setting', {n: index + 1})}
                        meta={tl('category.' + category) + (row.On === false ? ' · ' + tl('off') : '')}
                        data-light-row={index}
                    >
                        <WithBaseline baseline={mark('Category')}>
                            <ChoiceField
                                label={tl('categoryField')}
                                value={String(category)}
                                choices={zoneLightCategories.map(value => ({value: String(value), label: tl('category.' + value)}))}
                                onCommit={value => edit(index, {Category: Number(value)})}
                            />
                        </WithBaseline>
                        <PropertyRow
                            label={tl('on')}
                            changed={mark('On')?.changed}
                            original={origin?.On === false ? tl('off') : tl('onValue')}
                            onRestore={mark('On')?.onRestore}
                        >
                            <Switch size="sm" inline aria-label={tl('on')} checked={row.On !== false} onCheckedChange={On => edit(index, {On})} />
                        </PropertyRow>
                        <FogColorField
                            label={tl('color')}
                            value={channelHex(nativeObject(row.Color))}
                            baseline={mark('Color', true)}
                            onCommit={value => {
                                edit(index, {Color: {...nativeObject(row.Color), ...channels(value)}});
                            }}
                        />
                        <WithBaseline baseline={mark('IntensityMul')}>
                            <NumberInput
                                label={tl('intensity')}
                                value={nativeNumber(row.IntensityMul) ?? 1}
                                min={0}
                                onCommit={IntensityMul => edit(index, {IntensityMul})}
                            />
                        </WithBaseline>
                        <WithBaseline baseline={mark('Chance')}>
                            <NumberInput
                                label={tl('chance')}
                                value={nativeNumber(row.Chance) ?? 0}
                                min={0}
                                max={1}
                                onCommit={Chance => edit(index, {Chance})}
                            />
                        </WithBaseline>
                        <WithBaseline baseline={mark('ChanceBroken')}>
                            <NumberInput
                                label={tl('chanceBroken')}
                                value={nativeNumber(row.ChanceBroken) ?? 0}
                                min={zoneLightBrokenChanceRange.minimum}
                                max={zoneLightBrokenChanceRange.maximum}
                                onCommit={ChanceBroken => edit(index, {ChanceBroken})}
                            />
                        </WithBaseline>
                        <WithBaseline baseline={mark('Weight')}>
                            <NumberInput label={tl('weight')} value={nativeNumber(row.Weight) ?? 1} min={0} onCommit={Weight => edit(index, {Weight})} />
                        </WithBaseline>
                    </PropertyGroup>
                );
            })}
        </div>
    );
}
export const lightRowsOf = (block: NativeBlock | undefined) => nativeObjects(block?.LightCategorySettings);
