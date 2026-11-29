// Motion tables (Core Motion.cs, PLAN §4.16): an attachment's 动画 tab (built-in motions) and the skin's 变色 section (colour
// changes). Each row is a trigger (a held state or an event), what it plays, how and how fast; the preview button plays the row's
// trigger in the 3D view (previewEvents.motion), every table at once, as the game would.
import { ActionIcon, Button, Group, SegmentedControl, Select, Tooltip } from '@mantine/core';
import { IconPalette, IconPlayerPlay, IconPlus, IconRotate360, IconX } from '@tabler/icons-react';
import { triggersFor, type Attachment, type ColourKey, type Motion, type Trigger } from '../protocol';
import { attachmentName, useItem, useStore } from '../store';
import { previewEvents } from '../viewport/refs';
import { Color, Field, Num, Slider, Vec } from './fields';
import { Empty, Section } from './Features';
import { t } from '../i18n';

type Action = NonNullable<Motion['action']>;
type Play = NonNullable<Motion['play']>;
type Ease = NonNullable<ColourKey['ease']>;

/** The states a held row runs in (Core Motions.Opens); `always` is always held. */
const STATES = ['always', 'aim', 'reloadStart', 'sprint', 'lowAmmo'] as const satisfies readonly Trigger[];
const ACTIONS = ['spin', 'orbit', 'bob', 'pulse', 'push'] as const satisfies readonly Action[];
const PLAYS = ['once', 'loop', 'pingPong'] as const satisfies readonly Play[];
const EASES = ['linear', 'in', 'out', 'inOut'] as const satisfies readonly Ease[];
const MM = 1000;

/** The trigger choices: held states first, then the item's events, as `hold:<trigger>` and `<trigger>`. */
function useTriggerData() {
  const events = triggersFor(useItem()).filter((x) => x.value !== 'always');
  return [
    { group: t('motion.states'), items: STATES.map((s) => ({ value: `hold:${s}`, label: t(`motion.state.${s}`) })) },
    { group: t('motion.events'), items: events.map((e) => ({ value: e.value as string, label: e.label as string })) },
  ];
}

const triggerValue = (m: Motion) => (m.hold || m.trigger === 'always' || !m.trigger ? `hold:${m.trigger ?? 'always'}` : m.trigger);

function setTrigger(m: Motion, v: string) {
  m.hold = v.startsWith('hold:');
  m.trigger = (m.hold ? v.slice(5) : v) as Trigger;
}

/** One row's common settings: trigger, play, speed, fades, the low-ammo fraction, the preview and removal. */
function RowHead({ m, up, remove }: { m: Motion; up: (fn: (m: Motion) => void, key?: string) => void; remove: () => void }) {
  const data = useTriggerData();
  const trigger = m.trigger ?? 'always';
  return (
    <>
      <Group gap={6} wrap="nowrap">
        <Select style={{ flex: 1 }} value={triggerValue(m)} data={data} allowDeselect={false} aria-label={t('motion.trigger')} onChange={(v) => v && up((x) => setTrigger(x, v))} />
        <Tooltip label={t('motion.preview')}>
          <ActionIcon
            variant="light"
            size="md"
            aria-label={t('motion.preview')}
            disabled={trigger === 'always'}
            onClick={() => void (previewEvents.motion = { trigger, hold: !!m.hold, at: performance.now() })}
          >
            <IconPlayerPlay size={14} />
          </ActionIcon>
        </Tooltip>
        <ActionIcon variant="subtle" color="gray" size="sm" aria-label={t('motion.remove')} onClick={remove}>
          <IconX size={13} />
        </ActionIcon>
      </Group>
      <SegmentedControl
        mt={6}
        fullWidth
        size="xs"
        value={m.play ?? 'loop'}
        data={PLAYS.map((p) => ({ value: p, label: t(`motion.play.${p}`) }))}
        onChange={(v) => up((x) => void (x.play = v as Play))}
      />
      <Field label={t('motion.speed')}>
        <Num hideControls value={m.speed ?? 1} step={0.1} min={0.01} suffix="×" onChange={(v) => up((x) => void (x.speed = v), 'speed')} />
      </Field>
      <Field label={t('motion.fades')}>
        <Group gap={6} wrap="nowrap" grow>
          <Num hideControls value={m.fadeIn ?? 0.15} step={0.05} min={0} suffix=" s" aria-label={t('motion.fadeIn')} onChange={(v) => up((x) => void (x.fadeIn = v), 'fadeIn')} />
          <Num hideControls value={m.fadeOut ?? 0.15} step={0.05} min={0} suffix=" s" aria-label={t('motion.fadeOut')} onChange={(v) => up((x) => void (x.fadeOut = v), 'fadeOut')} />
        </Group>
      </Field>
      {trigger === 'lowAmmo' && (
        <Field label={t('motion.lowAmmo')}>
          <Slider value={m.lowAmmoFraction ?? 0.2} min={0} max={1} step={0.05} onChange={(v) => up((x) => void (x.lowAmmoFraction = v), 'low')} />
        </Field>
      )}
    </>
  );
}

/** An attachment's 动画 tab: its built-in motions, relative to where it is placed. */
export function AttachmentMotions({ a }: { a: Attachment }) {
  const { updateAttachment } = useStore.getState();
  const rows = (a.motions ?? []).filter((m): m is Motion => !!m);
  const up = (i: number) => (fn: (m: Motion) => void, key?: string) => updateAttachment(a.id!, (x) => void fn(x.motions![i]!), key && `${a.id}-motion${i}-${key}`);
  return (
    <Section
      title={t('motion.title')}
      icon={IconRotate360}
      info={t('motion.info')}
      actions={
        <Button
          size="compact-xs"
          variant="light"
          leftSection={<IconPlus size={12} />}
          onClick={() => updateAttachment(a.id!, (x) => void (x.motions = [...(x.motions ?? []), { trigger: 'always', hold: true, action: 'spin', play: 'loop', rate: 90, axis: [0, 1, 0] }]))}
        >
          {t('motion.add')}
        </Button>
      }
    >
      {!rows.length && <Empty>{t('motion.empty')}</Empty>}
      {rows.map((m, i) => {
        const set = up(i);
        const action = m.action ?? 'spin';
        return (
          <div key={i} className="effect">
            <Select
              mb={6}
              value={action}
              data={ACTIONS.map((x) => ({ value: x, label: t(`motion.action.${x}`) }))}
              allowDeselect={false}
              aria-label={t('motion.action')}
              onChange={(v) => v && set((x) => void (x.action = v as Action))}
            />
            <RowHead m={m} up={set} remove={() => updateAttachment(a.id!, (x) => void x.motions!.splice(i, 1))} />
            {action !== 'pulse' && (
              <Field label={action === 'spin' || action === 'orbit' ? t('motion.axis') : t('motion.direction')}>
                <Vec value={(m.axis ?? [0, 1, 0]) as number[]} step={0.1} onChange={(v) => set((x) => void (x.axis = v), 'axis')} />
              </Field>
            )}
            {(action === 'spin' || action === 'orbit') && (
              <Field label={t('motion.rate')}>
                <Num hideControls value={m.rate ?? 180} step={15} suffix=" °/s" onChange={(v) => set((x) => void (x.rate = v), 'rate')} />
              </Field>
            )}
            {action === 'orbit' && (
              <>
                <Field label={t('motion.radius')}>
                  <Num hideControls value={m.radius ?? 0.01} scale={MM} step={1} suffix=" mm" onChange={(v) => set((x) => void (x.radius = v), 'radius')} />
                </Field>
                <Field label={t('motion.startAngle')}>
                  <Num hideControls value={m.startAngle ?? 0} step={15} suffix="°" onChange={(v) => set((x) => void (x.startAngle = v), 'start')} />
                </Field>
              </>
            )}
            {(action === 'bob' || action === 'pulse') && (
              <>
                <Field label={t('motion.amplitude')}>
                  {action === 'bob' ? (
                    <Num hideControls value={m.amplitude ?? 0.005} scale={MM} step={1} suffix=" mm" onChange={(v) => set((x) => void (x.amplitude = v), 'amp')} />
                  ) : (
                    <Num hideControls value={m.amplitude ?? 0.005} scale={100} step={5} suffix=" %" onChange={(v) => set((x) => void (x.amplitude = v), 'amp')} />
                  )}
                </Field>
                <Field label={t('motion.frequency')}>
                  <Num hideControls value={m.frequency ?? 1} step={0.1} min={0.01} suffix=" Hz" onChange={(v) => set((x) => void (x.frequency = v), 'freq')} />
                </Field>
              </>
            )}
            {action === 'push' && (
              <>
                <Field label={t('motion.distance')}>
                  <Num hideControls value={m.distance ?? 0.01} scale={MM} step={1} suffix=" mm" onChange={(v) => set((x) => void (x.distance = v), 'dist')} />
                </Field>
                <Field label={t('motion.outIn')}>
                  <Group gap={6} wrap="nowrap" grow>
                    <Num hideControls value={m.out ?? 0.15} step={0.05} min={0} suffix=" s" aria-label={t('motion.out')} onChange={(v) => set((x) => void (x.out = v), 'out')} />
                    <Num hideControls value={m.in ?? 0.25} step={0.05} min={0} suffix=" s" aria-label={t('motion.in')} onChange={(v) => set((x) => void (x.in = v), 'in')} />
                  </Group>
                </Field>
              </>
            )}
          </div>
        );
      })}
    </Section>
  );
}

/** A key's colour as picker colour and brightness: a glow above 1 is its colour times the brightness. */
const split = (c: number[]) => {
  const k = Math.max(1, c[0], c[1], c[2]);
  return { rgb: [c[0] / k, c[1] / k, c[2] / k], k };
};

/** The skin's 变色 section: colour changes of a player colour's glow slots, a material's glow or an attachment's glow. */
export function ColourMotions() {
  const doc = useStore((s) => s.doc);
  const { edit } = useStore.getState();
  const rows = (doc.motions ?? []).filter((m): m is Motion => !!m);
  const targets = [
    ...(doc.playerColors ?? []).flatMap((c) => (c?.id ? [{ value: `player:${c.id}`, label: `${t('motion.of.player')} · ${c.name || c.id}` }] : [])),
    ...(doc.materials ?? []).flatMap((m) => (m?.material && !m.material.startsWith('attachment:') ? [{ value: `emissive:${m.material}`, label: `${t('motion.of.emissive')} · ${m.material}` }] : [])),
    ...(doc.attachments ?? []).flatMap((a) => (a?.id ? [{ value: `attachment:${a.id}`, label: `${t('motion.of.attachment')} · ${attachmentName(doc, a)}` }] : [])),
  ];
  const up = (i: number) => (fn: (m: Motion) => void, key?: string) => edit((d) => void fn(d.motions![i]!), key && `colour-motion${i}-${key}`);
  const first = targets[0]?.value.split(':');
  return (
    <Section
      id="colour-motions"
      title={t('motion.colourTitle')}
      icon={IconPalette}
      color="var(--mantine-color-grape-4)"
      info={t('motion.colourInfo')}
      actions={
        <Button
          size="compact-xs"
          variant="light"
          leftSection={<IconPlus size={12} />}
          disabled={!first}
          onClick={() =>
            edit(
              (d) =>
                void (d.motions = [
                  ...(d.motions ?? []),
                  {
                    trigger: 'fire',
                    hold: false,
                    action: 'colour',
                    play: 'once',
                    of: first![0] as Motion['of'],
                    target: first!.slice(1).join(':'),
                    length: 0.4,
                    keys: [
                      { at: 0, color: [1, 0.2, 0.1], ease: 'out' },
                      { at: 0.4, color: [1, 0.2, 0.1], ease: 'linear' },
                    ],
                  },
                ]),
            )
          }
        >
          {t('motion.add')}
        </Button>
      }
    >
      {!rows.length && <Empty>{targets.length ? t('motion.colourEmpty') : t('motion.noTargets')}</Empty>}
      {rows.map((m, i) => {
        const set = up(i);
        const keys = (m.keys ?? []).filter((k): k is ColourKey => !!k);
        const length = m.length ?? 1;
        return (
          <div key={i} className="effect">
            <Select
              mb={6}
              value={`${m.of ?? 'player'}:${m.target ?? ''}`}
              data={targets}
              allowDeselect={false}
              aria-label={t('motion.of')}
              onChange={(v) =>
                v &&
                set((x) => {
                  const [of, ...rest] = v.split(':');
                  x.of = of as Motion['of'];
                  x.target = rest.join(':');
                })
              }
            />
            <RowHead m={m} up={set} remove={() => edit((d) => void d.motions!.splice(i, 1))} />
            <Field label={t('motion.length')}>
              <Num hideControls value={length} step={0.1} min={0.01} suffix=" s" onChange={(v) => set((x) => void (x.length = v), 'length')} />
            </Field>
            {keys.map((k, j) => {
              const c = split((k.color ?? [1, 1, 1]) as number[]);
              const key = (fn: (k: ColourKey) => void, coalesce?: string) => set((x) => void fn(x.keys![j]!), coalesce && `key${j}-${coalesce}`);
              return (
                <Group key={j} gap={6} mt={6} wrap="nowrap">
                  <Num w={64} hideControls value={k.at ?? 0} step={0.05} min={0} max={length} suffix=" s" aria-label={t('motion.at')} onChange={(v) => key((x) => void (x.at = v), 'at')} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <Color value={[...c.rgb, 1]} onChange={(v) => key((x) => void (x.color = [v[0] * c.k, v[1] * c.k, v[2] * c.k]), 'c')} />
                  </div>
                  <Tooltip label={t('motion.brightness')}>
                    <Num
                      w={56}
                      hideControls
                      value={c.k}
                      step={0.5}
                      min={1}
                      aria-label={t('motion.brightness')}
                      onChange={(v) => key((x) => void (x.color = c.rgb.map((n) => n * Math.max(1, v))), 'k')}
                    />
                  </Tooltip>
                  <Select
                    w={84}
                    value={k.ease ?? 'linear'}
                    data={EASES.map((e) => ({ value: e, label: t(`motion.ease.${e}`) }))}
                    allowDeselect={false}
                    aria-label={t('motion.ease')}
                    onChange={(v) => v && key((x) => void (x.ease = v as Ease))}
                  />
                  <ActionIcon variant="subtle" color="gray" size="sm" aria-label={t('motion.removeKey')} disabled={keys.length < 2} onClick={() => set((x) => void x.keys!.splice(j, 1))}>
                    <IconX size={13} />
                  </ActionIcon>
                </Group>
              );
            })}
            <Button
              mt={6}
              size="compact-xs"
              variant="subtle"
              leftSection={<IconPlus size={12} />}
              onClick={() => set((x) => void (x.keys = [...(x.keys ?? []), { at: length, color: [...((keys.at(-1)?.color ?? [1, 1, 1]) as number[])], ease: 'linear' }]))}
            >
              {t('motion.addKey')}
            </Button>
          </div>
        );
      })}
    </Section>
  );
}
