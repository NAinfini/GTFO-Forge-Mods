import {useEffect, useRef, useState} from 'react';

/** Async editor actions share the mounted workbench's lifetime, including effect
 * replay during Fast Refresh. A real unmount still cancels them on the next microtask. */
export function useEditorLifetime(): AbortController {
    const [controller] = useState(() => new AbortController());
    const live = useRef(false);
    useEffect(() => {
        live.current = true;
        return () => {
            live.current = false;
            queueMicrotask(() => {
                if (!live.current) controller.abort();
            });
        };
    }, [controller]);
    return controller;
}
