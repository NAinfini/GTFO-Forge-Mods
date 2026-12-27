import * as React from 'react';
import type {RoomModelAttachment} from '../../forge/model-assembly.ts';
import type {RoomDecorationUse} from '../../forge/room/room-export-readiness.ts';
import {loadPlacedModelPartCatalog, roomDecorationUse, type PlacedModelPartCatalog} from '../../forge/map/map-placed-model.ts';

/** The model library catalog once it has loaded, else null. A null catalog means availability is unknown, never "usable". */
export function usePlacedModelCatalog(): PlacedModelPartCatalog | null {
    const [value, setValue] = React.useState<PlacedModelPartCatalog | null>(null);
    React.useEffect(() => {
        let alive = true;
        void loadPlacedModelPartCatalog().then(
            parts => {
                if (alive) setValue(() => parts);
            },
            () => {
                /* 读不到就保持未知，导出时会点名拒绝 */
            }
        );
        return () => {
            alive = false;
        };
    }, []);
    return value;
}

/** Each decoration's game availability, by the same rule export applies. */
export function roomDecorationUses(
    attachments: readonly RoomModelAttachment[] | undefined,
    parts: PlacedModelPartCatalog | null
): ReadonlyMap<string, RoomDecorationUse> {
    return new Map(parts ? (attachments ?? []).map(row => [row.id, roomDecorationUse(row, parts)] as const) : []);
}
