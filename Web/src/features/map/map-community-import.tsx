import {useState, useSyncExternalStore} from 'react';
import {createRundown, validateRundown} from '../../forge/map/map-rundown.ts';
import {mergeProjectRoomLibrary} from '../../forge/map/map-room-library.ts';
import {readMapProject} from '../../forge/map/map-project.ts';
import {MapProjectPreview} from './map-project-preview.tsx';
import {getLanguage, onLanguageChange, t} from '../../shared/i18n/i18n.ts';
import type {LibraryProject} from '../../shared/storage/project-library.ts';
import {openDialog} from '../../shared/ui/dialog-host.tsx';
import {DialogFooter, DialogHeader} from '../../shared/ui/dialog.tsx';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {DialogHeading} from './map-dialog-heading.tsx';
import {X} from 'lucide-react';
import {notify} from '../../shared/ui/toast.tsx';
import type {MapRundown, StoredProjectRecord} from '../../forge/map/map-document.ts';
import {errorMessage} from '../../forge/json.ts';

/** Community expeditions without a parent collect in one private rundown. */
export function communityCopy(item: LibraryProject, existing?: MapRundown | null): MapRundown {
    if (item.kind !== 'rundown' && item.kind !== 'map') throw Error(t('mapCommunityImport.errors.unsupportedWork'));
    try {
        if (item.kind === 'rundown') {
            const data = structuredClone(validateRundown(item.project));
            data.community = {publicationId: item.id};
            for (const entry of data.expeditions) entry.publicationId ??= item.id;
            return data;
        }
        const imported = readMapProject(item.project, 'community map project');
        const data = existing ? structuredClone(validateRundown(existing)) : createRundown(imported);
        if (!existing) {
            data.name = 'Community Shared';
            data.community = {shared: true};
            data.expeditions = [];
        }
        const project = structuredClone(imported);
        mergeProjectRoomLibrary(data, project);
        data.expeditions.push({id: 'expedition-' + crypto.randomUUID(), project, publicationId: item.id});
        return validateRundown(data);
    } catch (cause) {
        throw Error(t('mapCommunityImport.errors.invalidWork'), {cause});
    }
}
/** 社区条目落进本地库之后还要做的事：单关进 Community Shared，整份 Rundown 直接建一份副本。 */
export type CommunityImportTarget = {kind: 'save'; key: string; data: MapRundown; expeditionId: string; base: string} | {kind: 'create'; data: MapRundown};
export interface CommunityImportOptions {
    item: LibraryProject;
    records: StoredProjectRecord[];
    load: (id: string) => Promise<MapRundown | null | undefined>;
}
/** 本地那份 Community Shared：单关要并进去的那一本；整份 Rundown 不并，永远是新的。 */
function sharedRecord(item: LibraryProject, records: readonly StoredProjectRecord[]): StoredProjectRecord | null {
    return item.kind === 'map' ? (records.find(entry => entry.community?.shared === true) ?? null) : null;
}
/** 单关进本地已有的 Community Shared；没有就建一份新的。整份 Rundown 永远建新的。 */
function communityImportPlan(
    item: LibraryProject,
    records: readonly StoredProjectRecord[],
    current: MapRundown | null | undefined
): {record: StoredProjectRecord | null; target: CommunityImportTarget} {
    const record = sharedRecord(item, records);
    const next = communityCopy(item, current);
    const expedition = next.expeditions.at(-1);
    if (record && current) {
        if (!expedition) throw Error(t('mapCommunityImport.errors.emptyRundown'));
        return {record, target: {kind: 'save', key: record.key, data: next, expeditionId: expedition.id, base: JSON.stringify(current)}};
    }
    return {record, target: {kind: 'create', data: next}};
}
/** 把一条社区作品加进我的 Rundown：预览后确认，真正的写入交给调用方。 */
export function chooseCommunityImport(signal: AbortSignal, opts: CommunityImportOptions): Promise<CommunityImportTarget | null> {
    return openDialog<CommunityImportTarget>(signal, (finish, life) => <CommunityImportBody {...opts} signal={life} finish={finish} />, {
        size: 'lg',
        className: 'map-object-dialog map-workshop-dialog map-publish-dialog'
    });
}

function CommunityImportBody({
    item,
    records,
    load,
    signal,
    finish
}: CommunityImportOptions & {signal: AbortSignal; finish: (value: CommunityImportTarget | null) => void}) {
    useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    const [busy, setBusy] = useState(false);
    async function submit() {
        if (busy) return;
        setBusy(true);
        try {
            const found = sharedRecord(item, records);
            const current = found ? await load(found.key) : null,
                {target} = communityImportPlan(item, records, current);
            if (signal.aborted) return;
            notify(t('mapCommunityImport.added'), {type: 'success', id: 'map-community-import-success'});
            finish(target);
        } catch (failure) {
            if (!signal.aborted) notify(errorMessage(failure), {id: 'map-community-import-error'});
            setBusy(false);
        }
    }
    return (
        <>
            <DialogHeader>
                <DialogHeading title={t('mapCommunityImport.addCommunityWork')} />
                <IconButton label={t('mapCommunityImport.cancel')} icon={<X />} className="map-icon-close" disabled={busy} onClick={() => finish(null)} />
            </DialogHeader>
            <p className="map-dialog-intro">
                {t(
                    item.kind === 'rundown'
                        ? 'mapCommunityImport.addACommunityCopyToYourRundownListAndEditItsExpe'
                        : 'mapCommunityImport.thisExpeditionWillEnterCommunitySharedMoveItToAn'
                )}
            </p>
            <div className="community-project-preview">
                <MapProjectPreview item={item} />
            </div>
            <DialogFooter className="map-dialog-footer">
                <Button type="button" variant="secondary" disabled={busy} onClick={() => finish(null)}>
                    {t('mapCommunityImport.cancel')}
                </Button>
                <Button type="button" disabled={busy} onClick={() => void submit()}>
                    {t('mapCommunityImport.addToMyRundowns')}
                </Button>
            </DialogFooter>
        </>
    );
}
