import * as React from 'react';
import {HexColorPicker} from 'react-colorful';
import {t} from '../i18n/i18n.ts';
import {cn} from '../lib/utils.ts';
import {colorLook, colorValue, toHex, fromHex, type ColorChannel} from '../../forge/lib/color-value.ts';
import {Popover, PopoverContent, PopoverTitle, PopoverTrigger} from './popover.tsx';
import {PropertyRow, usePropertyControl} from './property-row.tsx';
import {NumberField} from './number-field.tsx';
import {CommitInput} from './commit-input.tsx';
import {formatNumber} from '../i18n/format.ts';
const numberText = (value: number) => (Number.isFinite(value) ? formatNumber(value, {maximumFractionDigits: 4}) : String(value));
const NUMBER_FORMAT: Intl.NumberFormatOptions = {maximumFractionDigits: 4, useGrouping: false};

/** 色样：普通颜色，亮度超过 1 时外面一圈光晕，越亮越大。 */
export function ColorSwatch({value, channel, className}: {value: readonly number[]; channel?: ColorChannel; className?: string}) {
    const look = colorLook(value, channel),
        hex = toHex(look.base),
        glow = look.brightness > 1 ? Math.min(14, 3 + look.brightness * 2) : 0;
    return (
        <span
            aria-hidden="true"
            data-color-swatch={hex}
            className={cn('inline-block size-4 shrink-0 rounded-control border border-line', className)}
            style={{
                background: hex,
                opacity: look.opacity === undefined ? undefined : Math.max(0.15, Math.min(1, look.opacity)),
                boxShadow: glow ? `0 0 ${glow}px ${hex}` : undefined
            }}
        />
    );
}
const HEX = /^#?[0-9a-f]{6}$/i;
// 最近用过的 8 个颜色只是这台浏览器的方便，读写失败（隐私窗口）就当没有。
const RECENT_KEY = 'forge.colors.recent';
function recentColors(): string[] {
    try {
        const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
        return Array.isArray(list) ? list.filter((entry): entry is string => typeof entry === 'string' && HEX.test(entry)).slice(0, 8) : [];
    } catch {
        return [];
    }
}
function rememberColor(hex: string) {
    try {
        localStorage.setItem(RECENT_KEY, JSON.stringify([hex, ...recentColors().filter(entry => entry !== hex)].slice(0, 8)));
    } catch {
        /* 存不下就不记 */
    }
}
const brightnessText = (value: number) => '×' + numberText(Math.round(value * 100) / 100);

/**
 * 模组读的浮点颜色（可以超过 1 的 HDR 颜色）：行里是色样、十六进制和亮度倍数；点开是取色、十六进制、亮度（1 = 颜色本身，
 * 越大越亮、发光越强，0 是黑）、不透明度，最下面一行是存进作品的原值，可以逐个改。取色器与十六进制只管颜色，亮度单独一格，
 * 所以 HDR 颜色不会被取色器量化掉。`brightness` 给了时亮度是另存的一项（整体颜色的亮度），不乘进颜色里。
 */
export function ColorField({
    value: stored,
    channel,
    label,
    disabled = false,
    edited = false,
    valid,
    onCommit,
    brightness,
    hdr = true,
    palette = []
}: {
    value: number[] | undefined;
    channel?: ColorChannel;
    label: string;
    disabled?: boolean;
    edited?: boolean;
    /** 本作品里已经用过的颜色（十六进制），排在最近用过的前面。 */
    palette?: readonly string[];
    valid: (value: number[]) => boolean;
    onCommit: (value: number[]) => void;
    hdr?: boolean;
    brightness?: {value: number; edited: boolean; onCommit: (value: number) => void};
}) {
    const row = usePropertyControl();
    // An empty baseline keeps native behavior. White is only the picker's starting proposal;
    // opening or closing it never writes an override or claims a sampled native color.
    const value = stored ?? (channel ? [1, 1, 1, 1] : [1, 1, 1]);
    const look = colorLook(value, brightness ? undefined : channel),
        level = brightness ? brightness.value : look.brightness,
        hex = toHex(look.base);
    const names = ['R', 'G', 'B', ...(value.length > 3 ? [channel ? t(`enemy.forgeFields.channel.${channel}`) : 'A'] : [])];
    const commit = (candidate: number[]) => {
        if (!valid(candidate)) return false;
        onCommit(candidate);
        return true;
    };
    const write = (index: number, next: number | null) => {
        if (next !== null) commit(value.map((part, at) => (at === index ? next : part)));
    };
    const [draft, setDraft] = React.useState<string | null>(null),
        [recent, setRecent] = React.useState<string[]>([]);
    const choose = (next: string) => {
        // 收下了才进「最近使用」。
        if (!pick(fromHex(next))) return;
        rememberColor(next);
        setRecent(recentColors());
    };
    // 拖动取色时只预览，松手（或键盘松键）才写进作品，一次拖动算一步撤销。
    const settle = () => {
        if (draft !== null) {
            choose(draft);
            setDraft(null);
        }
    };
    const swatches = [...new Set([...palette, ...recent].map(entry => entry.toLowerCase()))].slice(0, 12);
    const pick = (base: readonly number[]) => commit(brightness ? [...base.slice(0, 3), ...value.slice(3)] : colorValue(base, look.brightness, channel, value));
    const setLevel = (next: number | null) => {
        if (next === null) return;
        // 另存的亮度由调用方按它自己的规则检查；乘进颜色的亮度只要是有限数（模组收任意有限浮点）。
        if (brightness) brightness.onCommit(next);
        else if (Number.isFinite(next)) commit(colorValue(look.base, next, channel, value));
    };
    return (
        <Popover
            onOpenChange={open => {
                if (open) setRecent(recentColors());
            }}
        >
            <PopoverTrigger
                disabled={disabled}
                id={row?.id}
                aria-labelledby={row?.labelledBy}
                aria-label={row ? undefined : label}
                data-color-control=""
                className={cn(
                    '@container/color flex h-field w-full min-w-0 items-center gap-2 rounded-control border border-line-strong bg-raised px-1.5 text-left text-ui-sm outline-none hover:border-line-strong focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-solid focus-visible:outline-accent disabled:opacity-45 pointer-coarse:min-h-touch',
                    (edited || brightness?.edited) && 'border-accent-line'
                )}
            >
                {stored ? (
                    <>
                        <ColorSwatch
                            value={brightness ? [...look.base.map(part => part * Math.max(level, 0))] : value}
                            channel={brightness ? undefined : channel}
                        />
                        {/* The hex is never cut: in a narrow control the opacity, then the brightness, step aside (both stay in the popover). */}
                        <span className="shrink-0 font-mono text-fg-2">{hex}</span>
                        <span className="flex-1" />
                        {hdr && (
                            <span className="shrink-0 tabular-nums text-fg-3 @max-[8.5rem]/color:hidden" data-color-brightness={level}>
                                {brightnessText(level)}
                            </span>
                        )}
                        {look.opacity !== undefined && (
                            <span className="shrink-0 tabular-nums text-fg-3 @max-[11rem]/color:hidden" data-color-opacity={look.opacity}>
                                {numberText(look.opacity * 100)}%
                            </span>
                        )}
                    </>
                ) : (
                    // 没设颜色时同一种写法：空心色样占住色样的位置，后面一句「设置颜色」，不换成另一种按钮。
                    <>
                        <span aria-hidden="true" className="inline-block size-4 shrink-0 rounded-control border border-dashed border-fg-4" />
                        <span data-color-unset="" className="min-w-0 flex-1 truncate text-fg-3">
                            {t('enemy.setColor')}
                        </span>
                    </>
                )}
            </PopoverTrigger>
            <PopoverContent align="end" className="w-72 gap-1.5" data-color-editor="">
                <PopoverTitle>{label}</PopoverTitle>
                <div
                    aria-hidden="true"
                    className="relative flex h-10 items-center justify-end rounded-control border border-line px-2 font-mono text-ui-sm"
                    style={{
                        background: hex,
                        boxShadow: level > 1 ? `0 0 ${Math.min(24, 4 + level * 3)}px ${hex}` : undefined,
                        color: look.base.reduce((sum, part) => sum + part, 0) > 1.6 ? '#000' : '#fff'
                    }}
                >
                    {brightnessText(level)}
                </div>
                {/* 取色只管颜色本身（饱和度、明度、色相）；亮度倍数与不透明度各有一格，HDR 值不会被取色器量化。 */}
                <div onPointerUp={settle} onKeyUp={settle} onBlur={settle}>
                    <HexColorPicker
                        color={draft ?? hex}
                        onChange={setDraft}
                        aria-label={t('enemy.pickColor')}
                        data-color-picker=""
                        className="forge-color-picker"
                    />
                </div>
                {swatches.length > 0 && (
                    <div className="flex flex-wrap gap-1" data-color-recent="">
                        {swatches.map(entry => (
                            <button
                                key={entry}
                                type="button"
                                title={entry}
                                aria-label={entry}
                                onClick={() => choose(entry)}
                                className="size-5 rounded-control border border-line-strong outline-none hover:border-fg-2 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-focus"
                                style={{background: entry}}
                            />
                        ))}
                    </div>
                )}
                <PropertyRow label={t('enemy.colorHex')}>
                    <CommitInput
                        value={hex}
                        label={t('enemy.colorHex')}
                        className="font-mono"
                        problem={text => (HEX.test(text.trim()) ? null : t('enemy.colorHexProblem'))}
                        commit={text => {
                            const clean = text.trim();
                            choose((clean.startsWith('#') ? clean : '#' + clean).toLowerCase());
                        }}
                    />
                </PropertyRow>
                {hdr && (
                    <PropertyRow label={t('enemy.colorBrightnessLabel')} help={t('enemy.hdrColorHelp')}>
                        <NumberField inline value={level} unit="×" step={0.1} smallStep={0.01} largeStep={1} format={NUMBER_FORMAT} onValueChange={setLevel} />
                    </PropertyRow>
                )}
                {look.opacity !== undefined && (
                    <PropertyRow label={t('enemy.colorOpacityLabel')} help={t('enemy.colorOpacityHelp')}>
                        <NumberField
                            inline
                            value={look.opacity * 100}
                            unit="%"
                            step={5}
                            largeStep={25}
                            format={NUMBER_FORMAT}
                            onValueChange={next => write(3, next === null ? null : next / 100)}
                        />
                    </PropertyRow>
                )}
                <details className="mt-1 min-w-0 border-t border-line pt-1.5" data-color-raw="">
                    <summary className="cursor-pointer text-label text-fg-3">{t('enemy.colorRaw')}</summary>
                    <div className={cn('grid min-w-0 gap-1', value.length > 3 ? 'grid-cols-4' : 'grid-cols-3')}>
                        {value.map((part, index) => (
                            <label key={index} className="grid min-w-0 gap-0.5 text-label text-fg-3">
                                {names[index]}
                                <NumberField
                                    inline
                                    value={part}
                                    step={0.01}
                                    largeStep={0.1}
                                    format={NUMBER_FORMAT}
                                    onValueChange={next => write(index, next)}
                                />
                            </label>
                        ))}
                    </div>
                </details>
            </PopoverContent>
        </Popover>
    );
}
