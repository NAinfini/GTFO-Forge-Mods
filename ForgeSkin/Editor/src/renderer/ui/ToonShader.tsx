// The shader choice of a material and the toon shader's parameters, shared by the weapon and the character material panels: a material is
// drawn with the game's lighting (`lit`) or ForgeCore's toon shader, whose parameters are read from the shader itself (toon.ts). Both take
// several materials at once (the character list's picks): a value they do not share reads 混合, and a change goes to all of them.
import { SegmentedControl } from '@mantine/core';
import { t } from '../i18n';
import { Section } from './Features';
import { Color, Field, Slider } from './fields';
import { TOON_GROUPS, type MaterialShader, type ToonGroup } from './toon';

/** The shader of the materials edited; null when they differ (none of the two is lit up). */
export function ShaderSelect({ value, onChange }: { value: MaterialShader | null; onChange: (shader: MaterialShader) => void }) {
  return (
    <SegmentedControl
      size="xs"
      fullWidth
      aria-label={t('shader.label')}
      data={[
        { value: 'lit', label: t('shader.lit') },
        { value: 'toon', label: t('shader.toonName') },
      ]}
      value={value ?? ''}
      onChange={(v) => onChange(v as MaterialShader)}
    />
  );
}

type Values = Record<string, number[] | null> | null | undefined;
const same = (a: number[], b: number[]) => a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < 1e-6);

/** The toon parameters of one or several materials, one section per group (`only` some groups): each at its value, or the shader's
 * default until moved; a moved one has the field's reset, `onChange(name, null)`, which puts the default back on all of them. */
export function ToonParams({ values, only, onChange }: { values: Values[]; only?: ToonGroup[]; onChange: (name: string, value: number[] | null) => void }) {
  const group = (g: (typeof TOON_GROUPS)[number]) =>
    g.params.map((p) => {
      const def = p.kind === 'colour' ? p.default : [p.default];
      const each = values.map((v) => v?.[p.name] ?? def);
      const mixed = each.some((v) => !same(v, each[0]));
      const changed = values.some((v) => !!v?.[p.name]);
      return (
        <Field key={p.name} label={t(`shader.toon.${p.name}`)} changed={changed} onReset={() => onChange(p.name, null)}>
          {p.kind === 'colour' ? (
            <Color value={each[0]} mixed={mixed} onChange={(v) => onChange(p.name, v)} />
          ) : (
            <Slider value={each[0][0]} mixed={mixed} min={p.min} max={p.max} step={p.step} onChange={(v) => onChange(p.name, [v])} />
          )}
        </Field>
      );
    });
  return (
    <>
      {TOON_GROUPS.filter((g) => !only || only.includes(g.key)).map((g) => (
        <Section key={g.key} id={`toon-${g.key}`} title={t(`shader.toon.${g.key}`)}>
          {group(g)}
        </Section>
      ))}
    </>
  );
}
