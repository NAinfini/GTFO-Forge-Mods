import { useLayoutEffect, useRef, useState } from 'react';

/** The width of the element `ref` is put on, kept up to date: a bar uses it to move the buttons that no longer fit into its 更多 menu. */
export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(10_000);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  return { ref, width };
}
