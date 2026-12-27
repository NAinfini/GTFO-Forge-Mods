import {readPackIdentity, writePackIdentity} from '../storage/content-pack-identities.ts';
import {
    contentEntryIdPattern,
    contentPackNamePattern,
    defaultContentEntryId,
    exportVersionAllowed,
    nextExportVersion,
    thunderstoreTeamPattern,
    type ContentPackDomain
} from '../../forge/content-identity.ts';
import {dependencyNamePattern} from '../../forge/content-identity.ts';
import type {ContentPackageMetadata} from '../../forge/content-identity.ts';
import {localDocumentKey} from '../storage/equipment-heads.ts';

// Non-React identity preparation, shared by authoring UI and worker-safe readers.
export interface PackDraft extends ContentPackageMetadata {
    team: string;
    name: string;
    entry: string;
    version: string;
    exportedVersion?: string;
    storageKey?: string;
    saved?: boolean;
    identityReadError?: 'invalid' | 'unavailable';
}
export interface PackIdentity extends ContentPackageMetadata {
    team: string;
    name: string;
    entry: string;
    version: string;
    icon: Uint8Array;
}
export function publicationPackKey(item: {kind: string; id: string; sourceDocumentId?: string}): string {
    const domain = item.kind === 'behavior-module' ? 'behavior' : item.kind;
    if (domain === 'room') return domain + ':' + item.id;
    const key = domain === 'weapon' ? (item.sourceDocumentId ?? item.id) : item.id;
    try {
        const parts: unknown = JSON.parse(key);
        if (Array.isArray(parts) && parts.length === 2 && parts[0] === null && typeof parts[1] === 'string') return domain + ':' + key;
    } catch {
        /* Local record IDs use the same document-key encoding as their editor. */
    }
    return domain + ':' + localDocumentKey(key);
}

// 团队名跨作品不变；包的技术身份按文档保存，显示名修改不换号。
const teamKey = 'forge-content-pack-team';
const readTeam = () => {
    try {
        return globalThis.localStorage?.getItem(teamKey) ?? '';
    } catch {
        return '';
    }
};
export const writePackTeam = (team: string) => {
    try {
        globalThis.localStorage?.setItem(teamKey, team);
    } catch {
        /* 只是预填 */
    }
};
export function savePackDraft(draft: PackDraft) {
    if (!draft.storageKey) return;
    // Failed reads cannot prove absence. Preserve recovery bytes instead of replacing an unknown identity.
    if (draft.identityReadError) {
        draft.saved = false;
        return;
    }
    try {
        const {team, name, entry, version, exportedVersion, displayName, description, extraDependencies} = draft;
        if (!Object.values(packValidity(draft)).every(Boolean)) {
            draft.saved = false;
            return;
        }
        writePackIdentity(draft.storageKey, {
            team,
            name,
            entry,
            version,
            displayName: displayName ?? '',
            description: description ?? '',
            extraDependencies: [...(extraDependencies ?? [])],
            ...(exportedVersion ? {exportedVersion} : {})
        });
        draft.saved = true;
        writePackTeam(team);
    } catch {
        draft.saved = false;
    }
}
export function createPackDraft(storageKey?: string): PackDraft {
    const draft: PackDraft = {
        team: readTeam(),
        name: '',
        entry: '',
        version: '1.0.0',
        description: '',
        extraDependencies: [],
        ...(storageKey ? {storageKey} : {})
    };
    if (storageKey) {
        const saved = readPackIdentity(storageKey);
        if (saved.status === 'found') Object.assign(draft, saved.identity);
        else if (saved.status === 'invalid' || saved.status === 'unavailable') {
            draft.saved = false;
            draft.identityReadError = saved.status;
        }
    }
    return draft;
}
/** Initialize once from the work; subsequent display-name edits retain the saved technical identity. */
export function preparePackDraft(draft: PackDraft, itemName: string, domain: ContentPackDomain | 'rundown'): PackDraft {
    if (!draft.displayName) draft.displayName = itemName;
    if (!draft.entry) draft.entry = defaultContentEntryId(draft.storageKey ? domain : itemName, domain);
    savePackDraft(draft);
    return draft;
}
/** 导出成功后记下这次的版本，下一次默认补丁位加一（同一作品不能再导出相同或更低的版本）。 */
export function recordPackExport(draft: PackDraft, version: string) {
    draft.exportedVersion = version;
    draft.version = nextExportVersion(version);
    savePackDraft(draft);
}
export function packValidity(draft: PackDraft) {
    return {
        team: thunderstoreTeamPattern.test(draft.team),
        name: contentPackNamePattern.test(draft.name),
        entry: contentEntryIdPattern.test(draft.entry),
        version: exportVersionAllowed(draft.version, draft.exportedVersion),
        displayName: !!(draft.displayName ?? draft.name).trim() && (draft.displayName ?? draft.name).length <= 120,
        description: draft.description === undefined || (typeof draft.description === 'string' && draft.description.length <= 250),
        extraDependencies: (draft.extraDependencies ?? []).every(
            pin =>
                typeof pin === 'string' &&
                dependencyNamePattern.exec(pin)?.[0] === pin &&
                dependencyNamePattern
                    .exec(pin)![1]
                    .split('-')
                    .every(name => name.length <= 128)
        )
    };
}
