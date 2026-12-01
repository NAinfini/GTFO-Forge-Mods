// What a skin can contain, each with one colour and icon used wherever it appears (tiles, section heads, tree rows).
import { Checkbox, Collapse, TextInput, Tooltip, UnstyledButton } from '@mantine/core';
import {
  IconBrush,
  IconChevronLeft,
  IconChevronRight,
  IconDeviceDesktop,
  IconInfoCircle,
  IconMovie,
  IconPhoto,
  IconPlus,
  IconSearch,
  IconSparkles,
  IconSphere,
  IconVolume,
  type Icon,
} from '@tabler/icons-react';
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { create } from 'zustand';
import { t } from '../i18n';

export type Feature = 'texture' | 'attachment' | 'layer' | 'sound' | 'livery' | 'hologram' | 'fx';

export const FEATURE: Record<Feature, { color: string; icon: Icon }> = {
  texture: { color: 'var(--flare)', icon: IconPhoto },
  attachment: { color: 'var(--scan)', icon: IconDeviceDesktop },
  layer: { color: 'var(--violet)', icon: IconMovie },
  sound: { color: 'var(--ok)', icon: IconVolume },
  livery: { color: 'var(--paint)', icon: IconBrush },
  hologram: { color: 'var(--holo)', icon: IconSphere },
  fx: { color: 'var(--violet)', icon: IconSparkles },
};

/** Explanation behind a small info icon, instead of a paragraph on screen. */
export function Info({ label }: { label: ReactNode }) {
  return (
    <Tooltip label={label} multiline w={280} withArrow>
      <IconInfoCircle size={14} className="info" />
    </Tooltip>
  );
}

const KEY = 'sf.section.';
const stored = (id: string) => {
  try {
    return localStorage.getItem(KEY + id);
  } catch {
    return null;
  }
};

/** An inspector section: a heading (title, info tooltip, actions on the right) over its
 *  controls. With an `id` the heading folds the section away, and the choice is kept for the next time it shows. `add` is
 *  for a section with nothing in it yet: one line, its title, a hint and a 「+」 that adds the first thing. */
export function Section({
  id,
  title,
  feature,
  color,
  info,
  actions,
  closed,
  add,
  children,
}: {
  id?: string;
  title: ReactNode;
  feature?: Feature;
  color?: string;
  info?: ReactNode;
  actions?: ReactNode;
  /** Folded until the author opens it (a section with an `id`). */
  closed?: boolean;
  add?: { label: string; hint?: ReactNode; onClick: () => void };
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(() => !id || (stored(id) ?? (closed ? 'closed' : 'open')) !== 'closed');
  const F = feature && FEATURE[feature];
  const toggle = () => {
    setOpen(!open);
    try {
      localStorage.setItem(KEY + id, open ? 'closed' : 'open');
    } catch {
      // a per-viewer convenience only
    }
  };
  const head = (
    <>
      {id && <IconChevronRight size={13} className="chev" data-open={open || undefined} />}
      <h3>{title}</h3>
    </>
  );
  if (add)
    return (
      <section className="section empty-section" data-section={id} data-title={typeof title === 'string' ? title.toLowerCase() : undefined}>
        <UnstyledButton className="section-head" aria-label={add.label} onClick={add.onClick}>
          <IconChevronRight size={13} className="chev" />
          <h3>{title}</h3>
          <span className="grow" />
          {add.hint && <span className="section-hint">{add.hint}</span>}
          <IconPlus size={14} />
        </UnstyledButton>
      </section>
    );
  return (
    <section className="section" data-section={id} data-title={typeof title === 'string' ? title.toLowerCase() : undefined} style={{ ['--accent' as string]: color ?? F?.color ?? 'var(--dust)' }}>
      {(title || actions) && (
        <div className="section-head">
          {id ? (
            <UnstyledButton className="section-toggle" aria-expanded={open} onClick={toggle}>
              {head}
            </UnstyledButton>
          ) : (
            <div className="section-toggle">{head}</div>
          )}
          {info && <Info label={info} />}
          <span className="grow" />
          {actions}
        </div>
      )}
      <Collapse className="section-fold" in={open} transitionDuration={120}>
        <div className="section-body">{children}</div>
      </Collapse>
    </section>
  );
}

/** A panel's less used settings, folded under 高级 at its end; the folded heading names what is inside. */
export function Advanced({ id, children }: { id: string; children: ReactNode }) {
  const body = useRef<HTMLDivElement>(null);
  const [names, setNames] = useState('');
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const read = () =>
      setNames(
        [...el.querySelectorAll('h3, .field-label, .switch-row')]
          .map((e) => e.textContent?.trim())
          .filter(Boolean)
          .join(' · '),
      );
    read();
    const watch = new MutationObserver(read);
    watch.observe(el, { subtree: true, childList: true, characterData: true });
    return () => watch.disconnect();
  }, []);
  return (
    <Section
      id={`adv-${id}`}
      closed
      title={t('fields.advanced')}
      actions={
        <span className="adv-names" title={names}>
          {names}
        </span>
      }
    >
      <div ref={body}>{children}</div>
    </Section>
  );
}

/** The right panel's property search and 只看已改, shared by every inspector (they sit under its header). The panel itself
 *  (App) hides what they leave out, from the fields' `data-label` and `data-changed`. */
export const usePropFilter = create<{ query: string; onlyChanged: boolean }>(() => ({ query: '', onlyChanged: false }));

function PropFilter() {
  const { query, onlyChanged } = usePropFilter();
  const box = useRef<HTMLDivElement>(null);
  const [changed, setChanged] = useState(0);
  useEffect(() => {
    const panel = box.current?.closest('.inspector');
    if (!panel) return;
    const count = () => setChanged(panel.querySelectorAll('.field[data-changed]').length);
    count();
    const watch = new MutationObserver(count);
    watch.observe(panel, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-changed'] });
    return () => watch.disconnect();
  }, []);
  return (
    <div className="prop-filter" ref={box}>
      <TextInput
        size="xs"
        leftSection={<IconSearch size={13} />}
        placeholder={t('fields.search')}
        aria-label={t('fields.search')}
        value={query}
        onChange={(e) => usePropFilter.setState({ query: e.currentTarget.value })}
      />
      <Checkbox
        size="xs"
        label={`${t('fields.onlyChanged')}${changed ? ` ${changed}` : ''}`}
        checked={onlyChanged}
        onChange={(e) => usePropFilter.setState({ onlyChanged: e.currentTarget.checked })}
      />
    </div>
  );
}

/** The right panel: the selected thing's inspector, less what the property search and 只看已改 leave out. */
export function InspectorPanel({ children }: { children: ReactNode }) {
  const { query, onlyChanged } = usePropFilter();
  const q = JSON.stringify(query.trim().toLowerCase());
  return (
    <aside className="inspector" data-filter={query.trim() || onlyChanged ? '' : undefined} data-only={onlyChanged || undefined}>
      {query.trim() && (
        <style>{`.inspector .section:not([data-title*=${q} i]) .field:not([data-label*=${q} i]), .inspector .section:not([data-title*=${q} i]) .switch-row, .inspector .section:not([data-title*=${q} i]):not(:has(.field[data-label*=${q} i])) { display: none; }`}</style>
      )}
      {children}
    </aside>
  );
}

/** The inspector's sticky header: what is selected (kind, in its colour, which goes back up when `onBack` is given), its
 *  name (`title`, or an editable field passed as `name`), a line of detail and actions on the right. */
export function InspHead({
  kind,
  icon: Ico,
  color,
  onBack,
  title,
  name,
  meta,
  actions,
  children,
}: {
  kind: ReactNode;
  icon: Icon;
  color: string;
  onBack?: () => void;
  title?: ReactNode;
  name?: { value: string; label?: string; placeholder?: string; onChange: (v: string) => void };
  meta?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="insp-head" style={{ ['--accent' as string]: color }}>
      <div className="insp-top">
        <span className="insp-badge">
          <Ico size={18} stroke={1.7} />
        </span>
        <div className="insp-titles">
          {onBack ? (
            <UnstyledButton className="kind" onClick={onBack}>
              <IconChevronLeft size={12} stroke={2.2} />
              {kind}
            </UnstyledButton>
          ) : (
            <div className="kind">{kind}</div>
          )}
          {name ? (
            <TextInput className="insp-name" size="sm" aria-label={name.label} placeholder={name.placeholder} value={name.value} onChange={(e) => name.onChange(e.currentTarget.value)} />
          ) : (
            <div className="title">{title}</div>
          )}
        </div>
        {actions && <div className="insp-actions">{actions}</div>}
      </div>
      {meta && <div className="meta">{meta}</div>}
      {children}
      <PropFilter />
    </header>
  );
}

/** Nothing here yet: a short line in a dashed box. */
export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

/** A button per kind (one thing to add, one motion to play): icon over name, in the given colour; `tip` explains it. */
export function KindGrid<K extends string>({ kinds, color, onPick }: { kinds: { id: K; label: string; icon: Icon; tip?: string }[]; color: string; onPick: (k: K) => void }) {
  return (
    <div className="kind-grid" style={{ ['--accent' as string]: color }}>
      {kinds.map((k) => {
        const button = (
          <UnstyledButton key={k.id} className="kind-btn" onClick={() => onPick(k.id)}>
            <k.icon size={17} stroke={1.7} />
            <span>{k.label}</span>
          </UnstyledButton>
        );
        return k.tip ? (
          <Tooltip key={k.id} label={k.tip} multiline w={240}>
            {button}
          </Tooltip>
        ) : (
          button
        );
      })}
    </div>
  );
}

/** A big entry point for one feature: icon, name, how many there are; clicking adds one. */
export function FeatureTile({ feature, title, count, ...rest }: { feature: Feature; title: string; count: number } & ComponentProps<'button'>) {
  const F = FEATURE[feature];
  return (
    <UnstyledButton {...rest} className="tile" style={{ ['--accent' as string]: F.color }}>
      <F.icon size={20} stroke={1.6} className="ico" />
      <span className="count">{count}</span>
      <b>{title}</b>
    </UnstyledButton>
  );
}
