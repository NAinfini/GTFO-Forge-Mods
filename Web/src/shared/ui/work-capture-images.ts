import {useEffect, useRef, useState} from 'react';
import {onWorkCapturesChanged, workCaptureFailures, workCaptures} from '../../forge/storage/work-captures.ts';

/** Why the last capture of a work of this kind failed on this page, by work id; follows new failures and captures. */
export function useWorkCaptureFailures(kind: string): ReadonlyMap<string, string> {
    const [failures, setFailures] = useState(() => workCaptureFailures(kind));
    useEffect(() => {
        setFailures(workCaptureFailures(kind));
        return onWorkCapturesChanged(changed => {
            if (changed === kind) setFailures(workCaptureFailures(kind));
        });
    }, [kind]);
    return failures;
}

/** The saved preview images of several kinds of work, read in one pass over one connection. An object URL is made only
 *  for an image a card on screen asks for (`url(kind, id)`) and released when that image goes away or the page leaves. */
export function useWorkCaptureUrls(kinds: readonly string[]): (kind: string, id: string) => string | undefined {
    const key = kinds.join(' ');
    const [images, setImages] = useState<ReadonlyMap<string, ReadonlyMap<string, Blob>>>(() => new Map());
    const urls = useRef(new Map<Blob, string>());
    useEffect(() => {
        const list = key.split(' ');
        let alive = true,
            request = 0;
        const load = () => {
            const ticket = ++request;
            workCaptures.listKinds(list).then(
                rows => {
                    if (alive && ticket === request) setImages(rows);
                },
                () => {}
            );
        };
        load();
        const stop = onWorkCapturesChanged(changed => {
            if (list.includes(changed)) load();
        });
        return () => {
            alive = false;
            stop();
        };
    }, [key]);
    useEffect(() => {
        const live = new Set([...images.values()].flatMap(rows => [...rows.values()]));
        for (const [blob, url] of urls.current)
            if (!live.has(blob)) {
                URL.revokeObjectURL(url);
                urls.current.delete(blob);
            }
    }, [images]);
    useEffect(() => {
        const made = urls.current;
        return () => {
            for (const url of made.values()) URL.revokeObjectURL(url);
            made.clear();
        };
    }, []);
    return (kind, id) => {
        const blob = images.get(kind)?.get(id);
        if (!blob) return undefined;
        let url = urls.current.get(blob);
        if (!url) urls.current.set(blob, (url = URL.createObjectURL(blob)));
        return url;
    };
}

/** The saved preview images of one kind of work (U-STORAGE-UI), as object URLs by work id. The map follows
 *  captures written or deleted on this page, so a picker shows the look of a save that finished after
 *  it opened. A device without the preview library simply has no images: every card shows what its work is based on. */
export function useWorkCaptureImages(kind: string): ReadonlyMap<string, string> {
    const [images, setImages] = useState<ReadonlyMap<string, string>>(() => new Map());
    useEffect(() => {
        let alive = true,
            request = 0,
            shown: string[] = [];
        const load = () => {
            const ticket = ++request;
            workCaptures.list(kind).then(
                rows => {
                    if (!alive || ticket !== request) return;
                    const next = new Map([...rows].map(([id, image]) => [id, URL.createObjectURL(image)])),
                        previous = shown;
                    shown = [...next.values()];
                    setImages(next);
                    for (const url of previous) URL.revokeObjectURL(url);
                },
                () => {}
            );
        };
        load();
        const stop = onWorkCapturesChanged(changed => {
            if (changed === kind) load();
        });
        return () => {
            alive = false;
            stop();
            for (const url of shown) URL.revokeObjectURL(url);
        };
    }, [kind]);
    return images;
}
