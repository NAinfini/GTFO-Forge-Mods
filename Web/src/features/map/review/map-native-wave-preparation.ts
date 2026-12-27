import type {MapRundown} from '../../../forge/map/map-document.ts';
import type {NativeGameData} from '../../../forge/map/map-native-types.ts';
import type {NativeWaveCheckContext} from './map-native-wave-check.ts';

/** The resource-read compiler does not consume these four authoring fields. This is
 * deliberately not a validation-result key: behavior validation must read today's documents. */
const unrelated = new Set(['behaviors', 'mounts', 'diagram', 'balance']);
interface PreparationInputs {
    data: NativeGameData;
    catalog: NativeWaveCheckContext['catalog'];
    templates: NativeWaveCheckContext['templates'];
    language: string;
    partsRevision: number;
    itemData: NativeGameData | null;
    rundownFields: readonly (readonly [string, unknown])[];
    levels: {id: string; enabled: boolean; fields: readonly (readonly [string, unknown])[]}[];
}
function inputs(
    rundown: MapRundown,
    data: NativeGameData,
    language: string,
    context: NativeWaveCheckContext | undefined,
    partsRevision: number,
    itemData: NativeGameData | null
): PreparationInputs {
    return {
        data,
        catalog: context?.catalog,
        templates: context?.templates,
        language,
        partsRevision,
        itemData,
        rundownFields: Object.entries(rundown).filter(([key]) => key !== 'expeditions'),
        levels: rundown.expeditions.map(level => ({
            id: level.id,
            enabled: level.exportEnabled !== false,
            fields: Object.entries(level.project).filter(([key]) => !unrelated.has(key))
        }))
    };
}
function same(left: PreparationInputs, right: PreparationInputs): boolean {
    return (
        left.data === right.data &&
        left.catalog === right.catalog &&
        left.templates === right.templates &&
        left.language === right.language &&
        left.partsRevision === right.partsRevision &&
        left.itemData === right.itemData &&
        left.rundownFields.length === right.rundownFields.length &&
        left.rundownFields.every(([key, value], index) => key === right.rundownFields[index][0] && Object.is(value, right.rundownFields[index][1])) &&
        left.levels.length === right.levels.length &&
        left.levels.every((level, index) => {
            const next = right.levels[index];
            return (
                level.id === next.id &&
                level.enabled === next.enabled &&
                level.fields.length === next.fields.length &&
                level.fields.every(([key, value], field) => key === next.fields[field][0] && Object.is(value, next.fields[field][1]))
            );
        })
    );
}
/** One completed, instance-private preparation, never an export/editable view or a problem cache.
 * All ordered levels participate because the native population allocation is package-wide.
 * Committed branches are immutable; room materialization's in-place writes use partsRevision.
 * Reference-only equality intentionally misses on reopened copies: no project clone/hash or
 * large subtree serialization moves the compiler's work onto every title/selection update.
 * Do not clone the retained views: native population provenance is keyed by their exact identity.
 * Failures and aborted/superseded reads are never retained. Consumers keep their own current-root
 * publication guards; matching these inputs does not authorize an old shell document.
 */
export class NativeWavePreparationCache<T> {
    private entry?: {inputs: PreparationInputs; value: T};
    private request = 0;
    async read(
        rundown: MapRundown,
        data: NativeGameData,
        language: string,
        context: NativeWaveCheckContext | undefined,
        partsRevision: number,
        itemData: NativeGameData | null,
        load: () => Promise<T>,
        cacheable: (value: T) => boolean
    ): Promise<T> {
        context?.signal?.throwIfAborted();
        const ticket = ++this.request,
            next = inputs(rundown, data, language, context, partsRevision, itemData);
        if (this.entry && same(this.entry.inputs, next)) return this.entry.value;
        this.entry = undefined;
        const value = await load();
        context?.signal?.throwIfAborted();
        if (ticket === this.request && cacheable(value)) this.entry = {inputs: next, value};
        return value;
    }
}
