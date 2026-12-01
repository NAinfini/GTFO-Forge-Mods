// The 人物模型 tab's 3D view: the imported model, its matched joints (the one picked on the figure highlighted), the spring sets
// drawn on their bones (picked and added there), the body colliders, the moves played on it (clips.ts) and the spring bones played back from the backend's frames along them.
import { CameraControls, Grid, Html } from '@react-three/drei';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Button, Group, Loader, Menu, Paper, SegmentedControl, Select, Stack, Text, Title, Tooltip } from '@mantine/core';
import { IconBone, IconChevronUp, IconPlayerPause, IconPlayerPlay, IconUpload } from '@tabler/icons-react';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  BackSide,
  Box3,
  BufferAttribute,
  BufferGeometry,
  MeshBasicMaterial,
  SkeletonHelper,
  SkinnedMesh as SkinnedMeshObject,
  Vector3,
  type Bone,
  type Group as GroupObject,
  type Mesh,
  type Object3D,
  type SkinnedMesh,
} from 'three';
import type CameraControlsImpl from 'camera-controls';
import { t } from '../i18n';
import { useWidth } from '../ui/useWidth';
import { CONTROL_SPACE, type CharmMotion } from '../viewport/refs';
import { MOTION_SECONDS, PREVIEW_FPS, SETTLE_SECONDS } from '../viewport/motion';
import {
  addSpring,
  boneOf,
  buildArms,
  CHARACTER_LIGHTS,
  chooseModel,
  colliders,
  looseRoots,
  materialSlot,
  modelScene,
  modelVersion,
  onModel,
  pose,
  reopenCharacter,
  restPose,
  showBody,
  simulate,
  springLabel,
  type SpringFrames,
} from './model';
import { clipPlayer, MOTIONS, motionShipped, type ClipPlayer, type MotionGroup } from './clips';
import { pickRows } from '../ui/GroupList';
import { matchOf, matchReady, useCharacter } from './state';

const useModel = () => {
  useSyncExternalStore(onModel, modelVersion);
  return modelScene();
};

const LIT = '#ff9a3c';

/** The 3D view's camera controls and the model's box, for the AI control port's character camera (aiControl.ts characterPreview). */
export const stageView: { controls: CameraControlsImpl | null; box: Box3 | null } = { controls: null, box: null };

/** A dot kept on its bone every frame, so it follows the moves. The marks are mounted after <Motion />: they read the bones once the
 * frame's pose is set. */
function BoneDot({ bone, radius, color, label, onPick, onHover }: { bone: Bone; radius: number; color: string; label?: string; onPick(e: MouseEvent): void; onHover?(on: boolean): void }) {
  const ref = useRef<Mesh>(null);
  useFrame(() => void (ref.current && bone.getWorldPosition(ref.current.position)));
  return (
    <mesh ref={ref} renderOrder={10} onClick={(e) => (e.stopPropagation(), onPick(e.nativeEvent))} onPointerOver={(e) => (e.stopPropagation(), onHover?.(true))} onPointerOut={() => onHover?.(false)}>
      <sphereGeometry args={[radius, 12, 8]} />
      <meshBasicMaterial color={color} depthTest={false} transparent opacity={0.9} />
      {label && (
        <Html center position={[0, radius * 4, 0]} pointerEvents="none" className="bone-tip">
          {label}
        </Html>
      )}
    </mesh>
  );
}

function Joints({ size }: { size: number }) {
  const s = useCharacter();
  return (
    <>
      {Object.entries(matchOf(s)).map(([joint, name]) => {
        const bone = boneOf(name);
        const picked = s.joint === joint;
        return bone && <BoneDot key={joint} bone={bone} radius={size * (picked ? 0.013 : 0.007)} color={picked ? LIT : '#4fd18b'} onPick={() => useCharacter.setState({ joint, step: 'bones' })} />;
      })}
    </>
  );
}

/** A spring set clicked on the figure: picked alone, or added to (Ctrl) the sets picked in the list. */
function pickSpring(id: string, e: MouseEvent) {
  const s = useCharacter.getState();
  const springSel = pickRows(
    s.springs.map((x) => x.id),
    s.springSel,
    s.spring,
    id,
    e,
  );
  useCharacter.setState({ springSel, spring: id });
}

const MARK = new MeshBasicMaterial({ color: '#ff7a2f', transparent: true, opacity: 0.22, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
const OUTLINE = new MeshBasicMaterial({ color: '#ff7a2f', side: BackSide });
OUTLINE.userData.width = { value: 0.004 };
OUTLINE.onBeforeCompile = (shader) => {
  shader.uniforms.outlineWidth = OUTLINE.userData.width;
  shader.vertexShader = shader.vertexShader
    .replace('void main() {', 'uniform float outlineWidth;\nvoid main() {')
    .replace('#include <skinning_vertex>', '#include <skinning_vertex>\n  transformed += normalize(objectNormal) * outlineWidth;');
};
const UNMARKED = new MeshBasicMaterial({ visible: false });
const noRay = () => undefined;

/** The materials picked in the list, lit on the model: each skinned mesh drawn again on its own skeleton with only those materials,
 * in the pick colour over the model. */
function MaterialMarks({ scene }: { scene: GroupObject }) {
  const step = useCharacter((s) => s.step);
  const mats = useCharacter((s) => s.mats);
  const view = useCharacter((s) => s.view);
  useEffect(() => {
    if ((step !== 'materials' && step !== 'arms') || !mats.length || view !== 'body') return;
    const meshes: SkinnedMesh[] = [];
    scene.traverse((o) => void ((o as SkinnedMesh).isSkinnedMesh && !o.userData.mark && meshes.push(o as SkinnedMesh)));
    const added: Object3D[] = [];
    // The outline is the picked surfaces' back faces pushed out along their normals by a share of the model's height.
    const box = new Box3().setFromObject(scene);
    OUTLINE.userData.width.value = (box.max.y - box.min.y) * 0.0025;
    for (const mesh of meshes) {
      const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const picked = list.map((m) => mats.includes(materialSlot(m) ?? -1));
      if (!picked.includes(true)) continue;
      for (const [look, order] of [
        [MARK, 5],
        [OUTLINE, 4],
      ] as const) {
        const marks = picked.map((on) => (on ? look : UNMARKED));
        const mark = new SkinnedMeshObject(mesh.geometry, Array.isArray(mesh.material) ? marks : marks[0]);
        mark.bind(mesh.skeleton, mesh.bindMatrix);
        mark.position.copy(mesh.position);
        mark.quaternion.copy(mesh.quaternion);
        mark.scale.copy(mesh.scale);
        mark.userData.mark = true;
        mark.raycast = noRay;
        mark.frustumCulled = false;
        mark.renderOrder = order;
        mesh.parent!.add(mark);
        added.push(mark);
      }
    }
    return () => added.forEach((m) => m.removeFromParent());
  }, [scene, step, mats, view]);
  return null;
}

/** A click on the model in the materials or arms step picks the material under the pointer (Ctrl adds or removes it); a drag to turn
 * the view picks nothing. */
function pickMaterial(e: ThreeEvent<MouseEvent>) {
  const s = useCharacter.getState();
  if ((s.step !== 'materials' && s.step !== 'arms') || e.delta > 4) return;
  e.stopPropagation();
  const mesh = e.object as Mesh;
  const m = Array.isArray(mesh.material) ? mesh.material[e.face?.materialIndex ?? 0] : mesh.material;
  const slot = m && materialSlot(m);
  if (slot === undefined) return;
  const ctrl = e.nativeEvent.ctrlKey || e.nativeEvent.metaKey;
  useCharacter.setState({ mats: ctrl ? (s.mats.includes(slot) ? s.mats.filter((x) => x !== slot) : [...s.mats, slot]) : [slot] });
}

const hoverOn = (id: string) => (on: boolean) => useCharacter.setState((s) => (on ? { hover: id } : s.hover === id ? { hover: null } : {}));
const strandBones = (names: string[][]) => names.map((strand) => strand.map(boneOf).filter((b): b is Bone => !!b));
const at = new Vector3();

/** A set's strands as lines from bone to bone, redrawn every frame. */
function StrandLines({ names, color }: { names: string[][]; color: string }) {
  const bones = useMemo(() => strandBones(names), [names]);
  const geometry = useMemo(() => {
    const pairs = bones.reduce((n, strand) => n + Math.max(0, strand.length - 1), 0);
    return new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(pairs * 6), 3));
  }, [bones]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useFrame(() => {
    const points = geometry.getAttribute('position') as BufferAttribute;
    let i = 0;
    for (const strand of bones)
      for (let k = 0; k + 1 < strand.length; k++)
        for (const bone of [strand[k]!, strand[k + 1]!]) {
          bone.getWorldPosition(at);
          points.setXYZ(i++, at.x, at.y, at.z);
        }
    points.needsUpdate = true;
  });
  return (
    <lineSegments geometry={geometry} frustumCulled={false} renderOrder={9}>
      <lineBasicMaterial color={color} depthTest={false} transparent opacity={0.9} />
    </lineSegments>
  );
}

/** The spring sets on the figure: each set's bones as dots joined by lines, the one picked or under the pointer (here or in the
 * list) lit and named; a click picks it. The grey dots are bones a new set can start at; a click on one adds the set. */
function Springs({ size }: { size: number }) {
  const s = useCharacter();
  const loose = useMemo(() => looseRoots(s), [s.auto, s.picked, s.springs, s.bones]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      {s.springs.map((sp) => {
        const lit = s.springSel.includes(sp.id) || s.hover === sp.id;
        const color = lit ? LIT : '#b48cff';
        return (
          <group key={sp.id}>
            <StrandLines names={sp.strands} color={color} />
            {strandBones(sp.strands).flatMap((strand, i) =>
              strand.map((bone, k) => (
                <BoneDot
                  key={`${i}-${k}`}
                  bone={bone}
                  radius={size * (lit ? 0.007 : 0.0045)}
                  color={color}
                  label={s.hover === sp.id && !i && !k ? springLabel(s.springs, sp.id) : undefined}
                  onPick={(e) => pickSpring(sp.id, e)}
                  onHover={hoverOn(sp.id)}
                />
              )),
            )}
          </group>
        );
      })}
      {loose.map((name) => (
        <BoneDot
          key={name}
          bone={boneOf(name)!}
          radius={size * (s.hover === name ? 0.007 : 0.0045)}
          color={s.hover === name ? LIT : '#9aa7b5'}
          label={s.hover === name ? `+ ${name}` : undefined}
          onPick={() => addSpring(name)}
          onHover={hoverOn(name)}
        />
      ))}
    </>
  );
}

const UP = new Vector3(0, 1, 0);

function Colliders() {
  const s = useCharacter();
  const caps = useMemo(() => colliders(), [s.colliders, s.capsules, s.auto, s.picked]); // eslint-disable-line react-hooks/exhaustive-deps
  const meshes = useRef<(Mesh | null)[]>([]);
  // Each capsule is put between its bones every frame, so it follows the moves.
  useFrame(() =>
    colliders().forEach((c, i) => {
      const mesh = meshes.current[i];
      if (!mesh) return;
      const dir = c.b.clone().sub(c.a);
      mesh.position.copy(c.a).add(c.b).multiplyScalar(0.5);
      if (dir.length() > 1e-6) mesh.quaternion.setFromUnitVectors(UP, dir.normalize());
    }),
  );
  return (
    <>
      {caps.map((c, i) => {
        const length = c.a.distanceTo(c.b);
        return (
          <mesh key={i} ref={(m) => void (meshes.current[i] = m)}>
            <capsuleGeometry args={[c.radius, length, 4, 12]} />
            <meshBasicMaterial color="#3cc8ff" wireframe transparent opacity={0.35} />
          </mesh>
        );
      })}
    </>
  );
}

// The clip's own clock (seconds since it started, at its speed); a click on the playing clip starts it again.
let clipTime = 0;
const restartClip = () => void (clipTime = 0);
// The last moment the spring bones are worked out for at once (the backend's frame limit, frames 0 to 1199).
const SPRING_LAST = 1199 / PREVIEW_FPS;
const mod = (x: number, d: number) => ((x % d) + d) % d;
const clipMoment = (time: number, duration: number, loop: boolean) => (duration <= 0 ? 0 : loop ? mod(time, duration) : Math.min(Math.max(time, 0), duration));

/** How the springs are worked out for a clip, in the simulation's own time: SETTLE_SECONDS first, over which the strands drop from the
 * pose they were imported in and come to rest on the moving body before the clip's time 0 is shown (a looping clip already playing
 * into it, a once-only one held at its first pose), then a looping clip twice, else once and SETTLE_SECONDS held; no further than the
 * backend's limit. */
interface SpringPlan {
  warm: number;
  last: number;
  duration: number;
  loop: boolean;
}
const springPlan = (duration: number, loop: boolean): SpringPlan => ({
  warm: SETTLE_SECONDS,
  last: Math.min(SETTLE_SECONDS + (loop ? 2 * duration : duration + SETTLE_SECONDS), SPRING_LAST),
  duration,
  loop,
});
/** The clip moment the model is posed at for simulation time `s`. */
const planClip = (plan: SpringPlan, s: number) => clipMoment(s - plan.warm, plan.duration, plan.loop);
/** The simulation time shown at clip time `time` (between frames: pose interpolates), and for a looping clip past what was worked out,
 * the replayed last round with the seam it closes: its frames are moved by `share` of (end - start), all of it at the round's start,
 * none at its end, so the wrap from the end back to the start shows no jump. A round longer than what could be worked out after the
 * settling plays its covered part and holds its last frame. */
function springAt(plan: SpringPlan, time: number): { at: number; seam?: { start: number; end: number; share: number } } {
  const { warm, last, duration: d } = plan;
  const s = warm + Math.max(time, 0);
  if (s <= last || d <= 0) return { at: Math.min(s, last) };
  if (!plan.loop) return { at: last };
  const start = last - d;
  if (start < warm) return { at: Math.min(warm + mod(time, d), last) };
  const at = start + mod(s - start, d);
  return { at, seam: { start, end: last, share: 1 - (at - start) / d } };
}

/** Plays the chosen clip on the model (clips.ts) and the spring bones with it: asks the backend again whenever the sets, colliders,
 * the clip or the motion change, and poses the bones each frame from the answer. */
function Motion() {
  const springs = useCharacter((s) => s.springs);
  const coll = useCharacter((s) => s.colliders);
  const capsules = useCharacter((s) => s.capsules);
  const motion = useCharacter((s) => s.motion);
  const clipId = useCharacter((s) => s.clip);
  const loop = useCharacter((s) => s.loop);
  const auto = useCharacter((s) => s.auto);
  const picked = useCharacter((s) => s.picked);
  const version = useSyncExternalStore(onModel, modelVersion);
  const [player, setPlayer] = useState<ClipPlayer | null>(null);
  // The spring frames and the model they were simulated on: a new model's bones are not the old frames' bones.
  const sets = useRef<{ model: number; frames: SpringFrames[] }>({ model: -1, frames: [] });
  useEffect(() => {
    let live = true;
    setPlayer(null);
    restPose();
    clipTime = 0;
    if (clipId)
      void clipPlayer(clipId).then((p) => {
        if (!live) return;
        if (p) setPlayer(p);
        else useCharacter.setState({ clip: null, playing: false });
      });
    return () => void (live = false);
  }, [clipId, auto, picked, version]);
  useEffect(() => {
    let live = true;
    const moving = motion && (performance.now() - motion.at) / 1000 < MOTION_SECONDS[motion.kind] + SETTLE_SECONDS;
    const id = setTimeout(() => {
      const model = modelVersion();
      const plan = player && springPlan(player.duration, loop);
      const run = plan
        ? simulate(null, {
            count: Math.floor(plan.last * PREVIEW_FPS) + 1,
            at: (i) => player.sample(planClip(plan, i / PREVIEW_FPS)),
          })
        : simulate(moving ? motion.kind : null);
      void run.then((r) => {
        if (!live) return;
        restPose();
        sets.current = { model, frames: r };
      });
    }, 150);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [springs, coll, capsules, motion, player, loop]);
  useFrame((_, delta) => {
    const frames = sets.current.model === modelVersion() ? sets.current.frames : [];
    if (!player) {
      for (const set of frames) pose(set, ((performance.now() - set.started) / 1000) * PREVIEW_FPS);
      return;
    }
    const s = useCharacter.getState();
    if (s.playing) clipTime += Math.min(delta, 0.1) * s.speed;
    player.sample(clipMoment(clipTime, player.duration, s.loop));
    const { at, seam } = springAt(springPlan(player.duration, s.loop), clipTime);
    for (const set of frames) pose(set, at * PREVIEW_FPS, seam && { start: seam.start * PREVIEW_FPS, end: seam.end * PREVIEW_FPS, share: seam.share });
  });
  return null;
}

/** The first-person arms view: the model's own meshes hidden and the arms the game cuts from it shown on the same skeleton (so the
 * moves play on them), built again when the match or the left-out materials change; the camera frames them once. */
function ArmsView({ controls }: { controls: React.RefObject<CameraControlsImpl | null> }) {
  const view = useCharacter((s) => s.view);
  const auto = useCharacter((s) => s.auto);
  const picked = useCharacter((s) => s.picked);
  const hide = useCharacter((s) => s.hide);
  const ready = useCharacter((s) => matchReady(s.check) && !!s.check?.arms);
  const version = useSyncExternalStore(onModel, modelVersion);
  const framed = useRef(false);
  const get = useThree((s) => s.get);
  useEffect(() => {
    if (view !== 'arms' || !ready) return;
    let live = true;
    let mesh: SkinnedMesh | null = null;
    showBody(false);
    void buildArms().then((m) => {
      if (!live) {
        m?.removeFromParent();
        m?.geometry.dispose();
        return;
      }
      mesh = m;
      if (m && !framed.current) {
        framed.current = true;
        m.geometry.computeBoundingBox();
        frame(controls.current, new Box3().setFromObject(m, true), get().size.height, true);
      }
    });
    return () => {
      live = false;
      mesh?.removeFromParent();
      mesh?.geometry.dispose();
      showBody(true);
    };
  }, [view, ready, auto, picked, hide, version, controls, get]);
  useEffect(() => {
    if (view === 'body') framed.current = false;
  }, [view]);
  return null;
}

function Scene() {
  const scene = useModel();
  const showBones = useCharacter((s) => s.showBones);
  const step = useCharacter((s) => s.step);
  const helper = useMemo(() => (scene ? new SkeletonHelper(scene) : null), [scene]);
  const view = useCharacter((s) => s.view);
  const controls = useRef<CameraControlsImpl>(null);
  const height = useThree((s) => s.size.height);
  const width = useThree((s) => s.size.width);
  // Whether the user has moved the camera since the model was framed; until then a resized view frames it again.
  const moved = useRef(false);
  const box = useMemo(() => (scene ? new Box3().setFromObject(scene) : null), [scene]);
  useEffect(() => {
    stageView.box = box;
    stageView.controls = controls.current;
    moved.current = false;
  }, [box]);
  // Frames a newly imported model whatever its size, its head and feet clear of the controls along the top and the bottom.
  useEffect(() => {
    if (box && view === 'body' && !moved.current) frame(controls.current, box, height, false);
  }, [box, view, height, width]);
  return (
    <>
      <ambientLight intensity={CHARACTER_LIGHTS.ambient} />
      <directionalLight position={CHARACTER_LIGHTS.key.position} intensity={CHARACTER_LIGHTS.key.intensity} />
      <directionalLight position={CHARACTER_LIGHTS.fill.position} intensity={CHARACTER_LIGHTS.fill.intensity} />
      <Grid args={[10, 10]} cellSize={0.25} sectionSize={1} cellColor="#2a3340" sectionColor="#3b4a5c" fadeDistance={12} infiniteGrid />
      {scene && <primitive object={scene} onClick={pickMaterial} />}
      {scene && <MaterialMarks scene={scene} />}
      {scene && showBones && helper && <primitive object={helper} />}
      {scene && <Motion />}
      {scene && step === 'springs' && <Colliders />}
      {box && showBones && step === 'bones' && <Joints size={box.max.y - box.min.y} />}
      {box && showBones && step === 'springs' && <Springs size={box.max.y - box.min.y} />}
      {scene && <ArmsView controls={controls} />}
      <CameraControls ref={controls} makeDefault onStart={() => void (moved.current = true)} />
    </>
  );
}

/** Frames `box` whole, its top and bottom CONTROL_SPACE pixels clear of the view's edges (where the controls float). */
function frame(c: CameraControlsImpl | null, box: Box3, height: number, animate: boolean) {
  const pad = ((box.max.y - box.min.y) * CONTROL_SPACE) / Math.max(1, height - 2 * CONTROL_SPACE);
  void c?.fitToBox(box, animate, { paddingTop: pad, paddingBottom: pad });
}

const SWINGS: { id: CharmMotion; key: 'character.shake' | 'character.run' | 'character.turn' }[] = [
  { id: 'shake', key: 'character.shake' },
  { id: 'run', key: 'character.run' },
  { id: 'turn', key: 'character.turn' },
];

const SPEEDS = ['0.25', '0.5', '1'];

/** The bar along the bottom of the view: the move to play (the game's own and the try-out ones in one list), play or pause, loop and
 * speed, then the three spring swings, and back to rest. Greyed with the reason until the bones are matched. */
function MotionBar() {
  const check = useCharacter((s) => s.check);
  const clip = useCharacter((s) => s.clip);
  const playing = useCharacter((s) => s.playing);
  const loop = useCharacter((s) => s.loop);
  const speed = useCharacter((s) => s.speed);
  const springs = useCharacter((s) => s.springs.length);
  const ready = matchReady(check);
  const { ref, width } = useWidth<HTMLDivElement>();
  // Narrower than both pills need (both sides open on a small window), the three swings wait in a 试一下 menu.
  const narrow = width < 720;
  const shipped = MOTIONS.filter((m) => motionShipped(m.id));
  const choose = (id: string | null) => {
    if (!id) return;
    restartClip();
    const m = MOTIONS.find((x) => x.id === id)!;
    useCharacter.setState({ clip: id, playing: true, motion: null, ...(clip === id ? {} : { loop: m.loop }) });
  };
  const group = (g: MotionGroup, label: string) => ({
    group: label,
    items: shipped.filter((m) => m.group === g).map((m) => ({ value: m.id, label: t(`character.motion.${m.id}` as 'character.motion.idle') })),
  });
  return (
    <div className="vdock b motions" ref={ref}>
      {/* A copy without moves shows no move list at all (the swings stay: they need spring bones, not moves). */}
      {!!shipped.length && (
        <Tooltip label={t('character.motionNeedsBones', { step: t('character.step.bones') })} disabled={ready}>
          <Group className="pill" gap={2} wrap="nowrap">
            <span className="vlabel">{t('character.motionPick')}</span>
            <Select
              size="xs"
              w={130}
              aria-label={t('character.motionPick')}
              placeholder={t('character.motionRest')}
              disabled={!ready}
              data={[group('game', t('character.motionGame')), group('mixamo', t('character.motionTry'))]}
              value={clip}
              onChange={choose}
              comboboxProps={{ position: 'top-start' }}
            />
            <Button
              size="compact-xs"
              variant="subtle"
              color="gray"
              disabled={!ready || !clip}
              leftSection={playing ? <IconPlayerPause size={14} /> : <IconPlayerPlay size={14} />}
              onClick={() => useCharacter.setState({ playing: !playing })}
            >
              {t(playing ? 'character.motionPause' : 'character.motionPlay')}
            </Button>
            <Button size="compact-xs" variant={loop ? 'light' : 'subtle'} color="gray" disabled={!ready || !clip} aria-pressed={loop} onClick={() => useCharacter.setState({ loop: !loop })}>
              {t('character.motionLoop')}
            </Button>
            <SegmentedControl
              size="xs"
              aria-label={t('character.motionSpeed')}
              data={SPEEDS.map((v) => ({ value: v, label: `${v}×` }))}
              value={String(speed)}
              disabled={!ready || !clip}
              onChange={(v) => useCharacter.setState({ speed: Number(v) })}
            />
          </Group>
        </Tooltip>
      )}
      <div className="pill">
        {!narrow && <span className="vlabel">{t('character.motionTryLabel')}</span>}
        {narrow ? (
          <Menu position="top" withinPortal>
            <Menu.Target>
              <Button size="compact-xs" variant="subtle" color="gray" disabled={!springs} rightSection={<IconChevronUp size={12} />}>
                {t('character.motionTryLabel')}
              </Button>
            </Menu.Target>
            <Menu.Dropdown>
              {SWINGS.map((m) => (
                <Menu.Item key={m.id} onClick={() => useCharacter.setState({ clip: null, playing: false, motion: { kind: m.id, at: performance.now() } })}>
                  {t(m.key)}
                </Menu.Item>
              ))}
            </Menu.Dropdown>
          </Menu>
        ) : (
          SWINGS.map((m) => (
            <Button
              key={m.id}
              size="compact-xs"
              variant="subtle"
              color="gray"
              disabled={!springs}
              onClick={() => useCharacter.setState({ clip: null, playing: false, motion: { kind: m.id, at: performance.now() } })}
            >
              {t(m.key)}
            </Button>
          ))
        )}
        <span className="vsep" />
        <Button size="compact-xs" variant="subtle" color="gray" disabled={!clip} onClick={() => useCharacter.setState({ clip: null, playing: false })}>
          {t('character.motionRest')}
        </Button>
      </div>
    </div>
  );
}

/** Along the top of the view: the whole model or the first-person arms on the left, whether the bones are drawn on the right. */
function ViewBar() {
  const showBones = useCharacter((s) => s.showBones);
  const view = useCharacter((s) => s.view);
  const ready = useCharacter((s) => matchReady(s.check));
  const arms = useCharacter((s) => !!s.check?.arms);
  return (
    <div className="vdock t">
      <Tooltip label={!ready ? t('character.armsNeedsBones', { step: t('character.step.bones') }) : arms ? t('character.viewInfo') : t('character.note.noArms')} multiline w={280}>
        <div className="pill">
          <SegmentedControl
            size="xs"
            disabled={!ready}
            data={[
              { value: 'body', label: t('character.viewBody') },
              { value: 'arms', label: t('character.viewArms'), disabled: !arms },
            ]}
            value={view}
            onChange={(v) => useCharacter.setState({ view: v as 'body' | 'arms' })}
          />
        </div>
      </Tooltip>
      <div className="pill end">
        <Tooltip label={t('character.showBonesInfo')}>
          <Button
            size="compact-xs"
            variant={showBones ? 'light' : 'subtle'}
            color="gray"
            leftSection={<IconBone size={14} />}
            aria-pressed={showBones}
            onClick={() => useCharacter.setState({ showBones: !showBones })}
          >
            {t('character.showBones')}
          </Button>
        </Tooltip>
      </div>
    </div>
  );
}

export function CharacterStage() {
  const model = useCharacter((s) => s.model);
  const loading = useCharacter((s) => s.loading);
  // The character skin edited last comes back when the tab first shows.
  useEffect(() => void reopenCharacter(), []);
  return (
    <main className="stage">
      {model && <ViewBar />}
      <div className="stage-canvas">
        <Canvas gl={{ preserveDrawingBuffer: true, antialias: true, alpha: true }} dpr={[1, 2]} camera={{ position: [0, 1.2, 3.2], fov: 40 }}>
          <Scene />
        </Canvas>
        {loading && (
          <div className="stage-empty">
            <Loader type="bars" size="sm" />
          </div>
        )}
        {!model && !loading && (
          <div className="stage-empty">
            <Paper className="card" bg="transparent">
              <Stack align="center">
                <Title order={2}>{t('character.emptyTitle')}</Title>
                <Text c="dimmed" ta="center">
                  {t('character.emptyText')}
                </Text>
                <Button leftSection={<IconUpload size={16} />} onClick={() => void chooseModel()}>
                  {t('character.choose')}
                </Button>
              </Stack>
            </Paper>
          </div>
        )}
      </div>
      {model && <MotionBar />}
    </main>
  );
}
