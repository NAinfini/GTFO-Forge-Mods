import { ActionIcon, Button, ColorInput, Group, Kbd, Loader, Menu, Paper, Popover, SegmentedControl, Slider, Stack, Switch, Text, Title, Tooltip, UnstyledButton } from '@mantine/core';
import { IconArrowsMove, IconChevronUp, IconCrosshair, IconFocusCentered, IconFolder, IconMagnet, IconRotate, IconRotate360, IconSchool, IconSun, IconUser, IconZoomScan } from '@tabler/icons-react';
import { useState } from 'react';
import { chooseModel } from '../character/model';
import { useCharacter } from '../character/state';
import { playGroup, soundGroupKey } from '../audio';
import { triggersFor, type SkinSound, type Trigger } from '../protocol';
import { useItem, useStore } from '../store';
import { simulate } from '../viewport/refs';
import { wholeGun } from './Library';
import { LiveryBar } from './LiveryPanel';
import { GearGallery, RetargetGallery, WeaponTitle } from './WeaponGallery';
import { useWidth } from './useWidth';
import { focusSelection, useModal, useViewStore, Viewport } from '../viewport/Viewport';
import { t } from '../i18n';

/** Until a weapon skin is open: loading, finding the game, or (no work yet) the two ways to start and the tutorial. */
function FirstRun() {
  const game = useStore((s) => s.game);
  const ready = useStore((s) => s.ready);
  const weaponId = useStore((s) => s.weaponId);
  const choose = useStore((s) => s.chooseGameDir);
  const [gallery, setGallery] = useState(false);
  const found = !!game?.found;
  if (ready && found && weaponId) return null;
  if (ready && found)
    return (
      <div className="stage-empty">
        <Paper className="card start" bg="transparent">
          <Stack align="center" gap="lg">
            <Title order={2}>{t('start.title')}</Title>
            <Group gap="md" wrap="nowrap">
              <UnstyledButton className="start-choice" onClick={() => setGallery(true)} data-tour="start-weapon">
                <IconCrosshair size={30} />
                <b>{t('start.weapon')}</b>
                <span>{t('start.weaponInfo')}</span>
              </UnstyledButton>
              <UnstyledButton className="start-choice" onClick={() => (useCharacter.setState({ mode: 'character' }), void chooseModel().then((ok) => ok && wholeGun()))} data-tour="start-character">
                <IconUser size={30} />
                <b>{t('start.character')}</b>
                <span>{t('start.characterInfo')}</span>
              </UnstyledButton>
            </Group>
            <Button variant="subtle" color="cyan" leftSection={<IconSchool size={16} />} onClick={() => useStore.setState({ tour: 'basics' })}>
              {t('start.tutorial')}
            </Button>
          </Stack>
        </Paper>
        <GearGallery opened={gallery} onClose={() => setGallery(false)} onPick={(id) => void useStore.getState().newWork(id).then(wholeGun)} />
      </div>
    );
  return (
    <div className="stage-empty">
      <Paper className="card" bg="transparent">
        {!ready ? (
          <Stack align="center">
            <Title order={2}>{t('stage.k1')}</Title>
            <Text c="dimmed">{t('stage.k2')}</Text>
            <Loader type="bars" size="sm" />
          </Stack>
        ) : (
          <Stack>
            <Title order={2}>{t('stage.k4')}</Title>
            <Text c="dimmed">{t('stage.k6')}</Text>
            <Button size="sm" leftSection={<IconFolder size={16} />} onClick={() => void choose()}>
              {t('stage.k11')}
            </Button>
          </Stack>
        )}
      </Paper>
    </div>
  );
}

/** The camera: perspective or orthographic. */
function ViewBar() {
  const view = useViewStore();
  return (
    <>
      <Tooltip label={t('stage.k12')}>
        <SegmentedControl
          size="xs"
          value={view.ortho ? 'o' : 'p'}
          onChange={(v) => view.set({ ortho: v === 'o' })}
          data={[
            {
              value: 'p',
              get label() {
                return t('stage.k13');
              },
            },
            {
              value: 'o',
              get label() {
                return t('stage.k14');
              },
            },
          ]}
        />
      </Tooltip>
    </>
  );
}

function LightBar() {
  const prefs = useStore((s) => s.prefs);
  const setPrefs = useStore((s) => s.setPrefs);
  return (
    <>
      <Popover position="left-start" width={260} withArrow>
        <Popover.Target>
          <Tooltip label={t('stage.k17')}>
            <ActionIcon variant="subtle" color="gray" aria-label={t('stage.k17')}>
              <IconSun size={16} />
            </ActionIcon>
          </Tooltip>
        </Popover.Target>
        <Popover.Dropdown>
          <Stack gap="sm">
            <div>
              <Text size="xs" c="dimmed" mb={4}>
                {t('stage.k18')} {prefs.ambient.toFixed(2)}
                {t('stage.k19')}
              </Text>
              <Slider min={0} max={3} step={0.05} value={prefs.ambient} onChange={(v) => setPrefs({ ambient: v })} />
            </div>
            {/* Nested dropdown stays inside the popover; in a portal, clicks in it count as outside and close the popover. */}
            <ColorInput
              label={t('stage.k20')}
              value={prefs.ambientColor}
              onChange={(v) => setPrefs({ ambientColor: v })}
              onChangeEnd={(v) => setPrefs({ ambientColor: v })} // the picker's onChange lags one move (see fields Color)
              popoverProps={{ withinPortal: false }}
            />
            <Switch label={t('stage.k21')} checked={prefs.bloom} onChange={(e) => setPrefs({ bloom: e.currentTarget.checked })} />
          </Stack>
        </Popover.Dropdown>
      </Popover>
      <Tooltip label={t('stage.k22')}>
        <ActionIcon variant={prefs.autoRotate ? 'light' : 'subtle'} color={prefs.autoRotate ? 'flare' : 'gray'} onClick={() => setPrefs({ autoRotate: !prefs.autoRotate })} aria-label={t('stage.k22')}>
          <IconRotate360 size={16} />
        </ActionIcon>
      </Tooltip>
      <Tooltip label={t('stage.k15')}>
        <ActionIcon variant="subtle" color="gray" onClick={focusSelection} aria-label={t('stage.k16')}>
          <IconFocusCentered size={16} />
        </ActionIcon>
      </Tooltip>
    </>
  );
}

function AttachTools() {
  const view = useViewStore();
  const snap = useStore((s) => s.snapToSurface);
  const selection = useStore((s) => s.selection);
  return (
    <>
      <SegmentedControl
        size="xs"
        value={view.gizmo}
        onChange={(v) => view.set({ gizmo: v as 'translate' })}
        data={[
          {
            value: 'translate',
            label: (
              <Group gap={4} wrap="nowrap">
                <IconArrowsMove size={14} />
                <span className="gz-text">{t('stage.k23')}</span> <Kbd size="xs">G</Kbd>
              </Group>
            ),
          },
          {
            value: 'rotate',
            label: (
              <Group gap={4} wrap="nowrap">
                <IconRotate size={14} />
                <span className="gz-text">{t('stage.k24')}</span> <Kbd size="xs">R</Kbd>
              </Group>
            ),
          },
          {
            value: 'scale',
            label: (
              <Group gap={4} wrap="nowrap">
                <IconZoomScan size={14} />
                <span className="gz-text">{t('stage.k25')}</span> <Kbd size="xs">S</Kbd>
              </Group>
            ),
          },
        ]}
      />
      {selection?.kind === 'attachment' && (
        <Tooltip label={t('stage.k26')}>
          <Button
            size="compact-xs"
            variant={snap ? 'light' : 'subtle'}
            color={snap ? 'flare' : 'gray'}
            leftSection={<IconMagnet size={14} />}
            onClick={() => useStore.setState({ snapToSurface: !snap })}
          >
            {t('stage.k27')}
          </Button>
        </Tooltip>
      )}
    </>
  );
}

function ModalHint() {
  const modal = useModal();
  const [tool, axis] = modal.split('|');
  if (tool === 'null') return null;
  const name = {
    get move() {
      return t('stage.k23');
    },
    get rotate() {
      return t('stage.k24');
    },
    get scale() {
      return t('stage.k25');
    },
  }[tool as 'move'];
  return (
    <div className="modal-hint">
      <b style={{ color: 'var(--flare)' }}>{name}</b>
      <span>
        {t('stage.k28')}
        {axis === 'null' ? (
          t('stage.k29')
        ) : (
          <b className={`axis-${axis}`}>
            {axis.toUpperCase()}
            {t('stage.k30')}
          </b>
        )}
      </span>
      <Text span size="xs" c="dimmed">
        <Kbd>X</Kbd> <Kbd>Y</Kbd> <Kbd>Z</Kbd> {t('stage.k31')}
        <Kbd>Enter</Kbd> {t('stage.k32')}
        <Kbd>Esc</Kbd> {t('stage.k33')}
      </Text>
    </div>
  );
}

const MAIN_EVENTS: Trigger[] = ['fire', 'kill', 'hit', 'reloadStart'];

/** Room a button takes in the bar: its words plus padding (a Chinese character is wider than a Latin one). */
const room = (label: string) => [...label].reduce((w, c) => w + (c.charCodeAt(0) > 255 ? 12 : 7), 22);

/** Plays game events in the 3D view, exactly as the game triggers layers, attachment effects and sounds: a pill along the bottom middle
 *  of the view with the four most used that fit; the rest wait in 更多. */
function EventBar() {
  const item = useItem();
  const { ref, width } = useWidth<HTMLDivElement>();
  const play = (x: Trigger) => {
    simulate(x);
    // One sound of the event's group, picked as the plugin picks it (a simulated kill is of an enemy without its own sounds).
    playGroup((useStore.getState().doc.sounds ?? []).filter((s): s is SkinSound => !!s && soundGroupKey(s) === x));
  };
  const all = triggersFor(item).filter((x) => x.simulate);
  let free = width - 2 * 4 - room(t('stage.simulateLabel')) - room(t('stage.moreEvents')) - 24;
  const shown: typeof all = [];
  for (const x of all.filter((x) => MAIN_EVENTS.includes(x.value))) {
    free -= room(x.label) + 2;
    if (free < 0) break;
    shown.push(x);
  }
  const more = all.filter((x) => !shown.includes(x));
  return (
    <div className="vdock b" ref={ref}>
      <div className="pill">
        <span className="vlabel">{t('stage.simulateLabel')}</span>
        <span className="vsep" />
        {shown.map((x) => (
          <Button key={x.value} size="compact-xs" variant="subtle" color="gray" aria-label={t('stage.simulate', { v0: x.label })} onClick={() => play(x.value)}>
            {x.label}
          </Button>
        ))}
        {!!more.length && (
          <Menu position="top" withinPortal>
            <Menu.Target>
              <Button size="compact-xs" variant="subtle" color="gray" rightSection={<IconChevronUp size={12} />}>
                {t('stage.moreEvents')}
              </Button>
            </Menu.Target>
            <Menu.Dropdown>
              {more.map((x) => (
                <Menu.Item key={x.value} onClick={() => play(x.value)}>
                  {t('stage.simulate', { v0: x.label })}
                </Menu.Item>
              ))}
            </Menu.Dropdown>
          </Menu>
        )}
      </div>
    </div>
  );
}

/** The 3D view with its controls floating over it: the item top left, the camera and the gizmo top middle, the view cube top right
 *  (drawn in the canvas) with the light and camera buttons under it, the events bottom middle. The camera frames the gun clear of
 *  them (CONTROL_SPACE in viewport/Viewport.tsx). */
export function Stage() {
  const preview = useStore((s) => s.preview);
  const loading = useStore((s) => s.previewLoading);
  return (
    <main className="stage">
      <div className="stage-canvas">
        <Viewport />
        {loading && (
          <div className="stage-empty">
            <Stack align="center" gap="xs">
              <Loader type="bars" size="sm" />
              <Text c="dimmed" ta="center">
                {t('stage.k34')}
                <br />
                {t('stage.k35')}
              </Text>
            </Stack>
          </div>
        )}
        <FirstRun />
        <RetargetGallery />
      </div>
      {preview && (
        <>
          <div className="vdock t">
            <WeaponTitle />
            <div className="pill mid">
              <ViewBar />
              <span className="vsep" />
              <AttachTools />
            </div>
          </div>
          <div className="pill v vside">
            <LightBar />
          </div>
          <EventBar />
          <LiveryBar />
          <ModalHint />
        </>
      )}
    </main>
  );
}
