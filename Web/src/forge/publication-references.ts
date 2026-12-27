import {t as englishErrorText} from '../shared/i18n/i18n.ts';
import type {MapProject} from './map/map-types.ts';
import {isRecord} from './json.ts';
/** Schema validation alone cannot prove native references still resolve. */
export function validatePublicationReferences(project: MapProject) {
    const n = project.native;
    if (!n) throw Error(englishErrorText('authoringMessages.englisherrors.publicationReferences'));
    const layouts = new Map(n.layouts.map(row => [row.id, row])),
        zones = new Map(project.zones.map(row => [row.id, row])),
        blocks = new Set(n.blocks.map(row => row.id)),
        dimensions = new Map(n.dimensions.map(row => [row.id, row])),
        terminals = new Map<string, string>();
    for (const zone of project.zones) {
        if (!layouts.has(zone.layoutId)) throw Error(englishErrorText('authoringMessages.englisherrors.publicationReferences'));
        const placements = zone.nativeFields.TerminalPlacements;
        if (placements !== undefined && !Array.isArray(placements)) throw Error(englishErrorText('authoringMessages.englisherrors.publicationReferences'));
        const terminalPlacements = Array.isArray(placements) ? placements : [];
        for (const row of terminalPlacements) if (isRecord(row) && typeof row.authorId === 'string') terminals.set(row.authorId, zone.id);
        if (zone.parentZoneId && !zones.has(zone.parentZoneId)) throw Error(englishErrorText('authoringMessages.englisherrors.publicationReferences'));
    }
    for (const block of n.blocks)
        if (block.layoutId && !layouts.has(block.layoutId)) throw Error(englishErrorText('authoringMessages.englisherrors.publicationReferences'));
    const visit = (value: unknown, path: string): void => {
        if (Array.isArray(value)) {
            value.forEach((child, index) => visit(child, `${path}[${index}]`));
            return;
        }
        if (!isRecord(value)) return;
        const reference = value.$ref;
        if (typeof reference === 'string') {
            if (reference === 'inactive-bulkhead') {
                const layout = typeof value.layoutId === 'string' ? layouts.get(value.layoutId) : undefined;
                if (!layout || layout.layer !== value.layer || layout.dimensionId)
                    throw Error(englishErrorText('authoringMessages.englisherrors.publicationReferences'));
                return;
            }
            const id = value.id;
            const resolved =
                typeof id === 'string' &&
                (reference === 'zone'
                    ? zones.has(id)
                    : reference === 'layout'
                      ? layouts.has(id)
                      : reference === 'block'
                        ? blocks.has(id)
                        : reference === 'terminal' || reference === 'only-terminal'
                          ? terminals.has(id)
                          : reference === 'static-zone'
                            ? dimensions.has(id)
                            : false);
            if (!resolved) throw Error(englishErrorText('authoringMessages.englisherrors.publicationReferences'));
            if (reference === 'only-terminal' && typeof id === 'string' && [...terminals.values()].filter(zoneId => zoneId === terminals.get(id)).length !== 1)
                throw Error(englishErrorText('authoringMessages.englisherrors.publicationReferences'));
            return;
        }
        for (const [key, child] of Object.entries(value)) visit(child, path + '.' + key);
    };
    visit(
        [
            n.levelFields,
            n.layouts.map(row => row.fields),
            n.blocks.map(row => row.fields),
            n.dimensions.map(row => row.fields),
            project.zones.map(row => row.nativeFields)
        ],
        'project'
    );
}
