// Inspector rows composed from Mantine inputs. Values are stored as the document stores them (metres, sRGB 0..1
// colour arrays); `scale` converts for display (e.g. metres shown as millimetres).
import { ColorInput, ColorPicker, ColorSwatch, Group, NumberInput, Popover, Text, Tooltip, UnstyledButton, type NumberInputProps } from '@mantine/core';
import { IconRefresh } from '@tabler/icons-react';
import { useRef, type CSSProperties, type ReactNode } from 'react';
import type { ColorSlot } from '../protocol';
import { PlayerToggle } from './PlayerColors';
import { useSwatches } from '../library';
import { t } from '../i18n';

/** A labelled control; the label also names the group, so assistive tools and AI control find the control by it. The
 *  label sits in a column beside the control, or above it when the panel is narrow (styles.css). `changed` marks a value
 *  that is not the default (a dot before the label; the right panel's 只看已改 keeps these), and `onReset` puts the default
 *  back from the button after the label. The right panel's search matches the label (`data-label`). */
export function Field({ label, changed, onReset, children }: { label: string; changed?: boolean; onReset?: () => void; children: ReactNode }) {
  return (
    <div className="field" role="group" aria-label={label} data-label={label.toLowerCase()} data-changed={changed || undefined}>
      <span className="field-label">
        {changed && <span className="mod-dot" />}
        {label}
        {changed && onReset && (
          <Tooltip label={t('fields.reset')}>
            <UnstyledButton className="field-reset" aria-label={`${t('fields.reset')}: ${label}`} onClick={onReset}>
              <IconRefresh size={12} />
            </UnstyledButton>
          </Tooltip>
        )}
      </span>
      <div className="field-control">{children}</div>
    </div>
  );
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The `changed` and `onReset` of a Field whose default is `def`: `<Field label={…} {...resetTo(v, def, set)}>`. An unset value
 *  (undefined) is the default. */
export const resetTo = <T,>(value: T, def: T, set: (v: T) => void) => ({ changed: value !== undefined && !same(value, def), onReset: () => set(structuredClone(def)) });

const AXIS_COLOR = ['var(--x)', 'var(--y)', 'var(--z)', 'var(--dust)'];

interface NumProps extends Omit<NumberInputProps, 'value' | 'onChange'> {
  value: number;
  onChange: (v: number) => void;
  scale?: number;
  axis?: number;
  label?: string;
}

export function Num({ value, onChange, scale = 1, axis, label, decimalScale = 2, ...rest }: NumProps) {
  return (
    <NumberInput
      value={+(value * scale).toFixed(decimalScale)}
      decimalScale={decimalScale}
      onChange={(v) => typeof v === 'number' && onChange(v / scale)}
      leftSection={
        label && (
          <Text size="xs" fw={700} ff="monospace" style={{ color: AXIS_COLOR[axis ?? 3] }}>
            {label}
          </Text>
        )
      }
      leftSectionWidth={label ? 18 : undefined}
      styles={{ input: { fontFamily: 'var(--mantine-font-family-monospace)', paddingRight: rest.hideControls ? 4 : undefined } }}
      {...rest}
    />
  );
}

export function Vec({ value, onChange, labels = ['X', 'Y', 'Z', 'W'], ...rest }: Omit<NumProps, 'value' | 'onChange'> & { value: number[]; onChange: (v: number[]) => void; labels?: string[] }) {
  return (
    <div className="vec" data-n={value.length} style={{ gridTemplateColumns: `repeat(${value.length}, minmax(0, 1fr))` }}>
      {value.map((v, i) => (
        <Num key={i} axis={i} label={labels[i]} hideControls value={v} onChange={(n) => onChange(value.map((o, j) => (j === i ? n : o)))} {...rest} />
      ))}
    </div>
  );
}

/** A number and its slider in one bar: the bar fills to the value; dragging across it sets the value, a click types it.
 *  `unit` (" mm", "°", "%") follows the number. */
export function Slider({
  value,
  onChange,
  min = 0,
  max = 1,
  step = 0.01,
  unit = '',
  mixed,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  /** The things edited at once differ here: the number reads 混合 until one value is set for all. */
  mixed?: boolean;
}) {
  const digits = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
  const places = Math.max(0, Math.min(6, -Math.floor(Math.log10(step))));
  const bar = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; moved: boolean } | null>(null);
  const at = (x: number) => {
    const r = bar.current!.getBoundingClientRect();
    const v = min + Math.min(1, Math.max(0, (x - r.left) / r.width)) * (max - min);
    return +Math.min(max, Math.max(min, Math.round(v / step) * step)).toFixed(places);
  };
  const fill = mixed ? 0 : (Math.min(max, Math.max(min, value)) - min) / (max - min || 1);
  return (
    <div
      ref={bar}
      className="numbar"
      role="slider"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={mixed ? undefined : value}
      style={{ ['--fill' as string]: fill } as CSSProperties}
      onPointerDown={(e) => {
        if (e.button !== 0 || e.target === document.activeElement) return;
        drag.current = { x: e.clientX, moved: false };
        e.currentTarget.setPointerCapture(e.pointerId);
        e.preventDefault();
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || (!d.moved && Math.abs(e.clientX - d.x) < 3)) return;
        d.moved = true;
        onChange(at(e.clientX));
      }}
      onPointerUp={() => {
        const d = drag.current;
        drag.current = null;
        if (d && !d.moved) bar.current?.querySelector('input')?.select();
      }}
    >
      {mixed ? (
        <NumberInput hideControls value="" placeholder={t('fields.mixed')} min={min} max={max} decimalScale={digits} onChange={(v) => typeof v === 'number' && onChange(v)} />
      ) : (
        <Num hideControls value={value} min={min} max={max} step={step * 10} decimalScale={digits} suffix={unit} onChange={onChange} />
      )}
    </div>
  );
}

const toHex = (c: number[], alpha: boolean) =>
  '#' +
  c
    .slice(0, alpha ? 4 : 3)
    .map((v) =>
      Math.round(Math.min(1, Math.max(0, v ?? 1)) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
const fromHex = (h: string) => (h.slice(1).match(/../g) ?? []).map((x) => parseInt(x, 16) / 255);

/** Colour as a 0..1 array. `rgb` adds two-decimal R/G/B boxes with ±0.1 steppers; `alpha` edits the 4th component; `slot`
 * adds the button that lets players change this colour in game; `swatch` shows only the colour, which opens the picker
 * (for rows of several colours). */
export function Color({
  value,
  onChange,
  rgb,
  alpha,
  slot,
  swatch,
  mixed,
}: {
  value: number[];
  onChange: (v: number[]) => void;
  rgb?: boolean;
  alpha?: boolean;
  slot?: ColorSlot;
  swatch?: boolean;
  /** The things edited at once differ here: the field reads 混合 until one colour is set for all. */
  mixed?: boolean;
}) {
  // The active palette (library.ts) is offered under the picker.
  const swatches = useSwatches();
  const set = (hex: string) => {
    const c = fromHex(hex);
    if (c.length < 3) return;
    onChange(alpha ? [c[0], c[1], c[2], c[3] ?? value[3] ?? 1] : value.length > 3 ? [c[0], c[1], c[2], value[3]] : c.slice(0, 3));
  };
  if (swatch)
    return (
      <Popover position="bottom" withArrow shadow="md">
        <Popover.Target>
          <UnstyledButton className="swatch-btn" aria-label={toHex(value, !!alpha)}>
            <ColorSwatch color={toHex(value, !!alpha)} size={22} radius="sm" />
          </UnstyledButton>
        </Popover.Target>
        <Popover.Dropdown p={8}>
          <ColorPicker format={alpha ? 'hexa' : 'hex'} value={toHex(value, !!alpha)} onChange={set} onChangeEnd={set} swatches={swatches} swatchesPerRow={8} />
        </Popover.Dropdown>
      </Popover>
    );
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      {/* Mantine 8's picker calls onChange with the colour before the latest move (its state updater runs after the
          call), so a single click or the end of a drag never arrived; onChangeEnd carries the picked colour. */}
      <Group gap={6} wrap="nowrap">
        <ColorInput
          style={{ flex: 1 }}
          format={alpha ? 'hexa' : 'hex'}
          value={mixed ? '' : toHex(value, !!alpha)}
          placeholder={mixed ? t('fields.mixed') : undefined}
          onChange={set}
          onChangeEnd={set}
          withEyeDropper={false}
          swatches={swatches}
          swatchesPerRow={8}
        />
        {slot && <PlayerToggle slot={slot} value={value} />}
      </Group>
      {rgb && <Vec value={value.slice(0, 3)} labels={['R', 'G', 'B']} min={0} step={0.1} onChange={(v) => onChange(value.length > 3 ? [...v, value[3]] : v)} />}
    </div>
  );
}
