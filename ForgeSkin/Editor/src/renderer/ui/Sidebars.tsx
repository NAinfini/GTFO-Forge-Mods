// The icon bar at the window's left edge and the panels beside the 3D view, as in Visual Studio Code: an icon opens its panel,
// the same icon again closes it, and a closed panel gives its width to the view; the properties on the right have no bar (picking
// something opens them, and their title row closes them). Which page each side shows and whether it is open are kept like a tab
// of InspectorTabs (`left`, `right`, `left.open`, `right.open`), so `showTab` callers follow the same state. The weapon and
// character sides fill the bar with their own icons; the frame is shared. The log under the 3D view is kept the same way.
import { ActionIcon, Tooltip, UnstyledButton } from '@mantine/core';
import { IconLayoutSidebarLeftCollapse, IconLayoutSidebarRightCollapse, type Icon } from '@tabler/icons-react';
import type { ReactNode } from 'react';
import { t } from '../i18n';
import { showTab, tabOf, useTab } from './InspectorTabs';

export type Side = 'left' | 'right';
/** What the left side can show; the character side shows its steps for `parts`. */
export const LEFT_PANELS = ['works', 'parts', 'search', 'hold'] as const;
export const RIGHT_PANELS = ['props'] as const;
export type LeftPanel = (typeof LEFT_PANELS)[number];
export type RightPanel = (typeof RIGHT_PANELS)[number];
const DEFAULT: Record<Side, string> = { left: 'parts', right: 'props' };

const openKey = (side: Side) => `${side}.open`;
/** The page a side shows (even while closed) and whether it is open; both sides start open. */
export const panelOf = (side: Side) => ({ id: tabOf(side) ?? DEFAULT[side], open: tabOf(openKey(side)) !== '0' });
export function usePanel(side: Side) {
  const id = useTab(side) ?? DEFAULT[side];
  return { id, open: useTab(openKey(side)) !== '0' };
}
/** Opens `id` on that side. */
export function showPanel(side: Side, id: string) {
  showTab(side, id);
  showTab(openKey(side), '1');
}
export const setPanelOpen = (side: Side, open: boolean) => showTab(openKey(side), open ? '1' : '0');
/** An icon of the bar: opens its page, or closes the side when that page is the one open. */
export function pressPanel(side: Side, id: string) {
  const now = panelOf(side);
  if (now.open && now.id === id) setPanelOpen(side, false);
  else showPanel(side, id);
}

/** The log under the 3D view, open or not (kept like the panels). */
export const logOpen = () => tabOf('log.open') === '1';
export const setLogOpen = (open: boolean) => showTab('log.open', open ? '1' : '0');
export const useLogOpen = () => useTab('log.open') === '1';

export interface BarItem {
  id: string;
  label: string;
  icon: Icon;
  /** Its panel is the one open (bright, an accent on the outer edge). */
  active: boolean;
  onClick: () => void;
  /** A corner mark: a step's number or tick (`step`), or a count. */
  badge?: { text: ReactNode; tone?: 'done' | 'current' | 'warn' };
  /** A red dot: something there needs fixing. */
  bad?: boolean;
  /** A second line in the tooltip (a step's state). */
  note?: string;
}

/** One bar: its icons in groups (a line between groups), each named by its tooltip and accessible name. */
export function ActivityBar({ groups }: { groups: BarItem[][] }) {
  return (
    <nav className="abar" aria-label={t('side.leftBar')}>
      {groups
        .filter((g) => g.length)
        .map((g, i) => (
          <div key={i} className="abar-group">
            {g.map((x) => (
              <Tooltip
                key={x.id}
                position="right"
                label={
                  x.note ? (
                    <>
                      {x.label}
                      <div className="abar-note">{x.note}</div>
                    </>
                  ) : (
                    x.label
                  )
                }
              >
                <UnstyledButton className="abar-icon" aria-label={x.label} aria-pressed={x.active} data-tour={`bar-${x.id}`} onClick={x.onClick}>
                  <x.icon size={20} stroke={1.6} />
                  {x.badge && (
                    <span className="abar-badge" data-tone={x.badge.tone}>
                      {x.badge.text}
                    </span>
                  )}
                  {x.bad && <span className="abar-dot" />}
                </UnstyledButton>
              </Tooltip>
            ))}
          </div>
        ))}
    </nav>
  );
}

/** A panel's title row: its name, a little detail, its own actions and the button that closes the side. */
export function PanelHead({ side, title, meta, children }: { side: Side; title: string; meta?: ReactNode; children?: ReactNode }) {
  const Close = side === 'left' ? IconLayoutSidebarLeftCollapse : IconLayoutSidebarRightCollapse;
  return (
    <header className="side-head">
      <span className="side-title">{title}</span>
      {meta != null && <span className="side-meta">{meta}</span>}
      <span className="grow" />
      {children}
      <Tooltip label={t('side.close')}>
        <ActionIcon variant="subtle" color="gray" size="sm" aria-label={t('side.close')} onClick={() => setPanelOpen(side, false)}>
          <Close size={15} />
        </ActionIcon>
      </Tooltip>
    </header>
  );
}
