import {useEffect, useRef, useState, useSyncExternalStore, type RefObject} from 'react';
import {useRouterState} from '@tanstack/react-router';

/** Tracks which section the reader is in, measured against a line a quarter down the reading pane (the developer guide and the
 *  help page). The pane is the scrollport, so it is also the only scroll source this hook observes. Each section's element id is
 *  `prefix + id`.
 *  Returns `undefined` until the first measurement, which is a different answer from `null` — "measured, and the reader is above
 *  the first heading". Collapsing the two is what makes a rail lie: the moment a reader scrolls back to the top without touching
 *  the URL, a fallback to the hash highlights the section they came from instead of admitting that nothing is current. */
export function useReadingSection<Id extends string>(pane: RefObject<HTMLElement | null>, ids: readonly Id[], prefix: string): Id | null | undefined {
    const [current, setCurrent] = useState<Id | null | undefined>(undefined);
    useEffect(() => {
        const box = pane.current;
        if (!box) return;
        const nodes = ids.map(id => document.getElementById(prefix + id)).filter((node): node is HTMLElement => node !== null);
        if (!nodes.length) return;
        let frame = 0;
        const update = () => {
            frame = 0;
            const rect = box.getBoundingClientRect();
            const line = rect.top + Math.max(64, rect.height * 0.25);
            let next: Id | null = null;
            for (const node of nodes) if (node.getBoundingClientRect().top <= line) next = node.id.slice(prefix.length) as Id;
            setCurrent(previous => (previous === next ? previous : next));
        };
        const schedule = () => {
            if (!frame) frame = requestAnimationFrame(update);
        };
        update();
        schedule();
        box.addEventListener('scroll', schedule, {passive: true});
        window.addEventListener('resize', schedule);
        // The first measurement lands before the column has its final height, which would leave the rail pointing at a section
        // the reader has not reached. Every later reflow re-measures.
        const resized = new ResizeObserver(schedule);
        resized.observe(box);
        for (const node of nodes) resized.observe(node);
        return () => {
            if (frame) cancelAnimationFrame(frame);
            resized.disconnect();
            box.removeEventListener('scroll', schedule);
            window.removeEventListener('resize', schedule);
        };
    }, [pane, ids, prefix]);
    return current;
}

const wide = '(min-width: 1051px)';
const subscribeWide = (callback: () => void) => {
    const query = matchMedia(wide);
    query.addEventListener('change', callback);
    return () => query.removeEventListener('change', callback);
};

/** What the developer guide and the help page share: the two-column layout on wide screens, the section in view (or, before the first
 *  measurement, the one the URL hash names), and scrolling to the named section. `pane` goes on the scrolling reading column. */
export function useReadingPage<Id extends string>(ids: readonly Id[], prefix: string) {
    const twoColumn = useSyncExternalStore(
        subscribeWide,
        () => matchMedia(wide).matches,
        () => true
    );
    const hash = useRouterState({select: state => state.location.hash});
    const pane = useRef<HTMLDivElement | null>(null);
    const reading = useReadingSection(pane, ids, prefix);
    let linked: string;
    try {
        linked = decodeURIComponent(hash.replace(/^#/, ''));
    } catch {
        linked = '';
    }
    const current = reading === undefined ? (ids.find(id => id === linked) ?? null) : reading;
    const reveal = (id: Id) => {
        const node = document.getElementById(prefix + id);
        node?.scrollIntoView({block: 'start'});
        node?.focus({preventScroll: true});
    };
    useEffect(() => {
        if (ids.some(id => id === linked)) reveal(linked as Id);
    }, [linked]);
    return {twoColumn, pane, current, reveal};
}
