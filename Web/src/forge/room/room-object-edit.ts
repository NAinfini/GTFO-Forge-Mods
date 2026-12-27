import {editBlankRoomDesign} from './blank-room-document.ts';
import type {BlankRoomDesign} from './blank-room-design.ts';
import {blankRoomAttachedPieces} from './blank-room-attach.ts';
import {copyBlankRoomPieces} from './blank-room-groups.ts';
import type {RoomDocument} from './room-library-model.ts';

// 作品上的纯改动：空白房间的对象，以及按编号删掉房间里任意一类对象。界面和房间工坊的页面命令共用。

/** How far a copied door or model is set from its original, in metres along the room's X axis, so the two do not hide each other. */
const copyOffset = 2;

/** A blank room's design without these pieces, openings and placement markers. */
export function withoutBlankObjects(design: BlankRoomDesign, ids: ReadonlySet<string>): void {
    const gone = new Set(ids);
    for (const id of ids) for (const child of blankRoomAttachedPieces(design, id)) gone.add(child);
    design.parts = design.parts.filter(piece => !gone.has(piece.id));
    design.exits = design.exits.filter(exit => !ids.has(exit.id));
    if (design.entrance && ids.has(design.entrance)) delete design.entrance;
    if (design.exitMarks) {
        design.exitMarks = design.exitMarks.filter(id => !ids.has(id));
        if (!design.exitMarks.length) delete design.exitMarks;
    }
    if (design.interiorDoors) design.interiorDoors = design.interiorDoors.filter(row => !ids.has(row.id));
    if (design.markers) design.markers = design.markers.filter(row => !ids.has(row.id));
}

/** The ids `removeRoomObjects` knows, by kind: blank-room objects and attached models. */
export function roomObjectKinds(document: RoomDocument) {
    const build = document.build;
    return {
        blank: new Set(build ? [...build.parts, ...build.exits, ...(build.interiorDoors ?? []), ...(build.markers ?? [])].map(row => row.id) : []),
        decorations: new Set((document.modelAttachments ?? []).map(row => row.id))
    };
}

/** The room without these objects: blank-room pieces, openings and markers, and attached models. Throws the design's own error. */
export function removeRoomObjects(document: RoomDocument, ids: readonly string[]): RoomDocument {
    const kinds = roomObjectKinds(document);
    let next = document;
    const blank = new Set(ids.filter(id => kinds.blank.has(id)));
    if (blank.size) next = editBlankRoomDesign(next, design => withoutBlankObjects(design, blank)).document;
    const decorations = new Set(ids.filter(id => kinds.decorations.has(id)));
    if (decorations.size) next = {...next, modelAttachments: (next.modelAttachments ?? []).filter(row => !decorations.has(row.id))};
    return next;
}

/** Renames a group of the part list. Throws when `id` is not one. */
export function renameRoomObject(document: RoomDocument, id: string, name: string): RoomDocument {
    const trimmed = name.trim();
    if (!trimmed) throw Error('The name is empty');
    if (document.build?.groups?.some(group => group.id === id))
        return editBlankRoomDesign(document, design => {
            const group = design.groups!.find(row => row.id === id);
            if (group) group.name = trimmed;
        }).document;
    throw Error('Nothing to rename with id ' + id);
}

/** Copies of these pieces of the part list (one structural `step` along +X, with the groups they fill), doors and attached models,
 *  in one edit. A copied door keeps its pose and size, set 2 m aside; an entrance mark stays on the original. Returns the copies' ids. Ids of anything else are ignored. */
export function copyRoomObjects(document: RoomDocument, ids: readonly string[], step: number): {document: RoomDocument; ids: string[]} {
    const kinds = roomObjectKinds(document),
        pieces = new Set(ids.filter(id => document.build?.parts.some(piece => piece.id === id))),
        models = ids.filter(id => kinds.decorations.has(id));
    let next = document;
    const created: string[] = [];
    const exits = ids.filter(id => document.build?.exits.some(row => row.id === id)),
        doors = ids.filter(id => document.build?.interiorDoors?.some(row => row.id === id));
    if (exits.length || doors.length)
        next = editBlankRoomDesign(next, design => {
            const used = new Set([...design.exits, ...(design.interiorDoors ?? [])].map(row => row.id));
            const fresh = (id: string) => {
                let copy: string;
                for (let number = 1; used.has((copy = `${id}-copy-${number}`)); number++);
                used.add(copy);
                created.push(copy);
                return copy;
            };
            for (const id of exits) {
                const row = structuredClone(design.exits.find(item => item.id === id)!);
                design.exits.push({...row, id: fresh(id), position: [row.position[0] + copyOffset, row.position[1], row.position[2]]});
            }
            for (const id of doors) {
                const row = structuredClone(design.interiorDoors!.find(item => item.id === id)!);
                design.interiorDoors!.push({...row, id: fresh(id), position: [row.position[0] + copyOffset, row.position[1], row.position[2]]});
            }
        }).document;
    if (next.build && pieces.size) {
        const result = copyBlankRoomPieces(next.build, pieces, step);
        next = editBlankRoomDesign(next, () => result.design).document;
        created.push(...result.ids);
    }
    if (models.length) {
        const rows = (next.modelAttachments ?? [])
            .filter(row => models.includes(row.id))
            .map(row => {
                const transform = structuredClone(row.transform);
                transform.position = [transform.position[0]! + copyOffset, transform.position[1]!, transform.position[2]!];
                return {...structuredClone(row), id: 'model:' + crypto.randomUUID(), transform};
            });
        next = {...next, modelAttachments: [...(next.modelAttachments ?? []), ...rows]};
        created.push(...rows.map(row => row.id));
    }
    return {document: next, ids: created};
}
