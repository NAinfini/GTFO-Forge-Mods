// The 人物模型 tab's panels: the six steps are icons on the left bar (useStepItems); the left panel shows the step's list (the model's
// facts, the joints without a bone, materials, the arms' materials, spring sets, the checks), and the right panel what is picked
// there or the step's settings, built from the same inspector parts as the weapon tab.
import { ActionIcon, Badge, Button, Checkbox, Group, Image, Modal, NumberInput, SegmentedControl, Select, Stack, Switch, Text, Textarea, TextInput, Tooltip, UnstyledButton } from '@mantine/core';
import {
  IconAlertTriangle,
  IconBone,
  IconCheck,
  IconHandStop,
  IconListCheck,
  IconPackageExport,
  IconPalette,
  IconPlus,
  IconRefresh,
  IconShield,
  IconTrash,
  IconUpload,
  IconUser,
  IconWind,
  IconWorldUpload,
  type Icon,
} from '@tabler/icons-react';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { t } from '../i18n';
import { fileUrl } from '../protocol';
import { Field, resetTo, Slider } from '../ui/fields';
import { GroupList } from '../ui/GroupList';
import { ShaderSelect, ToonParams } from '../ui/ToonShader';
import { modName } from '../actions';
import { Advanced, Empty, InspHead, Section } from '../ui/Features';
import { PanelHead, pressPanel, showPanel, type BarItem } from '../ui/Sidebars';
import {
  BODY_JOINTS,
  chooseModel,
  FINGER_JOINTS,
  exportCharacterMod,
  exportCharacterPack,
  addSpring,
  materialColors,
  modelVersion,
  onModel,
  pickBone,
  rematch,
  setMaterialShader,
  setToonParam,
  springLabel,
  stageIcon,
  useSpringPresets,
} from './model';
import { fileMaterialName, guessGroup, materialGroups, materialRow } from './materials';
import {
  COLLIDER_JOINTS,
  COLLIDERS,
  MATERIAL_GROUPS,
  matchOf,
  matchReady,
  SPRING_KINDS,
  STEPS,
  updateSpring,
  useCharacter,
  type ColliderJoint,
  type MaterialGroup,
  type RigCheck,
  type SpringKind,
  type Step,
} from './state';

const STEP: Record<Step, { icon: Icon; color: string }> = {
  model: { icon: IconUser, color: 'var(--flare)' },
  bones: { icon: IconBone, color: 'var(--scan)' },
  arms: { icon: IconHandStop, color: 'var(--dust)' },
  springs: { icon: IconWind, color: 'var(--violet)' },
  materials: { icon: IconPalette, color: 'var(--paint)' },
  check: { icon: IconListCheck, color: 'var(--ok)' },
};

const stepTitle = (step: Step) => t(`character.step.${step}`);

/** Whether a step is done: what its icon ticks. */
function stepDone(step: Step, s: ReturnType<typeof useCharacter.getState>): boolean {
  if (step === 'model') return !!s.model;
  if (step === 'bones' || step === 'arms') return !!s.model && matchReady(s.check);
  if (step === 'springs') return !!s.springs.length;
  return false;
}

/** What export checks: the one joint a character cannot do without has a bone. */
function checksOf(s: ReturnType<typeof useCharacter.getState>) {
  return [{ ok: matchReady(s.check), text: t('character.checkJoints') }];
}

/** A step that needs fixing (its icon's red dot): bones without the hip, a check that does not pass. */
function stepBad(step: Step, s: ReturnType<typeof useCharacter.getState>): boolean {
  if (!s.model) return false;
  if (step === 'bones') return !!s.check?.missing.length;
  if (step === 'check') return checksOf(s).some((r) => !r.ok);
  return false;
}

/** The six steps on the left bar: the step on in the accent, a done one ticked, one that needs fixing with a red dot. A click goes to
 * the step and shows its list; the step on, while its list shows, closes the panel. */
export function useStepItems(id: string, open: boolean): BarItem[] {
  const s = useCharacter();
  return STEPS.map((x, i) => {
    const done = stepDone(x, s) && x !== s.step;
    const bad = stepBad(x, s);
    return {
      id: `step-${x}`,
      label: `${i + 1} · ${stepTitle(x)}`,
      icon: STEP[x].icon,
      active: open && id === 'parts' && s.step === x,
      badge: { text: done ? <IconCheck size={10} stroke={3} /> : i + 1, tone: x === s.step ? 'current' : done ? 'done' : undefined },
      bad,
      note: bad ? t('side.stepBad') : x === s.step ? t('side.stepOn') : done ? t('side.stepDone') : undefined,
      onClick: () => {
        if (x === s.step) return pressPanel('left', 'parts');
        useCharacter.setState({ step: x });
        showPanel('left', 'parts');
      },
    };
  });
}

const LISTS: Record<Step, () => React.ReactElement> = {
  model: ModelFacts,
  bones: JointList,
  arms: () => <MaterialList arms />,
  springs: SpringList,
  materials: () => <MaterialList arms={false} />,
  check: CheckList,
};

/** The left panel of the character tab: the step on, its title, then its list. */
export function CharacterSteps() {
  const step = useCharacter((s) => s.step);
  const List = LISTS[step];
  return (
    <aside className="rail char-left">
      <PanelHead side="left" title={stepTitle(step)} meta={t('side.stepOf', { v0: STEPS.indexOf(step) + 1, v1: STEPS.length })} />
      <List />
    </aside>
  );
}

/** 1. The model's facts, and where its settings are. */
function ModelFacts() {
  const s = useCharacter();
  return (
    <div className="side-facts">
      <p className="glist-note">{t('character.stepNote.model')}</p>
      {s.model ? (
        <dl>
          <dt>{t('character.boneCount')}</dt>
          <dd>{s.bones.length}</dd>
          <dt>{t('character.vertexCount')}</dt>
          <dd>{s.vertices.toLocaleString()}</dd>
          <dt>{t('character.materialCount')}</dt>
          <dd>{s.materials.length}</dd>
        </dl>
      ) : (
        <Empty>{t('character.needModel')}</Empty>
      )}
    </div>
  );
}

/** 2. The joints without a bone: the one a character cannot do without, the body's other joints (they stay still in game) and the
 * fingers; a click picks the joint, whose bone is chosen on the right. */
function JointList() {
  const s = useCharacter();
  if (!s.model) return <Empty>{t('character.needModel')}</Empty>;
  const match = matchOf(s);
  const required = new Set(s.check?.required ?? []);
  const row = (j: string) => ({ id: j, name: jointLabel(j), title: j });
  const groups = [
    { id: 'required', name: t('side.jointsRequired'), rows: (s.check?.missing ?? []).map(row) },
    { id: 'body', name: t('side.jointsBody'), rows: BODY_JOINTS.filter((j) => !match[j] && !required.has(j) && !QUIET.has(j)).map(row) },
    { id: 'fingers', name: t('side.jointsFingers'), rows: FINGER_JOINTS.filter((j) => !match[j]).map(row) },
  ].filter((g) => g.rows.length);
  return (
    <>
      <p className="glist-note">{t('character.stepNote.bones')}</p>
      {groups.length ? (
        <GroupList
          id="char-joints"
          label={t('character.step.bones')}
          groups={groups}
          picked={s.joint ? [s.joint] : []}
          onPick={(ids) => useCharacter.setState({ joint: ids[ids.length - 1] ?? null })}
          searchLabel={t('side.searchJoints')}
        />
      ) : (
        <p className="side-ok">
          <IconCheck size={14} />
          {t('side.jointsAll')}
        </p>
      )}
    </>
  );
}

/** 6. What export checks, each passed or not. */
function CheckList() {
  const s = useCharacter();
  if (!s.model) return <Empty>{t('character.needModel')}</Empty>;
  return (
    <div className="side-facts">
      <p className="glist-note">{t('character.stepNote.check')}</p>
      <Stack gap="xs" p="sm">
        {checksOf(s).map((r) => (
          <CheckRow key={r.text} {...r} />
        ))}
      </Stack>
    </div>
  );
}

// ---- 1. model ----

function ModelStep() {
  const s = useCharacter();
  return (
    <Section title={t('character.step.model')} color={STEP.model.color} info={t('character.modelInfo')}>
      {s.model ? (
        <Stack gap="xs">
          <Field label={t('character.skinName')}>
            <TextInput size="xs" value={s.name} aria-label={t('character.skinName')} onChange={(e) => useCharacter.setState({ name: e.currentTarget.value })} />
          </Field>
          <Field label={t('character.height')}>
            <Tooltip label={t('character.heightInfo')} multiline w={280}>
              <NumberInput
                size="xs"
                value={s.height}
                step={0.05}
                decimalScale={3}
                aria-label={t('character.height')}
                onChange={(v) => typeof v === 'number' && Number.isFinite(v) && v > 0 && useCharacter.setState({ height: v })}
              />
            </Tooltip>
          </Field>
          {s.credit && (
            <Field label={t('character.credit')}>
              <Tooltip label={t('character.creditInfo')} multiline w={280}>
                <Text size="xs" c="dimmed">
                  {s.credit}
                </Text>
              </Tooltip>
            </Field>
          )}
          <Button variant="default" leftSection={<IconUpload size={15} />} loading={s.loading} onClick={() => void chooseModel()}>
            {t('character.replace')}
          </Button>
        </Stack>
      ) : (
        <Stack gap="xs">
          <Empty>{t('character.dropHint')}</Empty>
          <Button leftSection={<IconUpload size={15} />} loading={s.loading} onClick={() => void chooseModel()}>
            {t('character.choose')}
          </Button>
        </Stack>
      )}
    </Section>
  );
}

// ---- 2. bones ----

// Where each body joint sits on the figure (the body faces the viewer, so its left is on the right).
const FIGURE: Record<string, [number, number]> = {
  head: [100, 34],
  neck: [100, 62],
  spine2: [100, 86],
  spine1: [100, 106],
  spine0: [100, 126],
  hip: [100, 146],
  leftShoulder: [116, 72],
  leftUpperArm: [136, 78],
  leftLowerArm: [150, 116],
  leftHand: [160, 152],
  rightShoulder: [84, 72],
  rightUpperArm: [64, 78],
  rightLowerArm: [50, 116],
  rightHand: [40, 152],
  leftUpperLeg: [116, 152],
  leftLowerLeg: [120, 212],
  leftFoot: [122, 268],
  rightUpperLeg: [84, 152],
  rightLowerLeg: [80, 212],
  rightFoot: [78, 268],
};
const EDGES: [string, string][] = [
  ['hip', 'spine0'],
  ['spine0', 'spine1'],
  ['spine1', 'spine2'],
  ['spine2', 'neck'],
  ['neck', 'head'],
  ['spine2', 'leftShoulder'],
  ['leftShoulder', 'leftUpperArm'],
  ['leftUpperArm', 'leftLowerArm'],
  ['leftLowerArm', 'leftHand'],
  ['spine2', 'rightShoulder'],
  ['rightShoulder', 'rightUpperArm'],
  ['rightUpperArm', 'rightLowerArm'],
  ['rightLowerArm', 'rightHand'],
  ['hip', 'leftUpperLeg'],
  ['leftUpperLeg', 'leftLowerLeg'],
  ['leftLowerLeg', 'leftFoot'],
  ['hip', 'rightUpperLeg'],
  ['rightUpperLeg', 'rightLowerLeg'],
  ['rightLowerLeg', 'rightFoot'],
];

const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'] as const;

export function jointLabel(joint: string): string {
  const finger = /^(left|right)(Thumb|Index|Middle|Ring|Pinky)(\d)$/.exec(joint);
  if (finger) return t('character.fingerJoint', { side: t(`character.${finger[1] as 'left' | 'right'}`), finger: t(`character.finger.${finger[2] as 'Thumb'}`), n: finger[3] });
  return t(`character.joint.${joint as 'hip'}`);
}

function Figure() {
  const s = useCharacter();
  const match = matchOf(s);
  const missing = new Set(s.check?.missing ?? []);
  // Red only for the one joint a character cannot do without; a joint left without a bone is grey, not wrong.
  const color = (j: string) => (missing.has(j) ? '#ff5d5d' : match[j] ? '#4fd18b' : '#5b6675');
  return (
    <svg className="char-figure" viewBox="0 0 200 290" role="group" aria-label={t('character.figure')}>
      {EDGES.map(([a, b]) => (
        <line key={a + b} x1={FIGURE[a][0]} y1={FIGURE[a][1]} x2={FIGURE[b][0]} y2={FIGURE[b][1]} stroke="#3b4a5c" strokeWidth={3} strokeLinecap="round" />
      ))}
      <circle cx={100} cy={34} r={16} fill="none" stroke="#3b4a5c" strokeWidth={2} />
      {BODY_JOINTS.map((j) => (
        <Tooltip key={j} label={`${jointLabel(j)}${match[j] ? ` · ${match[j]}` : ''}`}>
          <circle
            cx={FIGURE[j][0]}
            cy={FIGURE[j][1]}
            r={s.joint === j ? 8 : 6}
            fill={color(j)}
            stroke={s.joint === j ? '#ff9a3c' : '#0b0f14'}
            strokeWidth={s.joint === j ? 3 : 1.5}
            style={{ cursor: 'pointer' }}
            role="button"
            aria-label={jointLabel(j)}
            onClick={() => useCharacter.setState({ joint: j })}
          />
        </Tooltip>
      ))}
    </svg>
  );
}

function FingerGrid({ side }: { side: 'left' | 'right' }) {
  const s = useCharacter();
  const match = matchOf(s);
  const moving = movingFingers(s.check, side);
  return (
    <div>
      <Group gap={6} mb={4}>
        <Text size="xs" fw={600}>
          {t(`character.${side}Fingers`)}
        </Text>
        {s.check && (
          <Tooltip label={t('character.fingersInfo')} multiline w={260}>
            <Badge size="xs" color={moving === FINGERS.length ? 'green' : 'gray'} variant="light">
              {moving === FINGERS.length ? t('character.fingersMove') : moving ? t('character.fingersSome', { v0: moving }) : t('character.fingersStill')}
            </Badge>
          </Tooltip>
        )}
      </Group>
      <div className="char-fingers">
        {FINGERS.map((f) =>
          [1, 2, 3].map((n) => {
            const joint = `${side}${f}${n}`;
            return (
              <Tooltip key={joint} label={`${jointLabel(joint)}${match[joint] ? ` · ${match[joint]}` : ''}`}>
                <UnstyledButton
                  className="char-finger"
                  data-on={!!match[joint] || undefined}
                  aria-selected={s.joint === joint}
                  aria-label={jointLabel(joint)}
                  onClick={() => useCharacter.setState({ joint })}
                />
              </Tooltip>
            );
          }),
        )}
      </div>
    </div>
  );
}

/** How many of a hand's fingers the game moves: those whose first joint is posed. */
function movingFingers(check: RigCheck | null, side: 'left' | 'right') {
  if (!check) return 0;
  const unposed = new Set(check.unposed);
  return FINGERS.filter((f) => !unposed.has(`${side}${f}1`)).length;
}

// The joints most skeletons do without: leaving them out changes nothing the author would see, so the notes do not list them.
const QUIET = new Set(['spine2', 'leftShoulder', 'rightShoulder']);

/** What the game will do differently with this match, one plain sentence per kind (never one per joint): which parts stay still,
 * which hand does not hold the gun, whose arms show in first person, what looks bound to the wrong side. None of them stops export. */
function matchNotes(check: RigCheck): string[] {
  const notes: string[] = [];
  const fingers = movingFingers(check, 'left') + movingFingers(check, 'right');
  if (!fingers) notes.push(t('character.note.noFingers'));
  else if (fingers < FINGERS.length * 2) notes.push(t('character.note.someFingers', { v0: FINGERS.length * 2 - fingers }));
  const still = BODY_JOINTS.filter((j) => check.unposed.includes(j) && !QUIET.has(j));
  if (still.length) notes.push(t('character.note.still', { v0: still.map(jointLabel).join(t('character.note.comma')) }));
  if (!check.reach.left || !check.reach.right)
    notes.push(t('character.note.noReach', { v0: t(!check.reach.left && !check.reach.right ? 'character.note.bothHands' : check.reach.left ? 'character.right' : 'character.left') }));
  if (!check.arms) notes.push(t('character.note.noArms'));
  if (check.notes.some((n) => n.kind === 'sides')) notes.push(t('character.note.sides'));
  const off = check.notes.filter((n) => n.kind === 'standing').map((n) => jointLabel(n.joints[0]));
  if (off.length) notes.push(t('character.note.standing', { v0: off.join(t('character.note.comma')) }));
  for (const n of check.notes) if (n.kind === 'other') notes.push(n.text);
  if (check.backwards) notes.push(t('character.backwards'));
  return notes;
}

function BonesStep() {
  const s = useCharacter();
  if (!s.model) return <Empty>{t('character.needModel')}</Empty>;
  const match = matchOf(s);
  const ready = matchReady(s.check);
  const boneOptions = s.bones.map((b) => ({ value: b.name, label: `${'· '.repeat(Math.min(b.depth, 8))}${b.name}` }));
  const required = new Set(s.check?.required ?? []);
  return (
    <>
      <Section
        title={t('character.step.bones')}
        color={STEP.bones.color}
        info={t('character.bonesInfo')}
        actions={
          <Tooltip label={t('character.rematchInfo')}>
            <Button size="compact-xs" variant="subtle" leftSection={<IconRefresh size={13} />} onClick={rematch}>
              {t('character.rematch')}
            </Button>
          </Tooltip>
        }
      >
        <Stack gap="xs">
          {ready ? (
            <Group gap={6}>
              <IconCheck size={15} color="var(--ok)" />
              <Text size="sm">{t('character.bonesReady')}</Text>
            </Group>
          ) : (
            <div className="char-problems">
              {s.check?.missing.map((j) => (
                <UnstyledButton key={j} className="char-problem" onClick={() => useCharacter.setState({ joint: j })}>
                  <IconAlertTriangle size={13} />
                  {t('character.missingJoint', { v0: jointLabel(j) })}
                </UnstyledButton>
              ))}
            </div>
          )}
          {ready &&
            matchNotes(s.check!).map((note) => (
              <Text key={note} size="xs" c="dimmed">
                {note}
              </Text>
            ))}
          <Figure />
          <Group grow align="flex-start">
            <FingerGrid side="right" />
            <FingerGrid side="left" />
          </Group>
        </Stack>
      </Section>
      <Section title={s.joint ? jointLabel(s.joint) : t('character.pickJoint')} color={STEP.bones.color} info={t('character.pickJointInfo')}>
        {s.joint ? (
          <Stack gap="xs">
            <Select
              searchable
              clearable
              aria-label={t('character.boneFor')}
              placeholder={required.has(s.joint) ? t('character.requiredBone') : t('character.optionalBone')}
              data={boneOptions}
              value={match[s.joint] ?? null}
              onChange={(v) => pickBone(s.joint!, v)}
              nothingFoundMessage={t('character.noBone')}
            />
            <Group gap="xs">
              {match[s.joint] && !required.has(s.joint) && (
                <Tooltip label={t('character.unbindInfo')} multiline w={260}>
                  <Button size="compact-xs" variant="subtle" color="gray" onClick={() => pickBone(s.joint!, null)}>
                    {t('character.unbind')}
                  </Button>
                </Tooltip>
              )}
              {s.picked[s.joint] !== undefined && (
                <Button size="compact-xs" variant="subtle" color="gray" onClick={() => pickBone(s.joint!, undefined)}>
                  {t('character.useAuto')}
                </Button>
              )}
            </Group>
          </Stack>
        ) : (
          <Empty>{t('character.pickJointHint')}</Empty>
        )}
      </Section>
    </>
  );
}

// ---- 3. first-person arms, 4. hair and skirt, 5. materials: a grouped list on the left, what is picked in it on the right ----

/** Puts materials in a group of the author's (the group the file's name gives them takes the override away again). */
function moveMaterials(picked: number[], group: MaterialGroup) {
  const s = useCharacter.getState();
  const next = { ...s.matGroups };
  for (const i of picked) {
    if (guessGroup(s.materials[i] ?? '') === group) delete next[i];
    else next[i] = group;
  }
  useCharacter.setState({ matGroups: next });
}

/** Leaves materials out of the first-person arms, or puts them back. */
function hideMaterials(picked: number[], hidden: boolean) {
  const s = useCharacter.getState();
  const rest = s.hide.filter((x) => !picked.includes(x));
  useCharacter.setState({ hide: hidden ? [...rest, ...picked].sort((a, b) => a - b) : rest });
}

const groupName = (g: MaterialGroup) => t(`character.group.${g}`);

/** The model's materials in their groups: in the materials step each with its shader, in the arms step each with whether the first-person
 * arms draw it. */
function MaterialList({ arms }: { arms: boolean }) {
  const s = useCharacter();
  const version = useSyncExternalStore(onModel, modelVersion);
  const colors = useMemo(() => materialColors(), [version, s.materials]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!s.model) return <Empty>{t('character.needModel')}</Empty>;
  const groups = materialGroups(s).map(({ group, items }) => ({
    id: group,
    name: groupName(group),
    rows: items.map((i) => {
      const r = materialRow(s, i);
      const toon = s.shaders[s.materials[i]] === 'toon';
      return {
        id: String(i),
        name: r.name,
        sub: r.name === r.number ? undefined : r.number,
        swatch: colors[i],
        title: s.materials[i],
        meta: arms ? undefined : <span className="cnt">{t(toon ? 'shader.toonName' : 'shader.lit')}</span>,
        modified: arms ? s.hide.includes(i) : toon || r.renamed || s.matGroups[i] !== undefined,
        check: arms ? { checked: !s.hide.includes(i), label: t('character.armsShown'), onChange: (on: boolean) => hideMaterials([i], !on) } : undefined,
      };
    }),
  }));
  return (
    <GroupList
      id={arms ? 'char-arms' : 'char-materials'}
      label={t('character.step.materials')}
      groups={groups}
      picked={s.mats.map(String)}
      onPick={(ids) => useCharacter.setState({ mats: ids.map(Number) })}
      onMove={arms ? undefined : (ids, g) => moveMaterials(ids.map(Number), g as MaterialGroup)}
      searchLabel={t('character.searchMaterials', { v0: s.materials.length })}
    />
  );
}

/** The picked materials (indices that are still in the list). */
const pickedMaterials = (s: { mats: number[]; materials: string[] }) => s.mats.filter((i) => i < s.materials.length);

function ArmsStep() {
  const s = useCharacter();
  if (!s.model) return <Empty>{t('character.needModel')}</Empty>;
  const ready = matchReady(s.check);
  const picked = pickedMaterials(s);
  const hidden = picked.filter((i) => s.hide.includes(i)).length;
  return (
    <>
      <Section title={t('character.step.arms')} info={t('character.armsInfo')}>
        <Stack gap="xs">
          <Text size="xs" c="dimmed">
            {t('character.armsText')}
          </Text>
          <Button size="xs" variant={s.view === 'arms' ? 'filled' : 'light'} disabled={!ready || !s.check?.arms} onClick={() => useCharacter.setState({ view: s.view === 'arms' ? 'body' : 'arms' })}>
            {t(s.view === 'arms' ? 'character.viewBody' : 'character.armsShow')}
          </Button>
          {ready && !s.check?.arms && (
            <Text size="xs" c="dimmed">
              {t('character.note.noArms')}
            </Text>
          )}
          {!ready && (
            <div className="char-problems">
              <UnstyledButton className="char-problem" onClick={() => useCharacter.setState({ step: 'bones' })}>
                <IconAlertTriangle size={13} />
                {t('character.armsNeedsBones', { step: t('character.step.bones') })}
              </UnstyledButton>
            </div>
          )}
        </Stack>
      </Section>
      <Section title={t('character.armsHide')} info={t('character.armsHideInfo')}>
        {picked.length ? (
          <Field label={t('character.armsShown')}>
            <Checkbox
              size="xs"
              aria-label={t('character.armsShown')}
              checked={hidden === 0}
              indeterminate={hidden > 0 && hidden < picked.length}
              onChange={(e) => hideMaterials(picked, !e.currentTarget.checked)}
            />
          </Field>
        ) : (
          <Empty>{t('character.pickMaterials')}</Empty>
        )}
      </Section>
    </>
  );
}

/** The value a spring set has for `key`: its own, else its preset's. */
type SpringKey = 'stiffness' | 'damping' | 'weight' | 'gravity' | 'radius';

function SpringList() {
  const s = useCharacter();
  const presets = useSpringPresets();
  if (!s.model) return <Empty>{t('character.needModel')}</Empty>;
  const used = new Set([...Object.values(matchOf(s)), ...s.springs.flatMap((x) => x.strands.flat())]);
  const candidates = s.bones.filter((b) => !used.has(b.name)).map((b) => ({ value: b.name, label: b.name }));
  const groups = SPRING_KINDS.map((kind) => ({
    id: kind,
    name: t(`character.preset.${kind}`),
    rows: s.springs
      .filter((x) => x.kind === kind)
      .map((x) => ({
        id: x.id,
        name: `${springLabel(s.springs, x.id)}${x.strands.length > 1 ? ` ×${x.strands.length}` : ''}`,
        sub: t('character.strandCount', { v0: x.strands.length }),
        title: x.strands.map((strand) => strand.join(' › ')).join('\n'),
        modified: !!presets && (['stiffness', 'damping', 'weight', 'gravity', 'radius'] as SpringKey[]).some((k) => x[k] !== undefined && Math.abs(x[k]! - presets[kind][k]) > 1e-6),
      })),
  })).filter((g) => g.rows.length);
  const colliders = s.springSel.includes(COLLIDERS);
  return (
    <GroupList
      id="char-springs"
      label={t('character.step.springs')}
      groups={groups}
      picked={s.springSel}
      onPick={(ids) => useCharacter.setState({ springSel: ids, spring: ids[ids.length - 1] ?? null })}
      onHover={(id) => useCharacter.setState({ hover: id })}
      searchLabel={t('character.searchSprings')}
      tools={
        <Select
          size="xs"
          w={110}
          searchable
          leftSection={<IconPlus size={14} />}
          aria-label={t('character.addSpring')}
          placeholder={t('character.addSpringShort')}
          data={candidates}
          value={null}
          onChange={(name) => name && addSpring(name)}
          nothingFoundMessage={t('character.noBone')}
          comboboxProps={{ width: 240, position: 'bottom-end' }}
        />
      }
      after={
        <div className="glist-row glist-extra" role="option" aria-selected={colliders} onClick={() => useCharacter.setState({ springSel: [COLLIDERS], spring: null })}>
          <IconShield size={14} />
          <span className="name">{t('character.colliders')}</span>
          <span className="meta">
            <span className="cnt">{s.capsules ? t('character.collidersFromFile', { v0: s.capsules.length }) : COLLIDER_JOINTS.filter((j) => s.colliders[j].on).length}</span>
          </span>
        </div>
      }
    />
  );
}

/** The value several things share, or null when they differ. */
function shared<T>(values: T[], same: (a: T, b: T) => boolean = (a, b) => a === b): T | null {
  return values.length && values.every((v) => same(v, values[0])) ? values[0] : null;
}
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

function SpringsStep() {
  const s = useCharacter();
  const presets = useSpringPresets();
  if (!s.model) return <Empty>{t('character.needModel')}</Empty>;
  if (s.springSel.includes(COLLIDERS)) return <CollidersSection />;
  const picked = s.springs.filter((x) => s.springSel.includes(x.id));
  if (!picked.length || !presets)
    return (
      <Section title={t('character.step.springs')} info={t('character.springsInfo')}>
        <Empty>{s.springs.length ? t('character.pickSprings') : t('character.noSprings')}</Empty>
      </Section>
    );
  const each = (key: SpringKey) => picked.map((x) => x[key] ?? presets[x.kind][key]);
  const setAll = (key: SpringKey) => (v: number | undefined) => picked.forEach((x) => updateSpring(x.id, (y) => void (y[key] = v)));
  // A value moved off its preset's is changed; the reset hands it back to the preset.
  const row = (key: SpringKey, label: string, o: { min?: number; max?: number; step?: number; unit?: string; scale?: number } = {}) => {
    const values = each(key);
    const k = o.scale ?? 1;
    const changed = picked.some((x) => x[key] !== undefined && !near(x[key]!, presets[x.kind][key]));
    return (
      <Field label={label} changed={changed} onReset={() => setAll(key)(undefined)}>
        <Slider value={values[0] * k} mixed={shared(values, near) === null} min={o.min} max={o.max} step={o.step} unit={o.unit} onChange={(v) => setAll(key)(v / k)} />
      </Field>
    );
  };
  const kind = shared(picked.map((x) => x.kind));
  const limited = picked.some((x) => x.limits?.some((strand) => strand.some((l) => l)));
  return (
    <>
      <Section title={t('character.presetLabel')} info={t('character.springsInfo')}>
        <SegmentedControl
          size="xs"
          fullWidth
          aria-label={t('character.presetLabel')}
          data={SPRING_KINDS.map((p) => ({ value: p, label: t(`character.presetShort.${p}`) }))}
          value={kind ?? ''}
          onChange={(v) => picked.forEach((x) => updateSpring(x.id, (y) => Object.assign(y, { kind: v as SpringKind, stiffness: undefined, damping: undefined, radius: undefined })))}
        />
      </Section>
      <Section title={t('character.swing')}>
        {row('stiffness', t('character.stiffness'))}
        {row('damping', t('character.damping'))}
        {row('weight', t('character.weight'), { min: 0.1, max: 3, step: 0.05 })}
      </Section>
      <Advanced id="char-spring">
        {row('gravity', t('character.gravity'), { min: 0, max: 3, step: 0.05 })}
        {row('radius', t('character.radius'), { min: 0, max: 10, step: 0.1, unit: ' cm', scale: 100 })}
        <Field label={t('character.limits')}>
          <Text size="xs" c="dimmed">
            {t(limited ? 'character.limitsFromModel' : 'character.limitsPreset')}
          </Text>
        </Field>
      </Advanced>
    </>
  );
}

/** The body colliders spring bones are kept off: the file's own, or the automatic ones per joint. */
function CollidersSection() {
  const s = useCharacter();
  return (
    <Section title={t('character.colliders')} info={t('character.collidersInfo')}>
      {s.capsules ? (
        <Stack gap={6}>
          {s.capsules.map((c, i) => (
            <Group key={i} gap={8} wrap="nowrap">
              <Text size="sm" style={{ flex: 1 }}>
                {jointLabel(c.joint)}
              </Text>
              <Text size="xs" c="dimmed">
                {(c.radius * 100).toFixed(1)} cm
              </Text>
              <Tooltip label={t('character.removeCollider')}>
                <UnstyledButton aria-label={t('character.removeCollider')} onClick={() => useCharacter.setState((x) => ({ capsules: x.capsules!.filter((_, k) => k !== i) }))}>
                  <IconTrash size={14} color="var(--mantine-color-red-5)" />
                </UnstyledButton>
              </Tooltip>
            </Group>
          ))}
          <Tooltip label={t('character.autoCollidersInfo')} multiline w={260}>
            <Button size="compact-xs" variant="subtle" color="gray" onClick={() => useCharacter.setState({ capsules: null })}>
              {t('character.autoColliders')}
            </Button>
          </Tooltip>
        </Stack>
      ) : (
        <Stack gap={6}>
          {COLLIDER_JOINTS.map((j: ColliderJoint) => {
            const c = s.colliders[j];
            const setC = (change: Partial<typeof c>) => useCharacter.setState((x) => ({ colliders: { ...x.colliders, [j]: { ...x.colliders[j], ...change } } }));
            return (
              <Field key={j} label={jointLabel(j)} {...resetTo(c.scale, 1, (scale) => setC({ scale }))}>
                <Group gap={8} wrap="nowrap">
                  <Switch size="xs" checked={c.on} aria-label={jointLabel(j)} onChange={(e) => setC({ on: e.currentTarget.checked })} />
                  <div style={{ flex: 1, opacity: c.on ? 1 : 0.4 }}>
                    <Slider value={c.scale} min={0.5} max={2} step={0.05} onChange={(v) => setC({ scale: v })} />
                  </div>
                </Group>
              </Field>
            );
          })}
        </Stack>
      )}
    </Section>
  );
}

function MaterialsStep() {
  const s = useCharacter();
  if (!s.model) return <Empty>{t('character.needModel')}</Empty>;
  const picked = pickedMaterials(s);
  const all = (
    <Group gap={6}>
      <Text size="xs" c="dimmed">
        {t('character.shaderAll')}
      </Text>
      <Button size="compact-xs" variant="light" onClick={() => setMaterialShader('toon')}>
        {t('character.shaderAllToon')}
      </Button>
      <Button size="compact-xs" variant="subtle" color="gray" onClick={() => setMaterialShader('lit')}>
        {t('character.shaderAllLit')}
      </Button>
    </Group>
  );
  if (!picked.length)
    return (
      <Section title={t('character.step.materials')} info={t('character.shaderInfo')}>
        <Stack gap="xs">
          <Empty>{t('character.pickMaterials')}</Empty>
          {all}
        </Stack>
      </Section>
    );
  const names = picked.map((i) => s.materials[i]);
  const shader = shared(names.map((n) => s.shaders[n] ?? 'lit'));
  const toon = names.filter((n) => s.shaders[n] === 'toon');
  const group = shared(picked.map((i) => materialRow(s, i).group));
  return (
    <>
      <Section title={t('shader.label')} info={t('character.shaderInfo')}>
        <Field label={t('shader.label')}>
          <ShaderSelect value={shader} onChange={(v) => setMaterialShader(v, names)} />
        </Field>
        <Field label={t('character.groupLabel')}>
          <Select
            size="xs"
            allowDeselect={false}
            aria-label={t('character.groupLabel')}
            placeholder={t('fields.mixed')}
            data={MATERIAL_GROUPS.map((g) => ({ value: g, label: groupName(g) }))}
            value={group}
            onChange={(g) => g && moveMaterials(picked, g as MaterialGroup)}
          />
        </Field>
      </Section>
      {!!toon.length && (
        <>
          <ToonParams values={toon.map((n) => s.toonParams[n])} only={['shade', 'outline']} onChange={(p, v) => setToonParam(toon, p, v)} />
          <Advanced id="char-toon">
            <ToonParams values={toon.map((n) => s.toonParams[n])} only={['rim']} onChange={(p, v) => setToonParam(toon, p, v)} />
          </Advanced>
        </>
      )}
    </>
  );
}

// ---- 6. check ----

function CheckRow({ ok, text }: { ok: boolean; text: string }) {
  return (
    <Group gap={6} wrap="nowrap">
      {ok ? <IconCheck size={14} color="var(--ok)" /> : <IconAlertTriangle size={14} color="var(--mantine-color-red-5)" />}
      <Text size="sm">{text}</Text>
    </Group>
  );
}

function CheckStep() {
  const s = useCharacter();
  if (!s.model) return <Empty>{t('character.needModel')}</Empty>;
  const failed = checksOf(s).filter((r) => !r.ok).length;
  const credit = s.credit;
  return (
    <Section title={t('character.step.check')} color={STEP.check.color} info={t('character.checkInfo')}>
      <Stack gap="xs">
        <CheckRow ok={!failed} text={failed ? t('side.checksFailed', { v0: failed }) : t('side.checksPassed')} />
        {credit && (
          <Text size="xs" c="dimmed">
            {t('character.creditInPack', { v0: credit })}
          </Text>
        )}
      </Stack>
    </Section>
  );
}

/** 导出 ▸ 导出模组包 on the character page: the checks, then the mod's details and the two exports. */
export function CharacterExportModal({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const s = useCharacter();
  const model = s.model;
  const rows = checksOf(s);
  return (
    <Modal opened={opened} onClose={onClose} title={t('actions.exportMod')} centered size="md">
      {!model ? (
        <Empty>{t('character.needModel')}</Empty>
      ) : (
        <Stack gap="xs">
          {rows.map((r) => (
            <CheckRow key={r.text} {...r} />
          ))}
          <ModForm ready={rows.every((r) => r.ok)} />
        </Stack>
      )}
    </Modal>
  );
}

const NAME = /^[A-Za-z0-9_]+$/;
const VERSION = /^\d+\.\d+\.\d+$/;

/** The Thunderstore mod's name, version, description and icon (the 3D view's picture until one is picked), and the two exports. */
function ModForm({ ready }: { ready: boolean }) {
  const skin = useCharacter((s) => s.skinId);
  const skinName = useCharacter((s) => s.name);
  const [name, setName] = useState('');
  const [version, setVersion] = useState('1.0.0');
  const [description, setDescription] = useState('');
  const [icon, setIcon] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setName(modName(skinName, 'Character_Skin'));
    void stageIcon().then(setIcon, () => setIcon(null));
  }, [skin]); // eslint-disable-line react-hooks/exhaustive-deps
  const pickIcon = async () => {
    const [p] = await window.forge.openDialog('file', [{ name: t('exportMod.images'), extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp'] }]);
    if (p) setIcon(p);
  };
  const run = async (job: () => Promise<unknown>) => {
    setBusy(true);
    await job();
    setBusy(false);
  };
  const formOk = NAME.test(name) && VERSION.test(version) && !!icon;
  return (
    <Stack gap="xs" mt="xs">
      <TextInput size="xs" label={t('exportMod.name')} description={t('exportMod.nameHint')} value={name} onChange={(e) => setName(e.currentTarget.value)} error={name && !NAME.test(name)} />
      <TextInput size="xs" label={t('exportMod.version')} value={version} onChange={(e) => setVersion(e.currentTarget.value)} error={!VERSION.test(version)} w={140} />
      <Textarea size="xs" label={t('exportMod.description')} value={description} onChange={(e) => setDescription(e.currentTarget.value)} maxLength={250} autosize minRows={2} />
      <Field label={t('exportMod.icon')}>
        <Group gap="xs" wrap="nowrap">
          {icon ? <Image src={fileUrl(icon)} w={56} h={56} radius="sm" fit="cover" /> : <Text size="xs">{t('exportMod.noIcon')}</Text>}
          <Button size="compact-xs" variant="default" onClick={() => void pickIcon()}>
            {t('exportMod.pickIcon')}
          </Button>
        </Group>
      </Field>
      <Button
        fullWidth
        leftSection={<IconWorldUpload size={15} />}
        disabled={!ready || !formOk}
        loading={busy}
        onClick={() => void run(() => exportCharacterMod({ name, version, description, icon: icon! }))}
      >
        {t('character.exportMod')}
      </Button>
      <Button fullWidth variant="default" leftSection={<IconPackageExport size={15} />} disabled={!ready} loading={busy} onClick={() => void run(exportCharacterPack)}>
        {t('character.exportPack')}
      </Button>
    </Stack>
  );
}

const PANELS: Record<Step, () => React.ReactElement> = {
  model: ModelStep,
  bones: BonesStep,
  arms: ArmsStep,
  springs: SpringsStep,
  materials: MaterialsStep,
  check: CheckStep,
};

/** The right panel's heading: the step, and in the list steps what is picked there (one material can be renamed here). */
function CharacterHead() {
  const s = useCharacter();
  const S = STEP[s.step];
  const head = { kind: t('character.title'), icon: S.icon, color: S.color };
  if ((s.step === 'materials' || s.step === 'arms') && s.model) {
    const picked = pickedMaterials(s);
    if (picked.length === 1) {
      const i = picked[0];
      const r = materialRow(s, i);
      return (
        <InspHead
          {...head}
          kind={`${stepTitle(s.step)} · ${groupName(r.group)}`}
          name={{
            value: s.matNames[i] ?? '',
            label: t('character.renameMaterial'),
            placeholder: r.name,
            onChange: (v) => {
              const next = { ...s.matNames };
              if (v.trim()) next[i] = v;
              else delete next[i];
              useCharacter.setState({ matNames: next });
            },
          }}
          meta={`${r.number}${fileMaterialName(s.materials[i]) && fileMaterialName(s.materials[i]) !== r.name ? ` · ${fileMaterialName(s.materials[i])}` : ''}`}
        />
      );
    }
    if (picked.length > 1)
      return (
        <InspHead
          {...head}
          kind={stepTitle(s.step)}
          title={t('character.pickedMaterials', { v0: picked.length })}
          meta={`${picked.map((i) => materialRow(s, i).name).join(t('character.note.comma'))} · ${t('character.editAll', { v0: picked.length })}`}
        />
      );
  }
  if (s.step === 'springs' && s.model) {
    const picked = s.springs.filter((x) => s.springSel.includes(x.id));
    const remove = (
      <Tooltip label={t('character.removeSpring')}>
        <ActionIcon
          variant="subtle"
          color="red"
          aria-label={t('character.removeSpring')}
          onClick={() => useCharacter.setState((x) => ({ springs: x.springs.filter((y) => !x.springSel.includes(y.id)), springSel: [], spring: null, hover: null }))}
        >
          <IconTrash size={15} />
        </ActionIcon>
      </Tooltip>
    );
    if (picked.length === 1) {
      const sp = picked[0];
      return (
        <InspHead
          {...head}
          kind={`${stepTitle(s.step)} · ${t(`character.preset.${sp.kind}`)}`}
          title={`${springLabel(s.springs, sp.id)}${sp.strands.length > 1 ? ` ×${sp.strands.length}` : ''}`}
          meta={t('character.springMeta', { v0: sp.strands.length, v1: Math.max(...sp.strands.map((x) => x.length)) })}
          actions={remove}
        />
      );
    }
    if (picked.length > 1)
      return <InspHead {...head} kind={stepTitle(s.step)} title={t('character.pickedSprings', { v0: picked.length })} meta={t('character.editAll', { v0: picked.length })} actions={remove} />;
  }
  return <InspHead {...head} title={stepTitle(s.step)} />;
}

export function CharacterInspector() {
  const step = useCharacter((s) => s.step);
  const Panel = PANELS[step];
  return (
    <>
      <CharacterHead />
      <Panel />
    </>
  );
}
