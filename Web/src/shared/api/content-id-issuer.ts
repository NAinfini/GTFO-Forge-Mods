import {ApiError, requestJson} from './api.ts';
import {apiPath} from '../../forge/api-contract.ts';
import {getSession} from '../lib/session.ts';
import {isRecord} from '../../forge/json.ts';
import {contentIdBatchLimit, isSiteContentId, loadVanillaContentIds, processContentIdIssuer, type ContentIdIssuer} from '../../forge/content-ids.ts';
import {getCurrentDataResourceLoader} from '../../forge/lib/data-resource.ts';

let localIssuer: Promise<ContentIdIssuer> | undefined,
    toldLocal = false;
const standInCode = 'content-id-local-stand-in',
    toldStandIn = new Set<string>();
/** Signed out or offline, an export takes numbers from this machine's local band (I-PACK) and keeps the ones the work
 *  document holds, site numbers included; publishing goes through the site, which issues the real numbers, and the work
 *  keeps those from then on. */
async function issueLocally(rows: Parameters<ContentIdIssuer['issue']>[0], known: Parameters<ContentIdIssuer['issue']>[1], why: string) {
    if (!toldLocal) console.info(`content-ids: ${why}; this export numbers its new content from the local band until the work is published`);
    toldLocal = true;
    localIssuer ??= loadVanillaContentIds(getCurrentDataResourceLoader())
        .then(vanilla => processContentIdIssuer('local', vanilla))
        .catch(error => {
            localIssuer = undefined;
            throw error;
        });
    const numbers = await (await localIssuer).issue(rows, known);
    // The site's number for an id is not derivable offline (it is the first free number at issue time). A work that already
    // holds site numbers but none for one of these ids (a ledger written before every row was kept, or a row added since)
    // gets a local stand-in here; one signed-in export stores the site's number and every later offline export keeps it.
    const site = Object.values(known ?? {}).some(isSiteContentId);
    const standIns = rows.filter(
        (row, index) => !toldStandIn.has(row.id) && (known?.[row.id] === undefined ? site : isSiteContentId(known[row.id]!) && numbers[index] !== known[row.id])
    );
    if (standIns.length) {
        for (const row of standIns) toldStandIn.add(row.id);
        console.warn(
            `${standInCode}: the work holds site numbers but these ids take a local stand-in until one signed-in export or publish: ` +
                standIns.map(row => `${row.id} (${row.type || 'content'}) -> ${numbers[rows.indexOf(row)]}`).join(', ')
        );
    }
    return numbers;
}

/** The site gave no answer: the request never arrived, or a gateway (the local map workshop's own forwarder included) says so for it. */
const unreachable = (error: unknown) => !(error instanceof ApiError) || [502, 503, 504].includes(error.status);

/** The site registers every stable id once and answers the same number for it from then on (合同 §4.5 Q2). */
export const serverContentIdIssuer: ContentIdIssuer = {
    async issue(rows, known) {
        let session;
        try {
            session = await getSession(false, {strict: true});
        } catch (error) {
            // An answer from the site is its verdict; only an unreachable site falls back to the local band.
            if (!unreachable(error)) throw error;
            return issueLocally(rows, known, 'the site is unreachable');
        }
        if (!session?.user) return issueLocally(rows, known, 'not signed in');
        const numbers: number[] = [];
        try {
            for (let start = 0; start < rows.length; start += contentIdBatchLimit) {
                const batch = rows.slice(start, start + contentIdBatchLimit);
                const issued = await requestJson(
                    apiPath('community/content-ids'),
                    {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf}, body: JSON.stringify({rows: batch})},
                    value => {
                        if (!isRecord(value) || !Array.isArray(value.ids) || value.ids.length !== batch.length || value.ids.some(id => typeof id !== 'number'))
                            throw Error('Invalid content id response');
                        return value.ids as number[];
                    }
                );
                numbers.push(...issued);
            }
        } catch (error) {
            if (!unreachable(error)) throw error;
            return issueLocally(rows, known, 'the site became unreachable while issuing content ids');
        }
        return numbers;
    }
};
