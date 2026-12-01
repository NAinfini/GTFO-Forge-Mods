import { ActionIcon, Button, Checkbox, Group, SegmentedControl, Select, Switch, TextInput, Tooltip } from '@mantine/core';
import { IconBox, IconDeviceDesktop, IconPaperclip, IconPlus, IconRotate, IconRun, IconSparkles, IconSphere, IconTrash, IconWind, IconX } from '@tabler/icons-react';
import { CHARM_DEFAULTS, maxSegments, type CharmSettings } from '../viewport/charm';
import { newHologram } from '../hologram';
import { FontPicker } from './FontPicker';
import { attachmentMaterial, triggersFor, type Attachment, type CatalogItem, type Screen, type ScreenSource, type Trigger, type TriggerEffect } from '../protocol';
import { isBounded, isPercent, screenDigits } from '../frames';
import { attachmentName, newCharm, useItem, useStore } from '../store';
import { PartLivery } from './LiveryPanel';
import { PartLayers } from './DynamicInspector';
import { removeEffect } from '../playerColors';
import { previewEvents, type CharmMotion } from '../viewport/refs';
import { poseOnMount } from '../viewport/ModalTransform';
import { Color, Field, Num, resetTo, Slider, Vec } from './fields';
import { SelectionLayout } from './SelectionLayout';
import { Advanced, FEATURE, Info, InspHead, KindGrid, Section } from './Features';
import { ShapeSection } from './ShapePanel';
import { AttachmentMotions } from './MotionRows';
import { partLabel, t } from '../i18n';
import { pieceLabel } from '../pieces';

const SOURCES: { value: ScreenSource; label: string }[] = [
  {
    value: 'ammoClip',
    get label() {
      return t('attachInspector.k1');
    },
  },
  {
    value: 'ammoReserve',
    get label() {
      return t('attachInspector.k2');
    },
  },
  {
    value: 'ammoTotal',
    get label() {
      return t('attachInspector.k3');
    },
  },
  {
    value: 'kills',
    get label() {
      return t('attachInspector.k4');
    },
  },
  {
    value: 'damageDealt',
    get label() {
      return t('attachInspector.damageDealt');
    },
  },
  {
    value: 'damageDealtAll',
    get label() {
      return t('attachInspector.damageDealtAll');
    },
  },
  {
    value: 'damageTaken',
    get label() {
      return t('attachInspector.damageTaken');
    },
  },
  {
    value: 'accuracy',
    get label() {
      return t('attachInspector.accuracy');
    },
  },
  {
    value: 'health',
    get label() {
      return t('attachInspector.health');
    },
  },
  {
    value: 'infection',
    get label() {
      return t('attachInspector.infection');
    },
  },
  {
    value: 'static',
    get label() {
      return t('attachInspector.k5');
    },
  },
];

/** What 自动 picks for this weapon, or that the weapon's ammo is unknown here. */
function autoDigits(s: Screen, item: CatalogItem | undefined): string {
  const { digits, max } = screenDigits(s, item);
  if (s.source === 'kills') return t('attachInspector.autoKills');
  if (isPercent(s.source)) return t('attachInspector.autoPercent');
  if (!isBounded(s.source)) return t('attachInspector.autoDamage');
  return max != null ? t('attachInspector.autoDigits', { v0: max, v1: digits }) : t('attachInspector.autoUnknown', { v0: digits });
}

type BorderStyle = NonNullable<Screen['borderStyle']>;
const BORDER_STYLES: BorderStyle[] = ['solid', 'corners', 'double', 'notched', 'ticks'];

const HOLO = newHologram();

/** A hologram's look: flicker, how much light it gives and a lit outline; `more`: a second colour up the model and scanlines. */
function HologramFields({ a, up, more }: { a: Attachment; up: (fn: (a: Attachment) => void, key?: string) => void; more?: boolean }) {
  const h = a.hologram!;
  const set = (fn: (h: NonNullable<Attachment['hologram']>) => void, key?: string) => up((x) => void (x.hologram && fn(x.hologram)), key);
  const fx = !!a.mesh;
  if (!more)
    return (
      <>
        <Field label={t('hologram.opacity')} {...resetTo(h.opacity ?? HOLO.opacity, HOLO.opacity, (v) => set((x) => void (x.opacity = v), 'opacity'))}>
          <Slider value={h.opacity ?? 1} min={0} max={1} onChange={(v) => set((x) => void (x.opacity = v), 'opacity')} />
        </Field>
        <Field label={t('hologram.flicker')} {...resetTo(h.flicker ?? HOLO.flicker, HOLO.flicker, (v) => set((x) => void (x.flicker = v), 'flicker'))}>
          <Slider value={h.flicker ?? 0.3} min={0} max={1} onChange={(v) => set((x) => void (x.flicker = v), 'flicker')} />
        </Field>
        {fx && (
          <Field label={t('hologram.edgeGlow')} {...resetTo(h.edgeGlow ?? HOLO.edgeGlow, HOLO.edgeGlow, (v) => set((x) => void (x.edgeGlow = v), 'edge'))}>
            <Slider value={h.edgeGlow ?? 0} min={0} max={1} onChange={(v) => set((x) => void (x.edgeGlow = v), 'edge')} />
          </Field>
        )}
      </>
    );
  return (
    <>
      {fx && (
        <>
          <div className="switch-row" style={{ marginTop: 8 }}>
            <Switch
              color="cyan"
              label={t('hologram.ramp')}
              checked={!!h.color2}
              onChange={(e) => {
                const on = e.currentTarget.checked;
                set((x) => void (x.color2 = on ? [1, 0.35, 0.85] : null));
              }}
            />
            <Info label={t('hologram.rampInfo')} />
          </div>
          {h.color2 && (
            <Field label={t('hologram.topColor')}>
              <Color value={h.color2.map((x) => x ?? 1)} onChange={(c) => set((x) => void (x.color2 = c.slice(0, 3)), 'color2')} />
            </Field>
          )}
          <Field label={t('hologram.scanlines')} {...resetTo(h.scanlines ?? HOLO.scanlines, HOLO.scanlines, (v) => set((x) => void (x.scanlines = v), 'scan'))}>
            <Slider value={h.scanlines ?? 0} min={0} max={1} onChange={(v) => set((x) => void (x.scanlines = v), 'scan')} />
          </Field>
        </>
      )}
    </>
  );
}

/** Attachment effects: flash the emission or show the attachment for a few seconds when a game event happens. */
function Effects({ a }: { a: Attachment }) {
  const triggers = triggersFor(useItem()).filter((x) => x.value !== 'always');
  const { updateAttachment } = useStore.getState();
  const effects = (a.effects ?? []).filter((e): e is TriggerEffect => !!e);
  const up = (i: number, fn: (e: TriggerEffect) => void, key?: string) => updateAttachment(a.id!, (x) => void fn(x.effects![i]!), key && `${a.id}-fx${i}-${key}`);
  const add = () => updateAttachment(a.id!, (x) => void (x.effects = [...(x.effects ?? []), { trigger: 'kill', action: 'flash', color: [1, 0.3, 0.2], intensity: 4, seconds: 0.4 }]));
  if (!effects.length) return <Section title={t('attachInspector.k11')} add={{ label: t('attachInspector.k12'), hint: t('attachInspector.k13'), onClick: add }} />;
  return (
    <Section
      title={t('attachInspector.k11')}
      info={t('attachInspector.k13')}
      actions={
        <Button size="compact-xs" variant="subtle" color="gray" leftSection={<IconPlus size={12} />} onClick={add}>
          {t('attachInspector.k12')}
        </Button>
      }
    >
      {effects.map((e, i) => (
        <div key={i} className="effect">
          <Group gap={6} wrap="nowrap">
            <Select style={{ flex: 1 }} value={e.trigger ?? 'kill'} data={triggers} allowDeselect={false} onChange={(v) => v && up(i, (x) => void (x.trigger = v as Trigger))} />
            <ActionIcon variant="subtle" color="gray" size="sm" aria-label={t('attachInspector.k17')} onClick={() => useStore.getState().edit((d) => removeEffect(d, a.id!, i))}>
              <IconX size={13} />
            </ActionIcon>
          </Group>
          <Group gap={6} mt={6} wrap="nowrap">
            <SegmentedControl
              style={{ flex: 1 }}
              size="xs"
              value={e.action ?? 'flash'}
              data={[
                {
                  value: 'flash',
                  get label() {
                    return t('attachInspector.k14');
                  },
                },
                {
                  value: 'show',
                  get label() {
                    return t('attachInspector.k15');
                  },
                },
              ]}
              onChange={(v) => up(i, (x) => void (x.action = v as 'flash' | 'show'))}
            />
            <Num
              w={76}
              hideControls
              value={e.seconds ?? 0.3}
              step={0.1}
              decimalScale={2}
              min={0.05}
              suffix={` ${t('attachInspector.k16')}`}
              onChange={(v) => up(i, (x) => void (x.seconds = v), 's')}
            />
          </Group>
          {e.action !== 'show' && (
            <Group gap={6} mt={6} wrap="nowrap">
              <div style={{ flex: 1, minWidth: 0 }}>
                <Color
                  slot={{ kind: 'effectColor', target: a.id, effect: i }}
                  value={[...(e.color ?? [1, 1, 1]).slice(0, 3), 1]}
                  onChange={(c) => up(i, (x) => void (x.color = [c[0], c[1], c[2]]), 'c')}
                />
              </div>
              <Tooltip label={t('attachInspector.k18')}>
                <Num
                  w={76}
                  hideControls
                  value={e.intensity ?? 1}
                  step={0.5}
                  decimalScale={1}
                  min={0}
                  leftSection={<IconSparkles size={13} />}
                  aria-label={t('attachInspector.k18')}
                  onChange={(v) => up(i, (x) => void (x.intensity = v), 'k')}
                />
              </Tooltip>
            </Group>
          )}
        </div>
      ))}
    </Section>
  );
}

const MM = 1000;
const CM = 100;

const MOTIONS: { motion: CharmMotion; icon: typeof IconWind }[] = [
  { motion: 'shake', icon: IconWind },
  { motion: 'run', icon: IconRun },
  { motion: 'turn', icon: IconRotate },
];

/** The rope's less used settings, under the attachment's 高级: thickness, colour, weight, how many links and whether it keeps off the gun. */
function CharmMore({ a }: { a: Attachment }) {
  const { updateAttachment } = useStore.getState();
  const c = a.charm!;
  const set = <K extends keyof CharmSettings>(k: K, v: CharmSettings[K], key = true) =>
    updateAttachment(a.id!, (x) => void (x.charm && (x.charm[k] = v as never)), key ? `${a.id}-charm-${k}` : undefined);
  const reset = <K extends keyof CharmSettings>(k: K) =>
    resetTo(c[k] ?? CHARM_DEFAULTS[k as keyof typeof CHARM_DEFAULTS], CHARM_DEFAULTS[k as keyof typeof CHARM_DEFAULTS], (v) => set(k, v as CharmSettings[K]));
  return (
    <>
      <Field label={t('charm.thickness')} {...reset('thickness')}>
        <Slider value={(c.thickness ?? CHARM_DEFAULTS.thickness) * MM} min={0.3} max={10} step={0.1} unit=" mm" onChange={(v) => set('thickness', v / MM)} />
      </Field>
      <Field label={t('charm.color')} {...reset('color')}>
        <Color value={c.color ?? CHARM_DEFAULTS.color} onChange={(v) => set('color', v.slice(0, 3))} />
      </Field>
      <Field label={t('charm.weight')} {...reset('weight')}>
        <Slider value={c.weight ?? CHARM_DEFAULTS.weight} min={0.1} max={3} step={0.05} onChange={(v) => set('weight', v)} />
      </Field>
      <Field label={t('charm.segments')} {...reset('segments')}>
        <Slider value={c.segments ?? CHARM_DEFAULTS.segments} min={1} max={maxSegments(c.length ?? CHARM_DEFAULTS.length)} step={1} onChange={(v) => set('segments', Math.round(v))} />
      </Field>
      <div className="switch-row" style={{ marginTop: 10 }}>
        <Switch label={t('charm.collide')} checked={c.collide ?? CHARM_DEFAULTS.collide} onChange={(e) => set('collide', e.currentTarget.checked, false)} />
      </div>
    </>
  );
}

/** Charm: a rope or chain from the attachment's origin with the model hanging on its end; the game's rope (the backend's charm.simulate). */
function CharmSection({ a }: { a: Attachment }) {
  const { updateAttachment } = useStore.getState();
  const c = a.charm;
  const set = <K extends keyof CharmSettings>(k: K, v: CharmSettings[K], key = true) =>
    updateAttachment(a.id!, (x) => void (x.charm && (x.charm[k] = v as never)), key ? `${a.id}-charm-${k}` : undefined);
  return (
    <Section
      title={t('charm.title')}
      info={c ? `${t('charm.info')} ${t('charm.pointHint')}` : t('charm.info')}
      actions={
        <Switch
          aria-label={t('charm.title')}
          checked={!!c}
          onChange={(e) => {
            const on = e.currentTarget.checked;
            updateAttachment(a.id!, (x) => void (x.charm = on ? newCharm() : null));
          }}
        />
      }
    >
      {c && (
        <>
          <SegmentedControl
            mb={10}
            fullWidth
            size="xs"
            value={c.style ?? CHARM_DEFAULTS.style}
            data={(['cord', 'chain', 'beads'] as const).map((v) => ({ value: v, label: t(`charm.${v}`) }))}
            onChange={(v) => set('style', v as CharmSettings['style'], false)}
          />
          <Field label={t('charm.length')} {...resetTo(c.length ?? CHARM_DEFAULTS.length, CHARM_DEFAULTS.length, (v) => set('length', v))}>
            <Slider value={(c.length ?? CHARM_DEFAULTS.length) * CM} min={0.5} max={30} step={0.1} unit=" cm" onChange={(v) => set('length', v / CM)} />
          </Field>
          <Field label={t('charm.stiffness')} {...resetTo(c.stiffness ?? CHARM_DEFAULTS.stiffness, CHARM_DEFAULTS.stiffness, (v) => set('stiffness', v))}>
            <Slider value={c.stiffness ?? CHARM_DEFAULTS.stiffness} onChange={(v) => set('stiffness', v)} />
          </Field>
          <Field label={t('charm.damping')} {...resetTo(c.damping ?? CHARM_DEFAULTS.damping, CHARM_DEFAULTS.damping, (v) => set('damping', v))}>
            <Slider value={c.damping ?? CHARM_DEFAULTS.damping} onChange={(v) => set('damping', v)} />
          </Field>
          <div style={{ height: 12 }} />
          <KindGrid
            kinds={MOTIONS.map(({ motion, icon }) => ({ id: motion, label: t(`charm.${motion}`), icon, tip: t(`charm.${motion}Info`) }))}
            color="var(--warn)"
            onPick={(motion) => void (previewEvents.charm = { motion, at: performance.now() })}
          />
        </>
      )}
    </Section>
  );
}

function AttachmentPanel({ a }: { a: Attachment }) {
  const item = useItem();
  const subParts = useStore((s) => s.subParts);
  const { updateAttachment, removeAttachment } = useStore.getState();
  const up = (fn: (a: Attachment) => void, key?: string) => updateAttachment(a.id!, fn, key && `${a.id}-${key}`);
  const upScreen = (fn: (s: Screen) => void, key?: string) => up((x) => void (x.screen && fn(x.screen)), key);
  const s = a.screen;
  const place = (
    <>
      <Section title={t('attachInspector.k21')}>
        <Field label={t('attachInspector.k22')}>
          {/* A part, or one of its original pieces (the attachment then follows that piece as it moves); it stays where it is. */}
          <Select
            searchable
            value={`${a.part ?? ''}|${a.transform ?? ''}`}
            onChange={(v) => {
              if (!v) return;
              const [part, path] = v.split('|');
              const mount = { part, path: path || null };
              const pose = poseOnMount(a, mount);
              if (!pose) console.info(`ForgeSkin editor: attachment ${a.id} mounted on ${part}/${mount.path ?? '.'} with its numbers as they were: a mount is not in the 3D view`);
              up((x) => void Object.assign(x, { part, transform: mount.path }, pose && { position: pose.position, rotation: pose.rotation, scale: pose.scale }));
            }}
            data={
              item?.parts.map((p) => ({
                group: partLabel(p),
                items: [{ value: `${p.id}|`, label: partLabel(p) }, ...(subParts[p.id] ?? []).map((sp) => ({ value: `${p.id}|${sp.path}`, label: `${partLabel(p)} · ${pieceLabel(p.id, sp.path)}` }))],
              })) ?? []
            }
          />
        </Field>
      </Section>
      <SelectionLayout />
    </>
  );
  const look = (
    <>
      <ShapeSection id={a.id!} />
      <Section
        title={t('hologram.title')}
        info={a.hologram && a.mesh ? `${t('hologram.info')} ${t('hologram.fxHint')}` : t('hologram.info')}
        actions={
          <Switch
            aria-label={t('hologram.title')}
            checked={!!a.hologram}
            onChange={(e) => {
              const on = e.currentTarget.checked;
              up((x) => void (x.hologram = on ? newHologram() : null));
            }}
          />
        }
      >
        {a.hologram && <HologramFields a={a} up={up} />}
      </Section>
      {s && (
        <Section id="screen-colours" title={t('attachInspector.k34')} info={t('attachInspector.k40')}>
          <Field label={t('attachInspector.k24')}>
            <Color slot={{ kind: 'screenText', target: a.id }} value={s.textColor ?? [1, 1, 1, 1]} onChange={(c) => upScreen((x) => void (x.textColor = [c[0], c[1], c[2], 1]), 'tc')} />
          </Field>
          <Field label={t('attachInspector.k35')}>
            <Color alpha slot={{ kind: 'screenPanel', target: a.id }} value={s.panelColor ?? [0, 0, 0, 0.85]} onChange={(c) => upScreen((x) => void (x.panelColor = c), 'pc')} />
          </Field>
          <Field label={t('attachInspector.k36')}>
            <Color alpha slot={{ kind: 'screenBorder', target: a.id }} value={s.borderColor ?? [1, 1, 1, 1]} onChange={(c) => upScreen((x) => void (x.borderColor = c), 'bc')} />
          </Field>
          <Field label={t('border.style')}>
            <Select
              value={s.borderStyle ?? 'solid'}
              data={BORDER_STYLES.map((v) => ({ value: v, label: t(`border.${v}`) }))}
              allowDeselect={false}
              onChange={(v) => v && upScreen((x) => void (x.borderStyle = v as BorderStyle))}
            />
          </Field>
          <Field label={t('attachInspector.k37')}>
            <Num value={s.borderWidth ?? 0.0008} scale={MM} step={0.1} min={0} suffix=" mm" onChange={(v) => upScreen((x) => void (x.borderWidth = v), 'bw')} />
          </Field>
          <Field label={t('attachInspector.k38')}>
            <Group gap="sm" wrap="nowrap">
              <Switch
                checked={!!s.lowAmmoColor}
                onChange={(e) => {
                  const on = e.currentTarget.checked;
                  upScreen((x) => void (x.lowAmmoColor = on ? [1, 0.35, 0.25, 1] : null));
                }}
              />
              {s.lowAmmoColor && (
                <div style={{ flex: 1 }}>
                  <Color slot={{ kind: 'screenLowAmmo', target: a.id }} value={s.lowAmmoColor} onChange={(c) => upScreen((x) => void (x.lowAmmoColor = [c[0], c[1], c[2], 1]), 'lc')} />
                </div>
              )}
            </Group>
          </Field>
          {s.lowAmmoColor && (
            <Field label={t('attachInspector.k39')}>
              <Slider value={s.lowAmmoFraction ?? 0.2} min={0.05} max={0.9} onChange={(v) => upScreen((x) => void (x.lowAmmoFraction = v), 'lf')} />
            </Field>
          )}
          {s.lowAmmoColor && (
            <div className="switch-row" style={{ marginTop: 8 }}>
              <Switch label={t('attachInspector.lowGradient')} checked={!!s.lowAmmoGradient} onChange={(e) => upScreen((x) => void (x.lowAmmoGradient = e.currentTarget.checked))} />
            </div>
          )}
          {s.lowAmmoColor && s.lowAmmoGradient && (
            <Field label={t('attachInspector.gradientStart')}>
              <Slider
                value={Math.max((s.lowAmmoGradientStart ?? 0.4) * 100, Math.round((s.lowAmmoFraction ?? 0.2) * 100) + 1)}
                min={Math.round((s.lowAmmoFraction ?? 0.2) * 100) + 1}
                max={100}
                step={1}
                unit="%"
                onChange={(v) => upScreen((x) => void (x.lowAmmoGradientStart = v / 100), 'gs')}
              />
            </Field>
          )}
        </Section>
      )}
      {a.material && (
        <Section id="model-look" title={t('attachInspector.k41')}>
          <Field label={t('attachInspector.k34')}>
            <Color
              slot={a.mesh ? { kind: 'attachmentColor', target: a.id } : undefined}
              value={a.material.color ?? [1, 1, 1, 1]}
              onChange={(c) => up((x) => void (x.material && (x.material.color = [c[0], c[1], c[2], 1])), 'mc')}
            />
          </Field>
          <div className="switch-row" style={{ marginTop: 8 }}>
            <Switch
              label={t('attachInspector.k42')}
              checked={!!a.material.unlit}
              onChange={(e) => {
                const on = e.currentTarget.checked;
                up((x) => void (x.material && (x.material.unlit = on)));
              }}
            />
          </div>
        </Section>
      )}
    </>
  );
  const screen = (
    <>
      {s && (
        <Section title={t('attachInspector.k19')}>
          <Field label={t('attachInspector.k15')}>
            <Select
              value={s.source ?? 'ammoClip'}
              data={SOURCES}
              onChange={(v) =>
                v &&
                upScreen((x) => {
                  x.source = v as ScreenSource;
                  if (!isBounded(x.source)) x.style = 'digits'; // only a source with a maximum can fill a bar
                })
              }
            />
          </Field>
          {isBounded(s.source) && (
            <Field label={t('attachInspector.style')}>
              <SegmentedControl
                size="xs"
                fullWidth
                value={s.style ?? 'digits'}
                data={[
                  {
                    value: 'digits',
                    get label() {
                      return t('attachInspector.styleDigits');
                    },
                  },
                  {
                    value: 'bar',
                    get label() {
                      return t('attachInspector.styleBar');
                    },
                  },
                ]}
                onChange={(v) => upScreen((x) => void (x.style = v as 'digits' | 'bar'))}
              />
            </Field>
          )}
          {s.style === 'bar' && isBounded(s.source) ? null : s.source === 'static' ? (
            <Field label={t('attachInspector.k24')}>
              <TextInput
                value={s.staticText ?? ''}
                onChange={(e) => {
                  const text = e.currentTarget.value;
                  upScreen((x) => void (x.staticText = text), 'text');
                }}
              />
            </Field>
          ) : (
            <Field label={t('attachInspector.k26')}>
              <Group gap="sm" wrap="wrap">
                <Select
                  w={96}
                  value={String(s.digits ?? 0)}
                  data={[{ value: '0', label: t('attachInspector.k25') }, ...['1', '2', '3', '4', '5', '6'].map((d) => ({ value: d, label: d }))]}
                  onChange={(v) => v && upScreen((x) => void (x.digits = Number(v)))}
                />
                <Checkbox size="xs" label={t('attachInspector.k27')} checked={s.padZero !== false} onChange={(e) => upScreen((x) => void (x.padZero = e.currentTarget.checked))} />
                {!s.digits && <Info label={autoDigits(s, item)} />}
              </Group>
            </Field>
          )}
          <Field label={t('attachInspector.k28')}>
            <Vec
              value={s.size ?? [0.03, 0.015]}
              labels={[t('attachInspector.k29'), t('attachInspector.k30')]}
              scale={MM}
              step={0.5}
              decimalScale={1}
              min={0.5}
              onChange={(v) => upScreen((x) => void (x.size = v), 'size')}
            />
          </Field>
          <Field label={t('attachInspector.k31')}>
            <Num value={s.surfaceGap ?? 0.0005} scale={MM} step={0.1} min={0} suffix=" mm" onChange={(v) => upScreen((x) => void (x.surfaceGap = v), 'gap')} />
          </Field>
          <Field label={t('attachInspector.k32')}>
            <Slider value={s.textScale ?? 0.8} min={0.2} max={1} onChange={(v) => upScreen((x) => void (x.textScale = v), 'ts')} />
          </Field>
          <Field label={t('attachInspector.k33')}>
            <Slider value={s.glow ?? 1.5} min={0} max={5} step={0.05} onChange={(v) => upScreen((x) => void (x.glow = v), 'glow')} />
          </Field>
          <div className="switch-row" style={{ marginTop: 8 }}>
            <Switch label={t('attachInspector.glowInGame')} checked={s.glowInGame !== false} onChange={(e) => upScreen((x) => void (x.glowInGame = e.currentTarget.checked))} />
          </div>
          <Field label={t('attachInspector.k10')}>
            <FontPicker value={s.font ?? null} onChange={(f) => upScreen((x) => void (x.font = f))} />
          </Field>
        </Section>
      )}
    </>
  );
  const material = attachmentMaterial(a.id ?? '');
  const model = { id: material, materials: [material] };
  return (
    <>
      <InspHead
        kind={s ? t('attachInspector.k19') : t('attachInspector.k20')}
        icon={s ? IconDeviceDesktop : a.hologram ? IconSphere : a.charm ? IconPaperclip : IconBox}
        color={a.hologram ? FEATURE.hologram.color : FEATURE.attachment.color}
        name={{ value: a.name ?? '', placeholder: attachmentName(useStore.getState().doc, a), onChange: (n) => up((x) => void (x.name = n), 'name') }}
        actions={
          <>
            <Tooltip label={t('attachInspector.k43')}>
              <ActionIcon variant="subtle" color="red" aria-label={t('attachInspector.k43')} onClick={() => removeAttachment(a.id!)}>
                <IconTrash size={16} />
              </ActionIcon>
            </Tooltip>
          </>
        }
      />
      {place}
      {look}
      <CharmSection a={a} />
      {screen}
      <Effects a={a} />
      <AttachmentMotions a={a} />
      {/* A model takes paint and animated layers as a part does. */}
      {a.mesh && (
        <Section id="attach-layers" closed title={t('attachInspector.layers')}>
          <PartLivery part={model} />
          <PartLayers part={model} />
        </Section>
      )}
      <Advanced id="attachment">
        <div className="switch-row">
          <Switch label={t('attachInspector.k23')} checked={!!a.faceCamera} onChange={(e) => up((x) => void (x.faceCamera = e.currentTarget.checked))} />
        </div>
        {a.hologram && <HologramFields a={a} up={up} more />}
        {a.charm && <CharmMore a={a} />}
      </Advanced>
    </>
  );
}

export function AttachInspector() {
  const selection = useStore((s) => s.selection);
  const a = useStore((s) => (selection?.kind === 'attachment' ? s.doc.attachments?.find((x) => x?.id === selection.id) : undefined));
  return a ? <AttachmentPanel a={a} /> : null;
}
