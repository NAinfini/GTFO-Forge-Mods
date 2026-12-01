// Tabs: a panel with several pages shows one at a time, picked from a row of tabs under its header (a material's 贴图 / 涂装 / 动态).
// The last page per panel is kept for the next time; `showTab` turns a panel to a page from anywhere (the left tree's rows, a tile), and a
// panel drawn without its row (`strip={false}`: the whole gun, whose pages are rows of the left tree) follows it the same way.
import { UnstyledButton } from '@mantine/core';
import type { Icon } from '@tabler/icons-react';
import { useEffect, useState, type ReactNode } from 'react';

export interface InspectorTab {
  id: string;
  label: string;
  icon: Icon;
  color?: string;
  /** A number shown beside the name (how many things the tab holds); 0 or undefined shows none. */
  count?: number;
  content: ReactNode;
}

const KEY = 'sf.inspectorTab.';
/** The page panel `id` shows now (null before any was picked), for code outside React. */
export const tabOf = (id: string) => {
  try {
    return localStorage.getItem(KEY + id);
  } catch {
    return null;
  }
};

const SHOW = 'sf:showTab';

/** Makes `tab` the one panel `id` shows, now if it is open and else the next time (e.g. a new charm shows its charm settings). */
export function showTab(id: string, tab: string) {
  try {
    localStorage.setItem(KEY + id, tab);
  } catch {
    // a per-viewer convenience only
  }
  window.dispatchEvent(new CustomEvent(SHOW, { detail: { id, tab } }));
}

/** The page panel `id` shows (null before any was picked), following `showTab`. */
export function useTab(id: string): string | null {
  const [chosen, setChosen] = useState(() => tabOf(id));
  useEffect(() => {
    const follow = (e: Event) => {
      const d = (e as CustomEvent<{ id: string; tab: string }>).detail;
      if (d.id === id) setChosen(d.tab);
    };
    window.addEventListener(SHOW, follow);
    return () => window.removeEventListener(SHOW, follow);
  }, [id]);
  return chosen;
}

export function InspectorTabs({ id, tabs, strip = true }: { id: string; tabs: InspectorTab[]; strip?: boolean }) {
  const chosen = useTab(id);
  const active = tabs.find((x) => x.id === chosen) ?? tabs[0];
  return (
    <>
      {strip && (
        <div className="insp-tabs" role="tablist">
          {tabs.map((x) => (
            <UnstyledButton key={x.id} className="insp-tab" role="tab" data-tour={`tab-${x.id}`} aria-label={x.label} aria-selected={x.id === active.id} onClick={() => showTab(id, x.id)}>
              {x.label}
              {!!x.count && <span className="cnt">{x.count}</span>}
            </UnstyledButton>
          ))}
        </div>
      )}
      <div key={active.id}>{active.content}</div>
    </>
  );
}
