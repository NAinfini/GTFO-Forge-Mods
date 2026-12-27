/** A landing observation's id inside one generation; a native instance path is valid only within that generation. JSON tuple encoding stays unambiguous when the path contains slashes or quotes. */
export const guideObservedItemId = (generationId: string, nativePath: string) => 'item/' + JSON.stringify([generationId, nativePath]);
