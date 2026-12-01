import { ActionIcon, Badge, Checkbox, CloseButton, ScrollArea, Select, TextInput, Tooltip } from '@mantine/core';
import {
  IconArrowBackUp,
  IconBox,
  IconBulb,
  IconChevronRight,
  IconCopy,
  IconCube,
  IconDeviceDesktop,
  IconEye,
  IconEyeOff,
  IconFocus2,
  IconFlame,
  IconHandFinger,
  IconHandGrab,
  IconHandStop,
  IconListTree,
  IconMovie,
  IconPalette,
  IconPaperclip,
  IconPencil,
  IconPlus,
  IconSearch,
  IconSphere,
  IconSquare,
  IconTrash,
  IconViewfinder,
  type Icon as TablerIcon,
} from '@tabler/icons-react';
import { Fragment, useState, type ReactNode } from 'react';
import { attachedOf, attachmentMaterial, type Attachment, CHANNELS, type CodeEffect, type DynamicLayer } from '../protocol';
import { attachmentName, editorOf, materialName, materialOf, partTransformOf, pendingKey, renameMaterial, useItem, useStore, sameSelection, type Selection } from '../store';
import type { CatalogPart } from '../protocol';
import { showTab, useTab } from './InspectorTabs';
import { PanelHead, pressPanel, type BarItem } from './Sidebars';
import { AttachmentAddMenu, PartAddMenu } from './AddMenu';
import { kindOf } from './LiveryPanel';
import { layersOf, liveryName, updateLivery } from '../livery';
import { layerName } from '../frames';
import { updateCodeEffect } from '../codeFx';
import { FEATURE, Info } from './Features';
import { hiddenMeshes, partTarget, useSceneVersion } from '../viewport/refs';
import { focusSelection } from '../viewport/Viewport';
import { HOLD_COLOR } from '../viewport/HoldPointMarks';
import { localName, partLabel, t } from '../i18n';
import { lightPoint, pieceChanged, pieceLabel } from '../pieces';

/** A row's hover: the pointer over it shows the thing in the 3D view, and the pointer over the thing in the 3D view marks
 * the row (store `hover`). */
function useHover(target: NonNullable<Selection>) {
  const on = useStore((s) => sameSelection(s.hover, target));
  const { setHover } = useStore.getState();
  return { 'data-hover': on || undefined, onMouseEnter: () => setHover(target), onMouseLeave: () => setHover(null) };
}

/** A row's eye: shown on hover, and always while the thing is hidden. */
function Eye({ visible, onToggle, label, disabled }: { visible: boolean; onToggle: () => void; label?: string; disabled?: boolean }) {
  const text = label ?? (visible ? t('leftRail.k10') : t('leftRail.k11'));
  return (
    <Tooltip label={text}>
      <ActionIcon
        variant="subtle"
        color={visible ? 'gray' : 'flare'}
        size="sm"
        aria-label={text}
        data-keep={!visible || undefined}
        data-disabled={disabled || undefined}
        onClick={(e) => (e.stopPropagation(), disabled || onToggle())}
      >
        {visible ? <IconEye size={14} /> : <IconEyeOff size={14} />}
      </ActionIcon>
    </Tooltip>
  );
}

function EyeToggle({ part, sub }: { part: string; sub?: string | null }) {
  const visible = useStore((s) => partTransformOf(s.doc, part, sub)?.visible !== false);
  useSceneVersion();
  // Hiding a node hides its own part's meshes only (not a part mounted on it); a mount point alone has nothing to hide.
  const obj = partTarget(part, sub);
  const empty = visible && !!obj && !hiddenMeshes(part, obj).length;
  return (
    <Eye
      visible={visible}
      disabled={empty}
      label={empty ? t('leftRail.nothingToHide') : undefined}
      onToggle={() => useStore.getState().setPartTransform(part, sub, (t) => void (t.visible = visible ? false : null))}
    />
  );
}

function AttachmentRow({ a, depth }: { a: Attachment; depth: number }) {
  const selected = useStore((s) => s.selection?.kind === 'attachment' && s.selection.id === a.id);
  const name = useStore((s) => attachmentName(s.doc, a));
  const [renaming, setRenaming] = useState(false);
  const { select, updateAttachment, duplicateAttachment, removeAttachment } = useStore.getState();
  const visible = a.visible !== false;
  const stop = (fn: () => void) => (e: React.MouseEvent) => (e.stopPropagation(), fn());
  const Icon = a.screen ? IconDeviceDesktop : a.charm ? IconPaperclip : a.hologram ? IconSphere : IconBox;
  const hover = useHover({ kind: 'attachment', id: a.id! });
  const material = attachmentMaterial(a.id!);
  const paint = useStore((s) => materialOf(s.doc, material));
  return (
    <>
      <div
        {...hover}
        className={`part child attach ${visible ? '' : 'off'}`}
        style={{ ['--depth' as string]: depth }}
        role="option"
        aria-selected={selected}
        onClick={() => {
          select({ kind: 'attachment', id: a.id! });
          focusSelection();
        }}
      >
        <Icon size={14} className="kind-icon" />
        {renaming ? (
          <TextInput
            size="xs"
            autoFocus
            defaultValue={name}
            style={{ flex: 1 }}
            onClick={(e) => e.stopPropagation()}
            onBlur={(e) => {
              const typed = e.currentTarget.value.trim();
              if (typed && typed !== name) updateAttachment(a.id!, (x) => void (x.name = typed));
              setRenaming(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
              if (e.key === 'Escape') setRenaming(false);
            }}
          />
        ) : (
          <span className="label" title={t('leftRail.k12')} onDoubleClick={stop(() => setRenaming(true))}>
            {name}
          </span>
        )}
        <span className="row-actions">
          <Tooltip label={t('leftRail.k13')}>
            <ActionIcon variant="subtle" color="gray" size="sm" aria-label={t('leftRail.k13')} onClick={stop(() => setRenaming(true))}>
              <IconPencil size={13} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label={t('leftRail.k14')}>
            <ActionIcon variant="subtle" color="gray" size="sm" aria-label={t('leftRail.k14')} onClick={stop(() => duplicateAttachment(a.id!))}>
              <IconCopy size={13} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label={t('leftRail.k15')}>
            <ActionIcon variant="subtle" color="red" size="sm" aria-label={t('leftRail.k15')} onClick={stop(() => removeAttachment(a.id!))}>
              <IconTrash size={13} />
            </ActionIcon>
          </Tooltip>
          <Eye visible={visible} onToggle={() => updateAttachment(a.id!, (x) => void (x.visible = !visible))} />
          {a.mesh && (
            <AttachmentAddMenu id={a.id!}>
              <ActionIcon className="row-add" variant="subtle" size="sm" aria-label={t('addMenu.title')} onClick={(e) => e.stopPropagation()}>
                <IconPlus size={14} />
              </ActionIcon>
            </AttachmentAddMenu>
          )}
        </span>
      </div>
      {/* The paint and animated layers on its model, as under a part. */}
      {[...layersOf(paint)].reverse().map((l) => (
        <ChildRow
          key={l.id}
          depth={depth + 1}
          icon={kindOf(l.kind).icon}
          name={liveryName(l)}
          visible={l.visible !== false}
          onToggle={() => updateLivery(material, l.id!, (x) => void (x.visible = x.visible === false))}
          target={{ kind: 'livery', material, id: l.id! }}
        />
      ))}
      {((paint?.layers ?? []).filter(Boolean) as DynamicLayer[]).map((l) => (
        <ChildRow
          key={l.id}
          depth={depth + 1}
          icon={IconMovie}
          name={layerName(l)}
          visible={l.visible !== false}
          onToggle={() => useStore.getState().updateLayer(material, l.id!, (x) => void (x.visible = x.visible === false))}
          target={{ kind: 'layer', material, id: l.id! }}
        />
      ))}
    </>
  );
}

/** A paint layer, animated layer or code effect in the tree (`depth` levels in): its kind's icon, its name and its eye. */
function ChildRow({
  icon: Icon,
  depth,
  name,
  visible,
  onToggle,
  target,
}: {
  icon: TablerIcon;
  depth: number;
  name?: string | null;
  visible: boolean;
  onToggle: () => void;
  target: NonNullable<Selection>;
}) {
  const selected = useStore((s) => sameSelection(s.selection, target));
  const hover = useHover(target);
  return (
    <div {...hover} className={`part child ${visible ? '' : 'off'}`} style={{ ['--depth' as string]: depth }} role="option" aria-selected={selected} onClick={() => useStore.getState().select(target)}>
      <Icon size={14} className="kind-icon" />
      <span className="label">{name}</span>
      <span className="row-actions">
        <Eye visible={visible} onToggle={onToggle} />
      </span>
    </div>
  );
}

/** A part's or sub-part's row (the 3D view hovers parts without their sub-part, so it marks the part's own row). */
function PartRow({ target, ...props }: { target: { kind: 'part'; id: string; sub: string | null } } & React.HTMLAttributes<HTMLDivElement>) {
  return <div {...useHover(target)} {...props} />;
}

/** Puts an original piece back as the game builds it: shown, in its own place, with its own model. */
const resetPiece = (part: string, path: string) => {
  const s = useStore.getState();
  if (partTransformOf(s.doc, part, path)?.mesh) s.setPartMesh(part, path, null);
  s.setPartTransform(part, path, (x) => void Object.assign(x, { position: null, rotation: null, scale: null, visible: null }));
};

/** Which parts are open, kept per work; a part not yet toggled is open when it holds something the author added. */
function useOpenParts(docId: string) {
  const key = `sf.partTree.${docId}`;
  const read = (): Record<string, boolean> => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, boolean>;
    } catch {
      return {};
    }
  };
  const [state, setState] = useState(() => ({ key, open: read() }));
  const open = state.key === key ? state.open : read();
  if (state.key !== key) setState({ key, open });
  const toggle = (id: string, value: boolean) => {
    const next = { ...open, [id]: value };
    setState({ key, open: next });
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* the open state is a convenience */
    }
  };
  return [open, toggle] as const;
}

/** A heading row inside the tree (涂装, 动态, 挂件, 特效): its fold arrow, name and count; a click on it opens what it lists (`onOpen`),
 *  the arrow folds it, and `add` is its 「+」. */
function GroupRow({
  icon: Icon,
  label,
  count,
  depth,
  open,
  onFold,
  onOpen,
  add,
}: {
  icon: TablerIcon;
  label: string;
  count: number;
  depth: number;
  open: boolean;
  onFold: () => void;
  onOpen?: () => void;
  add?: ReactNode;
}) {
  return (
    <div className="part child group-row" style={{ ['--depth' as string]: depth }} role="option" aria-selected={false} aria-label={label} onClick={onOpen ?? onFold}>
      <ActionIcon
        className="twist"
        variant="subtle"
        color="gray"
        size="sm"
        disabled={!count}
        data-open={(open && count) || undefined}
        aria-label={open ? t('leftRail.collapse') : t('leftRail.expand')}
        onClick={(e) => (e.stopPropagation(), onFold())}
      >
        {count ? <IconChevronRight size={13} /> : <Icon size={13} />}
      </ActionIcon>
      <span className="label">{label}</span>
      <span className="meta">{count}</span>
      <span className="row-actions">{add}</span>
    </div>
  );
}

/** A material of a part: its name (the author's, else made from the part's; double-click renames it), the game's name for it, and how many
 *  paint layers it has. Selecting it opens its 贴图 / 涂装 / 动态 in the right panel. */
function MaterialRow({ part, material, open, onFold, count }: { part: CatalogPart; material: string; open: boolean; onFold: () => void; count: number }) {
  const selected = useStore((s) => s.selection?.kind === 'part' && s.selection.id === part.id && s.selection.material === material);
  const name = useStore((s) => materialName(s.doc, part, material));
  const liveries = useStore((s) => layersOf(materialOf(s.doc, material)).length);
  const [renaming, setRenaming] = useState(false);
  return (
    <div
      className="part child material-row"
      style={{ ['--depth' as string]: 0 }}
      role="option"
      aria-selected={selected}
      aria-label={name}
      onClick={() => useStore.getState().select({ kind: 'part', id: part.id, material })}
    >
      <ActionIcon
        className="twist"
        variant="subtle"
        color="gray"
        size="sm"
        disabled={!count}
        data-open={(open && count) || undefined}
        aria-label={open ? t('leftRail.collapse') : t('leftRail.expand')}
        onClick={(e) => (e.stopPropagation(), onFold())}
      >
        {count ? <IconChevronRight size={13} /> : <IconSquare size={12} />}
      </ActionIcon>
      {renaming ? (
        <TextInput
          size="xs"
          autoFocus
          defaultValue={name}
          aria-label={t('leftRail.renameMaterial')}
          onClick={(e) => e.stopPropagation()}
          onBlur={(e) => (renameMaterial(material, e.currentTarget.value), setRenaming(false))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') setRenaming(false);
          }}
        />
      ) : (
        <span className="label" title={t('leftRail.renameMaterial')} onDoubleClick={(e) => (e.stopPropagation(), setRenaming(true))}>
          {name}
          <span className="raw">{material}</span>
        </span>
      )}
      <span className="meta">{liveries ? t('leftRail.liveryCount', { v0: liveries }) : ''}</span>
    </div>
  );
}

/** The tree: the whole gun, then the parts; with `hold` (the search) the hold points after them. */
function PartTree({ query, hold = false }: { query: string; hold?: boolean }) {
  const item = useItem();
  const doc = useStore((s) => s.doc);
  const selection = useStore((s) => s.selection);
  const subParts = useStore((s) => s.subParts);
  const [open, toggle] = useOpenParts(doc.id ?? '');
  const { select, setPartEnabled } = useStore.getState();
  if (!item) return <div />;
  // The search box: a part shows when its name or anything on it matches; a matching part shows all it holds.
  const q = query.trim().toLowerCase();
  const hit = (name: string | null | undefined) => !q || (name ?? '').toLowerCase().includes(q);
  const ed = editorOf(doc);
  const attachments = (doc.attachments ?? []).filter((a): a is Attachment => !!a);
  const selectedAttachment = selection?.kind === 'attachment' ? attachments.find((a) => a.id === selection.id) : undefined;
  const moved = (part: string) => {
    const t = partTransformOf(doc, part, null);
    return !!t && (t.position != null || t.rotation != null || t.scale != null);
  };
  const s = selection;
  return (
    <ScrollArea className="parts" type="hover" scrollbars="y">
      <WholeGun query={q} />
      <div className="tree-head">
        {t('leftRail.partsHead')}
        <span className="meta">{t('leftRail.partsCount', { v0: item.parts.length, v1: item.parts.reduce((n, p) => n + p.materials.length, 0) })}</span>
      </div>
      {item.parts.map((p) => {
        const enabled = ed.enabled[p.id] ?? p.defaultEnabled;
        const subs = subParts[p.id] ?? [];
        const partHit = hit(partLabel(p)) || p.materials.some((m) => hit(m) || hit(materialName(doc, p, m)));
        const show =
          <T,>(label: (x: T) => string | null | undefined) =>
          (x: T) =>
            partHit || hit(label(x));
        const liveriesOf = (m: string) => [...layersOf(materialOf(doc, m))].reverse().filter(show(liveryName));
        const dynamicOf = (m: string) => ((materialOf(doc, m)?.layers ?? []).filter(Boolean) as DynamicLayer[]).filter(show(layerName));
        const mounted = attachments.filter((a) => a.part === p.id).filter(show((a) => attachmentName(doc, a)));
        // Code effects on this part's materials or on models attached to it.
        const fx = (doc.codeEffects ?? [])
          .filter((e): e is CodeEffect => !!e && (e.material ? p.materials.includes(e.material) : attachments.some((a) => a.id === e.attachment && a.part === p.id)))
          .filter(show((e) => e.name));
        const layered = p.materials.reduce((n, m) => n + liveriesOf(m).length + dynamicOf(m).length, 0);
        if (!partHit && !layered && !mounted.length && !fx.length) return null;
        // The original pieces listed are those the author changed (so they can be found and undone), the one selected in the
        // 3D view and the flashlight's light (a point, never picked there); the others are picked there or chosen as where an
        // attachment hangs.
        const light = lightPoint(p.id)?.path;
        const pieces = subs
          .map((x) => x.path)
          .filter((path) => path === light || pieceChanged(doc, p.id, path) || (s?.kind === 'part' && s.id === p.id && s.sub === path))
          .filter((path) => partHit || hit(pieceLabel(p.id, path)) || hit(path));
        const inside =
          (s?.kind === 'part' && s.id === p.id) ||
          ((s?.kind === 'livery' || s?.kind === 'layer') && (p.materials.includes(s.material) || mounted.some((a) => a.id === attachedOf(s.material)))) ||
          (s?.kind === 'fx' && fx.some((e) => e.id === s.id)) ||
          selectedAttachment?.part === p.id;
        const expanded = !!q || inside || (open[p.id] ?? false);
        // A group is open once toggled open, while searching, or while something in it is selected.
        const groupOpen = (key: string, holds: boolean) => !!q || holds || (open[`${p.id}|${key}`] ?? false);
        const fold = (key: string, now: boolean) => toggle(`${p.id}|${key}`, !now);
        const counts = [
          t('leftRail.materialCount', { v0: p.materials.length }),
          mounted.length ? t('leftRail.attachCount', { v0: mounted.length }) : '',
          fx.length ? t('leftRail.fxCount', { v0: fx.length }) : '',
          enabled ? '' : t('leftRail.partOff'),
        ].filter(Boolean);
        return (
          <div key={p.id}>
            <PartRow
              className={`part ${enabled ? '' : 'off'}`}
              target={{ kind: 'part', id: p.id, sub: null }}
              role="option"
              aria-selected={s?.kind === 'part' && s.id === p.id && !s.sub && !s.material}
              aria-label={partLabel(p)}
              onClick={() => select({ kind: 'part', id: p.id })}
            >
              <ActionIcon
                className="twist"
                variant="subtle"
                color="gray"
                size="sm"
                data-open={expanded || undefined}
                aria-label={expanded ? t('leftRail.collapse') : t('leftRail.expand')}
                onClick={(e) => (e.stopPropagation(), toggle(p.id, !expanded))}
              >
                <IconChevronRight size={13} />
              </ActionIcon>
              <Tooltip label={enabled ? t('leftRail.k20') : t('leftRail.k21')}>
                <Checkbox size="xs" checked={enabled} onClick={(e) => e.stopPropagation()} onChange={(e) => setPartEnabled(p.id, e.currentTarget.checked)} />
              </Tooltip>
              <span className="label" title={p.materials.join(', ')}>
                {partLabel(p)}
                {moved(p.id) && <span className="moved" title={t('leftRail.k22')} />}
              </span>
              <span className="meta">{counts.join(' · ')}</span>
              <span className="swatches" title={t('leftRail.k23')}>
                {CHANNELS.map((ch) => {
                  const has = p.materials.some((m) => materialOf(doc, m)?.textures?.[ch]);
                  const pend = p.materials.some((m) => ed.pending[pendingKey(m, ch)]);
                  return <i key={ch} className={`sw ${pend ? 'pending' : has ? 'on' : ''}`} />;
                })}
              </span>
              <span className="row-actions">
                <EyeToggle part={p.id} />
                <PartAddMenu part={p}>
                  <ActionIcon className="row-add" variant="subtle" size="sm" aria-label={t('addMenu.title')} onClick={(e) => e.stopPropagation()}>
                    <IconPlus size={14} />
                  </ActionIcon>
                </PartAddMenu>
              </span>
            </PartRow>
            {expanded &&
              p.materials.map((m) => {
                const liveries = liveriesOf(m);
                const dynamic = dynamicOf(m);
                const holdsLivery = s?.kind === 'livery' && s.material === m;
                const holdsLayer = s?.kind === 'layer' && s.material === m;
                const mOpen = groupOpen(m, holdsLivery || holdsLayer || (s?.kind === 'part' && s.material === m));
                const lOpen = groupOpen(`${m}|livery`, holdsLivery);
                const dOpen = groupOpen(`${m}|layers`, holdsLayer);
                const openTab = (tab: string) => (select({ kind: 'part', id: p.id, material: m }), showTab('material', tab));
                return (
                  <Fragment key={m}>
                    <MaterialRow part={p} material={m} open={mOpen} onFold={() => fold(m, mOpen)} count={2} />
                    {mOpen && (
                      <>
                        <GroupRow
                          icon={FEATURE.livery.icon}
                          label={t('tabs.livery')}
                          count={liveries.length}
                          depth={1}
                          open={lOpen}
                          onFold={() => fold(`${m}|livery`, lOpen)}
                          onOpen={() => openTab('livery')}
                        />
                        {lOpen &&
                          liveries.map((l) => (
                            <ChildRow
                              key={l.id}
                              depth={2}
                              icon={kindOf(l.kind).icon}
                              name={liveryName(l)}
                              visible={l.visible !== false}
                              onToggle={() => updateLivery(m, l.id!, (x) => void (x.visible = x.visible === false))}
                              target={{ kind: 'livery', material: m, id: l.id! }}
                            />
                          ))}
                        <GroupRow
                          icon={FEATURE.layer.icon}
                          label={t('tabs.layers')}
                          count={dynamic.length}
                          depth={1}
                          open={dOpen}
                          onFold={() => fold(`${m}|layers`, dOpen)}
                          onOpen={() => openTab('layers')}
                        />
                        {dOpen &&
                          dynamic.map((l) => (
                            <ChildRow
                              key={l.id}
                              depth={2}
                              icon={IconMovie}
                              name={layerName(l)}
                              visible={l.visible !== false}
                              onToggle={() => useStore.getState().updateLayer(m, l.id!, (x) => void (x.visible = x.visible === false))}
                              target={{ kind: 'layer', material: m, id: l.id! }}
                            />
                          ))}
                      </>
                    )}
                  </Fragment>
                );
              })}
            {expanded && mounted.length > 0 && (
              <>
                <GroupRow
                  icon={FEATURE.attachment.icon}
                  label={t('tabs.attach')}
                  count={mounted.length}
                  depth={0}
                  open={groupOpen('attach', !!selectedAttachment && selectedAttachment.part === p.id)}
                  onFold={() => fold('attach', groupOpen('attach', !!selectedAttachment && selectedAttachment.part === p.id))}
                />
                {groupOpen('attach', !!selectedAttachment && selectedAttachment.part === p.id) && mounted.map((a) => <AttachmentRow key={a.id} a={a} depth={1} />)}
              </>
            )}
            {expanded && fx.length > 0 && (
              <>
                <GroupRow
                  icon={FEATURE.fx.icon}
                  label={t('leftRail.fxGroup')}
                  count={fx.length}
                  depth={0}
                  open={groupOpen('fx', s?.kind === 'fx' && fx.some((e) => e.id === s.id))}
                  onFold={() => fold('fx', groupOpen('fx', s?.kind === 'fx' && fx.some((e) => e.id === s.id)))}
                />
                {groupOpen('fx', s?.kind === 'fx' && fx.some((e) => e.id === s.id)) &&
                  fx.map((e) => (
                    <ChildRow
                      key={e.id}
                      depth={1}
                      icon={FEATURE.fx.icon}
                      name={e.name}
                      visible={e.visible !== false}
                      onToggle={() => updateCodeEffect(e.id!, (x) => void (x.visible = x.visible === false))}
                      target={{ kind: 'fx', id: e.id! }}
                    />
                  ))}
              </>
            )}
            {expanded &&
              pieces.map((path) => (
                <PartRow
                  key={path}
                  className="part child sub"
                  target={{ kind: 'part', id: p.id, sub: path }}
                  role="option"
                  aria-selected={s?.kind === 'part' && s.id === p.id && s.sub === path}
                  onClick={() => select({ kind: 'part', id: p.id, sub: path })}
                >
                  {path === light ? <IconBulb size={13} className="kind-icon" style={{ color: HOLD_COLOR.light }} /> : <IconCube size={13} className="kind-icon" />}
                  <span className="label" title={path}>
                    {pieceLabel(p.id, path)}
                  </span>
                  <span className="row-actions">
                    {pieceChanged(doc, p.id, path) && (
                      <Tooltip label={t('leftRail.pieceReset')}>
                        <ActionIcon variant="subtle" color="gray" size="sm" aria-label={t('leftRail.pieceReset')} onClick={(e) => (e.stopPropagation(), resetPiece(p.id, path))}>
                          <IconArrowBackUp size={13} />
                        </ActionIcon>
                      </Tooltip>
                    )}
                    <EyeToggle part={p.id} sub={path} />
                  </span>
                </PartRow>
              ))}
          </div>
        );
      })}
      {hold && <HoldPoints query={query} />}
    </ScrollArea>
  );
}

/** The whole gun at the top of the tree: the skin itself (its name, author and what it has), then its pages 外观与配色, 瞄准镜 (guns that
 *  aim through one) and 声音, each opening that page of the right panel. */
function WholeGun({ query }: { query: string }) {
  const item = useItem();
  const name = useStore((s) => s.doc.name);
  const whole = useStore((s) => s.selection == null);
  const sounds = useStore((s) => (s.doc.sounds ?? []).filter(Boolean).length);
  const page = useTab('skin') ?? 'info';
  const { select } = useStore.getState();
  const open = (tab: string) => (select(null), showTab('skin', tab));
  const gun = item?.slot === 'main' || item?.slot === 'special';
  const pages = [
    { id: 'look', label: t('leftRail.wholeLook'), icon: IconPalette },
    ...(gun ? [{ id: 'sight', label: t('tabs.sight'), icon: IconFocus2 }] : []),
    { id: 'sounds', label: t('tabs.sounds'), icon: FEATURE.sound.icon, count: sounds },
  ].filter((x) => !query || x.label.toLowerCase().includes(query));
  return (
    <>
      <div className="part whole" role="option" aria-selected={whole && page === 'info'} aria-label={t('leftRail.whole')} data-tour="whole" onClick={() => open('info')}>
        <IconBox size={14} className="ico" />
        <span className="name">{name || t('leftRail.whole')}</span>
        <span className="meta">{item ? localName(item) : ''}</span>
      </div>
      {pages.map((x) => (
        <div
          key={x.id}
          className="part child"
          style={{ ['--depth' as string]: 0 }}
          role="option"
          aria-selected={whole && page === x.id}
          aria-label={x.label}
          data-tour={`whole-${x.id}`}
          onClick={() => open(x.id)}
        >
          <x.icon size={14} className="kind-icon" />
          <span className="label">{x.label}</span>
          <span className="meta">{x.count || ''}</span>
        </div>
      ))}
    </>
  );
}

const HOLD_ICON = { rightHand: IconHandStop, leftHand: IconHandGrab, muzzle: IconFlame, sight: IconViewfinder } as const;

const HOLD_ORDER = ['rightHand', 'leftHand', 'muzzle', 'sight'] as const;

/** The gun's hold points (where each hand grips, where shots leave, the aim line): each selects its node, moved like any piece.
 * Its own panel lists them `bare`; the search shows them as a group that folds. */
function HoldPoints({ query, bare = false }: { query: string; bare?: boolean }) {
  const listed = useStore((s) => s.preview?.points) ?? [];
  const doc = useStore((s) => s.doc);
  const selection = useStore((s) => s.selection);
  const [open, setOpen] = useState(true);
  const q = query.trim().toLowerCase();
  const points = HOLD_ORDER.flatMap((point) => listed.filter((p) => p.point === point).map((p) => ({ ...p, point }))).filter(
    (p) => !q || t('leftRail.holdTitle').toLowerCase().includes(q) || t(`leftRail.hold.${p.point}`).toLowerCase().includes(q),
  );
  if (!points.length) return null;
  const expanded = bare || open || !!q;
  return (
    <div>
      {!bare && (
        <div className="part" role="option" aria-selected={false} onClick={() => setOpen(!expanded)}>
          <ActionIcon className="twist" variant="subtle" color="gray" size="sm" data-open={expanded || undefined} aria-label={expanded ? t('leftRail.collapse') : t('leftRail.expand')}>
            <IconChevronRight size={13} />
          </ActionIcon>
          <IconHandGrab size={14} className="kind-icon" />
          <span className="label">{t('leftRail.holdTitle')}</span>
          <span onClick={(e) => e.stopPropagation()}>
            <Info label={t('leftRail.holdInfo')} />
          </span>
          {!expanded && <span className="kids">{points.length}</span>}
        </div>
      )}
      {expanded &&
        points.map((p) => {
          const Icon = HOLD_ICON[p.point];
          const row = (
            <PartRow
              key={p.point}
              className="part child sub"
              target={{ kind: 'part', id: p.part, sub: p.path }}
              role="option"
              aria-selected={selection?.kind === 'part' && selection.id === p.part && selection.sub === p.path}
              onClick={() => useStore.getState().select({ kind: 'part', id: p.part, sub: p.path })}
            >
              <Icon size={13} className="kind-icon" style={{ color: HOLD_COLOR[p.point] }} />
              <span className="label" title={p.path}>
                {t(`leftRail.hold.${p.point}`)}
                {pieceChanged(doc, p.part, p.path) && <span className="moved" title={t('leftRail.k22')} />}
              </span>
              <span className="row-actions">
                {pieceChanged(doc, p.part, p.path) && (
                  <Tooltip label={t('leftRail.holdReset')}>
                    <ActionIcon variant="subtle" color="gray" size="sm" aria-label={t('leftRail.holdReset')} onClick={(e) => (e.stopPropagation(), resetPiece(p.part, p.path))}>
                      <IconArrowBackUp size={13} />
                    </ActionIcon>
                  </Tooltip>
                )}
              </span>
            </PartRow>
          );
          return p.point === 'rightHand' || p.point === 'leftHand' ? (
            <Fragment key={p.point}>
              {row}
              <HandShape side={p.point === 'rightHand' ? 'right' : 'left'} />
              <HandFingers side={p.point === 'rightHand' ? 'right' : 'left'} />
            </Fragment>
          ) : (
            row
          );
        })}
    </div>
  );
}

/** How a hand's fingers hold the gun: the gun's own grip, or the grip of another of the game's guns (the skin's `hands`). */
function HandShape({ side }: { side: 'left' | 'right' }) {
  const item = useItem();
  const catalog = useStore((s) => s.catalog);
  const chosen = useStore((s) => s.doc.hands?.[side]);
  const key = side === 'left' ? 'handLeft' : 'handRight';
  const own = item?.[key];
  if (!own) return null;
  const guns = new Map<string, string[]>();
  // The grips of the guns a player holds (a sentry gun's parts name grips too, which no hand takes).
  for (const c of catalog) if (c[key] && (c.slot === 'main' || c.slot === 'special' || c[key] === own)) guns.set(c[key], [...(guns.get(c[key]) ?? []), localName(c)]);
  const label = (names: string[]) => (names.length > 2 ? t('leftRail.handGuns', { v0: names.slice(0, 2).join(t('leftRail.handJoin')), v1: names.length }) : names.join(t('leftRail.handJoin')));
  const data = [...guns].map(([value, names]) => ({ value, label: value === own ? t('leftRail.handOwn') : label(names) })).sort((a, b) => +(b.value === own) - +(a.value === own));
  const set = (value: string) =>
    useStore.getState().edit((d) => {
      const hands = { ...d.hands };
      if (value === own) delete hands[side];
      else hands[side] = value;
      d.hands = Object.keys(hands).length ? hands : null;
    });
  return (
    <div className="part child sub hand-shape" style={{ ['--depth' as string]: 1 }}>
      <IconHandFinger size={13} className="kind-icon" />
      <span className="hand-pick">
        <span className="dim">
          {t('leftRail.handShapeLabel')}
          {chosen && <span className="moved" title={t('leftRail.k22')} />}
        </span>
        <Select
          size="xs"
          value={chosen ?? own}
          data={data}
          allowDeselect={false}
          comboboxProps={{ width: 260, position: 'bottom-start' }}
          aria-label={t(`leftRail.handShape.${side}`)}
          onChange={(v) => v && set(v)}
        />
      </span>
      <span className="row-actions">
        {chosen && (
          <Tooltip label={t('leftRail.handReset')}>
            <ActionIcon variant="subtle" color="gray" size="sm" aria-label={t('leftRail.handReset')} onClick={() => set(own)}>
              <IconArrowBackUp size={13} />
            </ActionIcon>
          </Tooltip>
        )}
      </span>
    </div>
  );
}

/** A hand's fingers once they were moved (in the 3D view, by the dots on the hand): the way back to the hand shape (the skin's
 *  `hands.leftFingers` / `rightFingers`). */
function HandFingers({ side }: { side: 'left' | 'right' }) {
  const key = side === 'left' ? 'leftFingers' : 'rightFingers';
  const moved = useStore((s) => !!s.doc.hands?.[key]);
  const reset = () =>
    useStore.getState().edit((d) => {
      const hands = { ...d.hands };
      delete hands[key];
      d.hands = Object.keys(hands).length ? hands : null;
    });
  if (!moved) return null;
  return (
    <div className="part child sub hand-shape" style={{ ['--depth' as string]: 1 }}>
      <IconHandFinger size={13} className="kind-icon" />
      <span className="dim">
        {t('leftRail.fingers')}
        <span className="moved" title={t('leftRail.k22')} />
      </span>
      <span className="row-actions" style={{ marginLeft: 'auto' }}>
        <Tooltip label={t('leftRail.fingerReset')}>
          <ActionIcon variant="subtle" color="gray" size="sm" aria-label={t('leftRail.fingerReset')} onClick={reset}>
            <IconArrowBackUp size={13} />
          </ActionIcon>
        </Tooltip>
      </span>
    </div>
  );
}
/** What waits for a check among the textures found by name: a count that opens the whole gun's look page. */
function Pending() {
  const pending = useStore((s) => Object.keys(editorOf(s.doc).pending).length);
  if (!pending) return null;
  return (
    <Tooltip label={t('leftRail.pendingInfo')}>
      <Badge size="sm" color="yellow" variant="light" style={{ cursor: 'pointer' }} onClick={() => (useStore.getState().select(null), showTab('skin', 'look'))}>
        {t('leftRail.pending', { v0: pending })}
      </Badge>
    </Tooltip>
  );
}

/** 部件树: the whole gun and its parts. */
export function PartsPanel() {
  return (
    <aside className="rail">
      <PanelHead side="left" title={t('side.parts')}>
        <Pending />
      </PanelHead>
      <PartTree query="" />
    </aside>
  );
}

/** 搜索: the tree cut down to what matches (parts, materials, layers, attachments, effects, hold points). */
export function SearchPanel() {
  const [query, setQuery] = useState('');
  return (
    <aside className="rail search-panel">
      <PanelHead side="left" title={t('side.search')} />
      <div className="tree-top">
        <TextInput
          className="tree-search"
          size="xs"
          data-autofocus
          autoFocus
          aria-label={t('leftRail.search')}
          placeholder={t('leftRail.search')}
          leftSection={<IconSearch size={13} />}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          rightSection={query ? <CloseButton size="xs" onClick={() => setQuery('')} aria-label={t('leftRail.clearSearch')} /> : null}
        />
      </div>
      {query.trim() ? <PartTree query={query} hold /> : <p className="glist-note">{t('side.searchHint')}</p>}
    </aside>
  );
}

/** 握持与瞄准: where the hands grip, where shots leave and the aim line. */
export function HoldPanel() {
  const any = useStore((s) => !!s.preview?.points?.length);
  return (
    <aside className="rail">
      <PanelHead side="left" title={t('leftRail.holdTitle')}>
        <Info label={t('leftRail.holdInfo')} />
      </PanelHead>
      {any ? (
        <ScrollArea className="parts" type="hover" scrollbars="y">
          <HoldPoints query="" bare />
        </ScrollArea>
      ) : (
        <p className="glist-note">{t('side.noHold')}</p>
      )}
    </aside>
  );
}

/** The weapon side's icons on the left bar, after the work library. */
export function useWeaponBarItems(id: string, open: boolean): BarItem[] {
  const pending = useStore((s) => Object.keys(editorOf(s.doc).pending).length);
  const item = (key: 'parts' | 'search' | 'hold', label: string, icon: TablerIcon): BarItem => ({
    id: key,
    label,
    icon,
    active: open && id === key,
    onClick: () => pressPanel('left', key),
  });
  return [
    { ...item('parts', t('side.parts'), IconListTree), badge: pending ? { text: pending, tone: 'warn' } : undefined },
    item('search', t('side.search'), IconSearch),
    item('hold', t('leftRail.holdTitle'), IconHandGrab),
  ];
}
