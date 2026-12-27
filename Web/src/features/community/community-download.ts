import type {QueryClient} from '@tanstack/react-query';
import {communityContentPackageDownloadPath} from '../../forge/api-contract.ts';
import {downloadFile} from '../../shared/lib/model-downloads.ts';
import {communityKeys, shareDetailsQuery} from './community-api.ts';

/** Downloads a published work to this computer: a model into the player's own models (as its backup file), any other work as its content package
 *  when it has one, else as its document. The preview's download button and download are this one. Throws on failure. */
export async function downloadCommunityWork(client: QueryClient, item: {id: string; kind: string}): Promise<void> {
    if (item.kind === 'model') {
        const library = await import('../../shared/storage/project-library.ts'),
            project = await library.communityProject(item.id, 'model', undefined, true);
        await library.downloadModelBackup(project);
    } else {
        const pack = (await client.fetchQuery(shareDetailsQuery(item.id))).package;
        if (pack)
            await downloadFile(communityContentPackageDownloadPath(pack.record) + '&download=1', pack.record.package + '-' + pack.record.version + '.zip');
        else await downloadFile('/api/v1/community/shares/' + item.id + '/download?download=1', item.id + '.json');
    }
    await client.invalidateQueries({queryKey: communityKeys.all});
}
