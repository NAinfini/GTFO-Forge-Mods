import type {ResourceDomain} from './generated/wire.ts';
import {languages, setLanguage} from '../shared/i18n/i18n.ts';
import {defaultLanguage} from '../shared/i18n/languages.ts';
import {equipmentDomain} from './equipment/equipment-authoring.ts';
import {isRecord} from './json.ts';
import {readComposedModel, verifyComposedModel, type ComposedModel} from './composed-model.ts';
import {readModelAttachments} from './model-assembly.ts';

/** Publication validation uses the request's supported language, including region tags and quality. */
export function publicationRequestLanguage(header: string | string[] | undefined): string {
    const requested = (typeof header === 'string' ? header : '')
        .split(',')
        .map(value => {
            const [tag, ...options] = value.trim().toLowerCase().split(';'),
                quality = options.find(option => option.trim().startsWith('q='));
            return {tag, quality: quality === undefined ? 1 : Number(quality.trim().slice(2))};
        })
        .filter(row => row.quality > 0 && row.quality <= 1)
        .sort((left, right) => right.quality - left.quality);
    for (const {tag} of requested) {
        if (tag === '*') return defaultLanguage;
        const match = languages.find(language => language.code === tag || language.htmlLang.toLowerCase() === tag || language.code === tag.split('-')[0]);
        if (match) return match.code;
    }
    return defaultLanguage;
}
/** A validation worker handles one job at a time; reset its language without browser preferences. */
export const setPublicationLanguage = (language = defaultLanguage) => setLanguage(language, null);

export type PublishedProjectKind = 'behavior' | 'behavior-module' | 'enemy' | 'room' | 'model';

/** 所有随作品交付的行为定义，包括关卡与其中的敌人。 */
export function behaviorConsumerLibraries(kind: string, project: unknown): {library: Record<string, unknown>; domain: ResourceDomain; name: string}[] {
    const libraries: {library: Record<string, unknown>; domain: ResourceDomain; name: string}[] = [];
    const consumer = (value: unknown, domain: ResourceDomain) => {
        if (isRecord(value) && isRecord(value.behaviors))
            libraries.push({library: value.behaviors, domain, name: typeof value.name === 'string' ? value.name : ''});
    };
    const carried = (value: unknown) => {
        if (!isRecord(value) || !Array.isArray(value.carriedEquipment)) return;
        for (const row of value.carriedEquipment)
            if (isRecord(row) && isRecord(row.state) && typeof row.state.equipmentType === 'string')
                consumer(row.state, equipmentDomain({equipmentType: row.state.equipmentType}));
    };
    const map = (value: unknown) => {
        if (!isRecord(value)) return;
        consumer(value, 'map');
        carried(value);
        if (isRecord(value.native) && Array.isArray(value.native.blocks)) for (const block of value.native.blocks) consumer(block, 'enemy');
    };
    if (kind === 'weapon' && isRecord(project) && typeof project.equipmentType === 'string')
        consumer(project, equipmentDomain({equipmentType: project.equipmentType}));
    else if (kind === 'enemy') consumer(project, 'enemy');
    else if (kind === 'map') map(project);
    else if (kind === 'rundown' && isRecord(project) && Array.isArray(project.expeditions)) {
        carried(project);
        for (const row of project.expeditions) if (isRecord(row)) map(row.project);
    }
    return libraries;
}
/** The declared model sites of every consumer. */
function modelConsumers(kind: string, project: unknown): ComposedModel[] {
    const values: ComposedModel[] = [];
    const source = (value: unknown) => {
        if (isRecord(value) && value.kind === 'composed') values.push(readComposedModel(value.snapshot));
    };
    const attachments = (value: unknown, domain: 'weapon' | 'enemy' | 'room') => {
        for (const row of readModelAttachments(value ?? [], domain)) source(row.source);
    };
    const enemy = (value: unknown) => {
        if (isRecord(value) && isRecord(value.appearance)) attachments(value.appearance.attachments, 'enemy');
    };
    const rooms = (value: unknown) => {
        if (isRecord(value) && Array.isArray(value.rooms))
            for (const row of value.rooms) if (isRecord(row) && isRecord(row.document)) attachments(row.document.modelAttachments, 'room');
    };
    const carried = (value: unknown) => {
        if (isRecord(value) && Array.isArray(value.carriedEquipment))
            for (const row of value.carriedEquipment) if (isRecord(row) && isRecord(row.state)) attachments(row.state.modelAttachments, 'weapon');
    };
    const map = (value: unknown) => {
        if (!isRecord(value)) return;
        carried(value);
        if (Array.isArray(value.placedModels)) for (const row of value.placedModels) if (isRecord(row)) source(row.source);
        if (Array.isArray(value.placedModelRules)) for (const row of value.placedModelRules) if (isRecord(row)) source(row.source);
        rooms(value.roomLibrary);
        if (isRecord(value.native) && Array.isArray(value.native.blocks)) for (const row of value.native.blocks) enemy(row);
    };
    if (kind === 'model') values.push(readComposedModel(project));
    else if (kind === 'weapon' && isRecord(project)) attachments(project.modelAttachments, 'weapon');
    else if (kind === 'enemy') enemy(project);
    else if (kind === 'room') rooms(project);
    else if (kind === 'map') map(project);
    else if (kind === 'rundown' && isRecord(project)) {
        rooms(project.roomLibrary);
        carried(project);
        if (Array.isArray(project.expeditions)) for (const row of project.expeditions) if (isRecord(row)) map(row.project);
    }
    return values;
}
/** Publication validates embedded model bytes even in hosts whose ordinary schema reader is synchronous. */
export async function verifyModelPublicationSources(kind: string, project: unknown): Promise<void> {
    for (const model of modelConsumers(kind, project)) await verifyComposedModel(model);
}
