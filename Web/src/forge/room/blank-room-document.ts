import {blankRoomConnectors, blankRoomDocumentSize, validateBlankRoomDesign, type BlankRoomDesign} from './blank-room-design.ts';
import type {RoomDocument} from './room-library-model.ts';
import {pruneBlankRoomGroups} from './blank-room-groups.ts';
import {blankRoomSpaces} from './blank-room-spaces.ts';
import {withMarkerAreas} from './room-placement.ts';

function areaName(index: number): string {
    let name = '',
        n = index + 1;
    while (n > 0) {
        n--;
        name = String.fromCharCode(65 + (n % 26)) + name;
        n = Math.floor(n / 26);
    }
    return name;
}

/** One validated edit of the blank-room design, made on a copy: the room box, connectors and areas are recomputed and a design that is not valid
 *  is refused whole (throws). */
export function editBlankRoomDesign(
    document: RoomDocument,
    edit: (next: BlankRoomDesign) => BlankRoomDesign | void
): {document: RoomDocument; design: BlankRoomDesign} {
    let design = structuredClone(document.build!);
    design = edit(design) ?? design;
    return {document: withBlankRoomDesign(document, design), design};
}

/** One author document; its box, connectors and area list follow from the pieces and doors. */
export function withBlankRoomDesign(document: RoomDocument, input: BlankRoomDesign): RoomDocument {
    // A group whose last piece was deleted or moved out is gone with it; each placement marker takes the area it now stands in.
    const pruned = pruneBlankRoomGroups(input),
        spaces = blankRoomSpaces(pruned),
        design = withMarkerAreas(pruned, spaces);
    validateBlankRoomDesign(design);
    const instances: RoomDocument['composition']['instances'] = [];
    return {
        ...document,
        build: structuredClone(design),
        size: blankRoomDocumentSize(design),
        composition: {...document.composition, instances},
        partLabels: {},
        previewTransforms: {space: 'gltf-right-handed-meters', matrices: {}},
        connectors: blankRoomConnectors(design),
        layout: {
            space: 'unity-left-handed-meters',
            areas: spaces.areas.map((area, i) => ({id: area.id, name: areaName(i), sourcePath: null})),
            reference: null,
            unknown: []
        },
        native: null
    };
}
