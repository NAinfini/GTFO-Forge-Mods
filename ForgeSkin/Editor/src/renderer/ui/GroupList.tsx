// A list of things sorted into groups, for the left panel: a search box, then each group as a foldable heading over its rows. A click
// picks a row, Ctrl adds or removes one, Shift picks the run from the last one picked; a click on a group's name picks the whole
// group. Rows can be dragged onto another group's heading when the list allows it. The right panel edits whatever is picked.
import { Checkbox, TextInput, Tooltip, UnstyledButton } from '@mantine/core';
import { IconChevronRight, IconSearch } from '@tabler/icons-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '../i18n';

export interface ListRow {
  id: string;
  name: string;
  /** Smaller text after the name (the file's own name, a count). */
  sub?: string;
  /** A colour square before the name. */
  swatch?: string;
  /** Text at the row's right end. */
  meta?: ReactNode;
  /** Changed from what the file or the game had: a dot at the right end. */
  modified?: boolean;
  /** A checkbox at the row's start, with its own meaning (shown or not, on or off), apart from the pick. */
  check?: { checked: boolean; label: string; onChange: (on: boolean) => void };
  title?: string;
}
export interface ListGroup {
  id: string;
  name: string;
  rows: ListRow[];
}

const KEY = 'sf.group.';
const folded = (list: string, group: string) => {
  try {
    return localStorage.getItem(`${KEY}${list}.${group}`) === 'closed';
  } catch {
    return false;
  }
};

/** What a click with these keys picks, given what was picked and the row clicked first (Shift runs from it). */
export function pickRows(order: string[], picked: string[], anchor: string | null, id: string, e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): string[] {
  if (e.shiftKey && anchor && order.includes(anchor)) {
    const [a, b] = [order.indexOf(anchor), order.indexOf(id)].sort((x, y) => x - y);
    const run = order.slice(a, b + 1);
    return e.ctrlKey || e.metaKey ? [...new Set([...picked, ...run])] : run;
  }
  if (e.ctrlKey || e.metaKey) return picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id];
  return [id];
}

export function GroupList({
  id,
  label,
  groups,
  picked,
  onPick,
  onHover,
  onMove,
  searchLabel,
  tools,
  after,
}: {
  /** Names the list where its folds are remembered. */
  id: string;
  label: string;
  groups: ListGroup[];
  picked: string[];
  onPick: (ids: string[]) => void;
  onHover?: (id: string | null) => void;
  /** Rows dropped on a group's heading: they belong to that group now. */
  onMove?: (ids: string[], group: string) => void;
  searchLabel: string;
  /** Beside the search box. */
  tools?: ReactNode;
  /** Rows after the groups (their own kind of thing). */
  after?: ReactNode;
}) {
  const [query, setQuery] = useState('');
  const [closed, setClosed] = useState<Record<string, boolean>>(() => Object.fromEntries(groups.map((g) => [g.id, folded(id, g.id)])));
  const [drop, setDrop] = useState<string | null>(null);
  const anchor = useRef<string | null>(null);
  const q = query.trim().toLowerCase();
  const shown = groups.map((g) => ({ ...g, rows: q ? g.rows.filter((r) => `${r.name} ${r.sub ?? ''}`.toLowerCase().includes(q)) : g.rows })).filter((g) => !q || g.rows.length);
  const open = (g: string) => !!q || !closed[g];
  const order = shown.flatMap((g) => (open(g.id) ? g.rows.map((r) => r.id) : []));
  const list = useRef<HTMLDivElement>(null);
  // A row picked elsewhere (on the model) comes into view.
  useEffect(() => {
    const last = picked[picked.length - 1];
    if (last) list.current?.querySelector(`[data-row="${CSS.escape(last)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [picked]);
  const fold = (g: string) => {
    const next = !closed[g];
    setClosed({ ...closed, [g]: next });
    try {
      localStorage.setItem(`${KEY}${id}.${g}`, next ? 'closed' : 'open');
    } catch {
      // a per-viewer convenience only
    }
  };
  const pick = (row: string, e: React.MouseEvent) => {
    const next = pickRows(order, picked, anchor.current, row, e);
    if (!e.shiftKey) anchor.current = row;
    onPick(next);
  };
  const pickGroup = (g: ListGroup, e: React.MouseEvent) => {
    const rows = g.rows.map((r) => r.id);
    anchor.current = rows[0] ?? null;
    onPick(e.ctrlKey || e.metaKey ? [...new Set([...picked, ...rows])] : rows);
  };
  return (
    <div className="glist">
      <div className="glist-head">
        <TextInput
          size="xs"
          className="grow"
          leftSection={<IconSearch size={14} />}
          placeholder={searchLabel}
          aria-label={searchLabel}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
        />
        {tools}
      </div>
      <div className="glist-note">{picked.length > 1 ? t('glist.picked', { v0: picked.length }) : t('glist.howTo')}</div>
      <div className="glist-rows" ref={list} role="listbox" aria-label={label} aria-multiselectable onPointerLeave={() => onHover?.(null)}>
        {shown.map((g) => {
          const on = g.rows.filter((r) => picked.includes(r.id)).length;
          return (
            <div key={g.id} role="group" aria-label={g.name}>
              <div
                className="glist-group"
                data-drop={drop === g.id || undefined}
                onDragOver={onMove ? (e) => (e.preventDefault(), setDrop(g.id)) : undefined}
                onDragLeave={onMove ? () => setDrop((d) => (d === g.id ? null : d)) : undefined}
                onDrop={
                  onMove
                    ? (e) => {
                        e.preventDefault();
                        setDrop(null);
                        const dragged = e.dataTransfer.getData('text/x-row');
                        if (dragged) onMove(picked.includes(dragged) ? picked : [dragged], g.id);
                      }
                    : undefined
                }
              >
                <UnstyledButton className="twist" aria-label={g.name} aria-expanded={open(g.id)} onClick={() => fold(g.id)}>
                  <IconChevronRight size={13} data-open={open(g.id) || undefined} />
                </UnstyledButton>
                <Checkbox
                  size="xs"
                  aria-label={t('glist.pickGroup', { v0: g.name })}
                  checked={!!on && on === g.rows.length}
                  indeterminate={!!on && on < g.rows.length}
                  onChange={() => undefined}
                  onClick={(e) => pickGroup(g, e)}
                />
                <UnstyledButton className="name" onClick={(e) => pickGroup(g, e)}>
                  {g.name}
                </UnstyledButton>
                <span className="meta">
                  {g.rows.some((r) => r.modified) && <span className="mod-dot" />}
                  <span className="count">{on ? `${on} / ${g.rows.length}` : g.rows.length}</span>
                </span>
              </div>
              {open(g.id) &&
                g.rows.map((r) => (
                  <div
                    key={r.id}
                    data-row={r.id}
                    className="glist-row"
                    role="option"
                    aria-selected={picked.includes(r.id)}
                    title={r.title}
                    draggable={!!onMove}
                    onDragStart={(e) => e.dataTransfer.setData('text/x-row', r.id)}
                    onClick={(e) => pick(r.id, e)}
                    onPointerEnter={() => onHover?.(r.id)}
                  >
                    {r.check && (
                      <Tooltip label={r.check.label}>
                        <Checkbox
                          size="xs"
                          aria-label={`${r.check.label} · ${r.name}`}
                          checked={r.check.checked}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => r.check!.onChange(e.currentTarget.checked)}
                        />
                      </Tooltip>
                    )}
                    {r.swatch && <span className="swatch" style={{ background: r.swatch }} />}
                    <span className="name">{r.name}</span>
                    {r.sub && <span className="sub">{r.sub}</span>}
                    <span className="meta">
                      {r.modified && <span className="mod-dot" />}
                      {r.meta}
                    </span>
                  </div>
                ))}
            </div>
          );
        })}
        {after}
      </div>
    </div>
  );
}
