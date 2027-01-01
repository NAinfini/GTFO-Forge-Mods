import {deepCopyForgeJson} from '../json.ts';
import {authoredEnemyOwnsBlock, type AuthoredEnemyVariant} from '../enemy/enemy-native-blocks.ts';
import {enemyPlacementWays} from '../enemy/enemy-placement.ts';
import {validateEnemySourceStamp} from '../enemy/enemy-source.ts';
import {blockFor} from './map-native-lookup.ts';
import {type NativeGameData} from './map-native-types.ts';
import {createNativeEditingView} from './map-native-authoring.ts';
import {mapWaveResources, waveMemberFields, type MapWaveResource} from './map-wave-resources.ts';
import {allocateWaveSettings, assignWaves, editWave, nextWaveName, requireWave} from './map-waves.ts';
import {submitWaveEdit} from './map-wave-hosts.ts';
import {restoreWaveHost} from './map-wave-data.ts';
import type {MapProject, MapWaveMember, MapWaveRole, NativeBlock} from './map-types.ts';
import {t} from '../../shared/i18n/i18n.ts';

interface WaveMemberEdit {
    project: MapProject;
    levelId: string;
    wave: Pick<MapWaveResource, 'address' | 'revision'>;
    data: NativeGameData;
    /** Resolves only after the containing document has been saved successfully. */
    save: (project: MapProject) => Promise<void>;
}
/** `role` picks the tier of a random wave; an exact roster adds the enemy as one more row of 1. */
interface WaveEnemyAssignment extends WaveMemberEdit {
    variant: AuthoredEnemyVariant;
    role?: MapWaveRole;
}
interface WaveMemberSaved {
    status: 'saved';
    project: MapProject;
    wave: MapWaveResource;
    member: MapWaveMember;
}

/** Add one enemy kind. An occupied slot is never treated as permission to replace it. */
export function assignEnemyToWave(options: WaveEnemyAssignment): Promise<WaveMemberSaved> {
    return editWaveMember(options, {kind: 'add', variant: options.variant, role: options.role});
}

async function editWaveMember(
    {project, levelId, wave, data, save}: WaveMemberEdit,
    operation: {kind: 'add'; variant: AuthoredEnemyVariant; role?: MapWaveRole} | {kind: 'remove'; id: string}
): Promise<WaveMemberSaved> {
    const projectRevision = JSON.stringify(project);
    const view = createNativeEditingView(project, data);
    const origins = await mapWaveResources(levelId, project, view, data, {origins: 'all'}),
        origin = origins.find(row => row.address === wave.address);
    if (!origin?.composition || origin.revision !== wave.revision) throw Error(t('enemy.waveChanged'));
    if (origin.unreadable) throw Error(origin.unreadable);
    const next = deepCopyForgeJson(project),
        members = origin.enemyMembers!;
    const exact = origin.composition.mode === 'exact';
    let roles: MapWaveRole[], member: MapWaveMember;
    let enemyId = 0;
    if (operation.kind === 'add') {
        const {variant} = operation;
        if (!enemyPlacementWays(String(variant.enemy.sourceId)).includes('wave')) throw Error(t('enemy.waveEnemyUnsupported'));
        validateEnemySourceStamp(variant.enemy.enemySource, variant.blockId);
        const workId = variant.enemy.enemySource.workId;
        if (
            variant.enemy.id !== variant.blockId ||
            !variant.blocks.includes(variant.enemy) ||
            variant.blocks.some(block => !authoredEnemyOwnsBlock(workId, block))
        )
            throw Error(t('enemy.waveEnemyInvalid'));
        const id = origin.address + '/enemy/' + encodeURIComponent(variant.blockId);
        if (members.some(row => row.id === id)) throw Error(t('enemy.waveMemberExists'));
        const used = new Set(exact ? [] : members.flatMap(row => row.roles));
        const role = operation.role ?? ([0, 2, 3, 4, 1] as const).find(role => !used.has(role));
        if (role === undefined) throw Error(t('enemy.waveMemberFull'));
        if (!Number.isInteger(role) || role < 0 || role > 4 || used.has(role)) throw Error(t('enemy.waveMemberOccupied'));
        roles = exact ? [1] : [role];
        next.native!.blocks = [...next.native!.blocks.filter(row => !authoredEnemyOwnsBlock(workId, row)), ...deepCopyForgeJson(variant.blocks)];
        enemyId = createNativeEditingView(next, data).bindings.blocks[variant.blockId].id;
        member = {id, enemy: enemyId, roles, name: String(variant.enemy.fields.name)};
    } else {
        const selected = members.find(row => row.id === operation.id);
        if (!selected) throw Error(t('enemy.waveChanged'));
        // The native selector falls back to Standard if every other role is filtered/limited.
        if (exact ? members.length === 1 : selected.roles.includes(1)) throw Error(t('enemy.waveMemberRequired'));
        member = selected;
        roles = selected.roles;
    }
    const populationPatch: NativeBlock = Object.fromEntries(roles.map(role => [waveMemberFields[role], enemyId]));
    const settings = blockFor(view, data, 'SurvivalWaveSettings', origin.settingsId)!;
    const filter = settings.m_populationFilter;
    if (
        !Array.isArray(filter) ||
        filter.some(role => typeof role !== 'number' || !Number.isInteger(role) || role < 0 || role > 4) ||
        (settings.m_filterType !== 0 && settings.m_filterType !== 1)
    )
        throw Error(t('enemy.waveUnreadable'));
    const include = settings.m_filterType === 0;
    const keep = (role: unknown) => !roles.includes(role as MapWaveRole);
    const settingsPatch: NativeBlock = {m_populationFilter: (operation.kind === 'add') === include ? [...filter.filter(keep), ...roles] : filter.filter(keep)};
    const finish = async (result: MapProject): Promise<WaveMemberSaved> => {
        const updated = (await mapWaveResources(levelId, result, createNativeEditingView(result, data), data, {origins: 'all'})).find(
            row => row.address === origin.address
        );
        if (!updated) throw Error(t('enemy.waveChanged'));
        if (updated.unreadable) throw Error(updated.unreadable);
        const savedMember = updated.enemyMembers!.find(row => row.id === member.id);
        if (operation.kind === 'add' ? !savedMember : !!savedMember) throw Error(t('enemy.waveChanged'));
        if (JSON.stringify(project) !== projectRevision) throw Error(t('enemy.waveChanged'));
        await save(result);
        return {status: 'saved', project: result, wave: updated, member: savedMember ?? member};
    };
    const currentView = createNativeEditingView(next, data),
        draft = deepCopyForgeJson(currentView);
    let source = requireWave(next, origin.composition.id),
        assigned = next;
    // A host-local edit detaches only this occurrence; library edits are explicitly shared in the dialog.
    if (origin.assignment && origins.some(row => row.assignment && row.address !== origin.address && row.composition?.id === source.id)) {
        const {persistentID: _id, authorId: _author, ...fields} = deepCopyForgeJson(blockFor(draft, data, 'SurvivalWaveSettings', origin.settingsId)!);
        const name = nextWaveName(next, source.name);
        source = {...deepCopyForgeJson(source), id: `wave:${crypto.randomUUID()}`, name, settings: allocateWaveSettings(draft, data, fields, name)};
        next.waves!.push(source);
        const selected = [...origin.assignment.waves];
        selected[origin.ordinal] = source.id;
        assigned = assignWaves(
            next,
            draft,
            data,
            restoreWaveHost(draft, origin.assignment.host),
            selected,
            selected.map((_, index) => index)
        );
    }
    const roster = source.roster ?? [];
    editWave(
        assigned,
        draft,
        data,
        source.id,
        exact
            ? {roster: operation.kind === 'add' ? [...roster, {enemy: enemyId, count: 1}] : roster.filter(row => row.enemy !== member.enemy)}
            : {populationFields: populationPatch, settingsFields: settingsPatch}
    );
    return finish(submitWaveEdit(assigned, currentView, draft, data, assigned));
}
