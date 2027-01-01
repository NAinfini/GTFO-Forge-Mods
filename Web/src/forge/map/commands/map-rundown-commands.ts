import {z} from 'zod';
import {t} from '../../../shared/i18n/i18n.ts';
import {CommandFailure} from '../../lib/page-commands.ts';
import {roomExpansionCandidate} from '../../room/room-door-match.ts';
import type {RoomSourceContext} from '../../room/room-library-sources.ts';
import type {MapRundown, MapExpedition} from '../map-document.ts';
import type {MapRoom} from '../map-types.ts';
import {impactLine, type ImpactLine} from '../map-object-delete.ts';
import {createMapProject} from '../map-project.ts';
import {followRundownText} from '../rundown-package.ts';
import {instantiateRoom, mergeProjectRoomLibrary, nativeMapRoom} from '../map-room-library.ts';
import {trustedRoomSnapshot} from '../../room/room-library-sources.ts';
import {roomCatalog, roomIdentity, type RoomLibraryArchive} from '../../room/room-library-model.ts';
import {addExpeditionTier, expeditionTiers, positionExpedition, removeExpeditionTier, rundownTiers} from '../map-rundown.ts';
import type {NativeRoomCatalogTemplate} from '../map-catalog.ts';
import {authorTextParam, renameNamed, type AuthorText} from '../../text-resource.ts';
import {confirmParam, levelEntry, notFound, requireConfirmation, type CustomEntryTemplate, type MapCommand} from './map-command-context.ts';

/** 能当起始房间的原版模板：起始电梯，以及可扩建的原版房间。 */
export const entryTemplates = (templates: readonly NativeRoomCatalogTemplate[]) =>
    templates.filter(template => template.kind === 'entry' || roomExpansionCandidate(template));

/** 选中的自建起始房：核对它的资源可用后，在指定区域里实例化。 */
export async function customEntryRoom(
    template: CustomEntryTemplate,
    zoneId: string,
    sources: RoomSourceContext
): Promise<{room: MapRoom; roomLibrary: RoomLibraryArchive}> {
    const closure = template.project.roomLibrary,
        reference = template.project.rooms[0]?.reference;
    if (!closure || !reference) throw new CommandFailure('FAILED', t('map.entryUnavailable'), 'entry');
    const record = closure.rooms.find(row => roomIdentity(row.reference) === roomIdentity(reference));
    if (!record) throw Error('Room library head is missing');
    const library = roomCatalog(closure, await trustedRoomSnapshot(sources, closure));
    for (const value of [...closure.rooms, ...closure.resources]) library.assertResourceAvailable(value.resource.reference, 'preview');
    return {room: instantiateRoom(record, closure, zoneId), roomLibrary: closure};
}
/** 新的一关：起始房间是布局根，固定在中央格朝前；只放起始房，房间和撤离位置由作者明确选择。 */
async function newExpedition(name: string, start: (zoneId: string) => Promise<{room: MapRoom; roomLibrary: RoomLibraryArchive}>): Promise<MapExpedition> {
    const id = 'expedition-' + crypto.randomUUID(),
        project = createMapProject();
    project.name = name;
    const result = await start(project.zones[0].id);
    project.rooms = [{...result.room, tile: {x: 0, z: 0, rotation: 0}}];
    project.entryRoomId = result.room.id;
    project.extraction = null;
    return {id, project: {...project, roomLibrary: result.roomLibrary}};
}
/** 把新的一关放进 Rundown：房间档案并进 Rundown，排在这一层级末尾。 */
export function insertExpedition(rundown: MapRundown, entry: MapExpedition, tier: string): void {
    mergeProjectRoomLibrary(rundown, entry.project);
    rundown.expeditions.push(entry);
    positionExpedition(rundown, entry.id, tier, rundown.expeditions.filter(row => row.id !== entry.id && row.project.native?.tier === tier).length + 1);
}

const tierParam = z.enum(expeditionTiers).describe('Tier letter');
const rundownRename: MapCommand = {
    id: 'rundown.rename',
    workshop: 'map',
    summary: 'Rename the rundown. The game shows the name in its own language when several are given.',
    params: z.strictObject({name: authorTextParam('New name')}),
    example: {name: 'My rundown'},
    run: (draft, args: {name: AuthorText}) => {
        const previous = draft.rundown.name;
        if (!renameNamed(draft.rundown, args.name)) throw new CommandFailure('BAD_ARGS', t('map.nameRequired'), 'name');
        followRundownText(draft.rundown, previous);
    }
};
const tierAdd: MapCommand = {
    id: 'rundown.addTier',
    workshop: 'map',
    summary: 'Add the next unused tier (A to E).',
    params: z.strictObject({}),
    example: {},
    run: draft => {
        const next = expeditionTiers.find(tier => !rundownTiers(draft.rundown).includes(tier));
        if (!next) throw new CommandFailure('FAILED', t('map.tierAllPresent'));
        addExpeditionTier(draft.rundown, next);
        return {tier: next};
    }
};
const tierRemove: MapCommand = {
    id: 'rundown.removeTier',
    workshop: 'map',
    summary: 'Remove an empty tier.',
    params: z.strictObject({tier: tierParam}),
    example: {tier: 'B'},
    run: (draft, args: {tier: string}) => {
        removeExpeditionTier(draft.rundown, args.tier);
    }
};
interface LevelAddArgs {
    tier?: string;
    name?: string;
    entry?: string;
}
const levelAdd: MapCommand = {
    id: 'level.add',
    workshop: 'map',
    summary: 'Add a level at the end of a tier with a start room, and make it the current level for the following commands.',
    params: z.strictObject({
        tier: tierParam.describe('Tier letter; omitted = A').optional(),
        name: z.string().describe('Level name').optional(),
        entry: z.string().describe('Start room: an original template id (read catalog/entries) or a saved room id; omitted = the default elevator').optional()
    }),
    example: {tier: 'A', name: 'Reactor'},
    prepare: async (args: LevelAddArgs, env) => {
        const id = args.entry ?? env.defaultEntry,
            native = entryTemplates(env.templates).find(row => row.id === id),
            custom = !native && id ? await env.customEntry(id) : null;
        if (!native && !custom) throw notFound('Start room template ' + String(id), 'entry');
        const sources = await env.roomSources();
        return newExpedition(args.name?.trim() || t('map.blank'), zoneId =>
            native ? nativeMapRoom(native, zoneId, sources, {deferParts: true}) : customEntryRoom(custom!, zoneId, sources)
        );
    },
    run: (draft, args: LevelAddArgs, _env, entry: MapExpedition) => {
        insertExpedition(draft.rundown, entry, args.tier ?? 'A');
        draft.level = entry.id;
        return {level: entry.id, zoneId: entry.project.zones[0]!.id, roomId: entry.project.entryRoomId};
    }
};
const levelSelect: MapCommand = {
    id: 'level.select',
    workshop: 'map',
    summary: 'Make a level the current level for the following commands in this batch.',
    params: z.strictObject({level: z.string().describe('Level id')}),
    example: {level: '<level id>'},
    run: (draft, args: {level: string}) => {
        draft.level = levelEntry(draft, args.level).id;
    }
};
const levelRename: MapCommand = {
    id: 'level.rename',
    workshop: 'map',
    summary: 'Rename a level. The game shows the name in its own language when several are given.',
    params: z.strictObject({level: z.string().describe('Level id; omitted = the current level').optional(), name: authorTextParam('New name')}),
    example: {name: 'Reactor'},
    run: (draft, args: {level?: string; name: AuthorText}) => {
        if (!renameNamed(levelEntry(draft, args.level).project, args.name)) throw new CommandFailure('BAD_ARGS', t('map.nameRequired'), 'name');
    }
};
const levelMove: MapCommand = {
    id: 'level.move',
    workshop: 'map',
    summary: 'Move a level to a tier and 1-based position.',
    params: z.strictObject({
        level: z.string().describe('Level id; omitted = the current level').optional(),
        tier: tierParam,
        position: z.number().int().min(1).describe('1-based position in the tier; at most one past its last level')
    }),
    example: {tier: 'B', position: 1},
    run: (draft, args: {level?: string; tier: string; position: number}) => {
        positionExpedition(draft.rundown, levelEntry(draft, args.level).id, args.tier, args.position);
    }
};
/** 删关卡要带回的影响清单：界面在自己的确认框和回收区之后调用命令时，用同一份。 */
export const levelRemoveImpact = (entry: MapExpedition): ImpactLine[] => [impactLine('map.levelModal.deleteTitle', {name: entry.project.name})];
const levelRemove: MapCommand = {
    id: 'level.remove',
    workshop: 'map',
    summary: 'Delete a level from the rundown. It does not go to the recycle bin; forge.undo brings it back.',
    params: z.strictObject({level: z.string().describe('Level id'), confirm: confirmParam}),
    example: {level: '<level id>'},
    run: (draft, args: {level: string; confirm?: string[]}) => {
        const entry = levelEntry(draft, args.level);
        requireConfirmation(levelRemoveImpact(entry), args.confirm);
        draft.rundown.expeditions = draft.rundown.expeditions.filter(row => row.id !== entry.id);
        if (draft.level === entry.id) draft.level = null;
    }
};

export const rundownCommands: readonly MapCommand[] = [rundownRename, tierAdd, tierRemove, levelAdd, levelSelect, levelRename, levelMove, levelRemove];
