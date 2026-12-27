import {requestJson} from './api.ts';
import {endpoints, type ProblemReport} from '../../forge/api-contract.ts';
import {getSession} from '../lib/session.ts';

/** Sends a problem report the author has read and confirmed in its window (problem-report-dialog.tsx). Only that window calls this: no page
 *  command may (Tools/Forge/check-page-commands.ts), so an AI can prepare a report but never send one. */
export async function sendProblemReport(report: ProblemReport): Promise<{id: string}> {
    const session = await getSession(true);
    if (!session) throw Object.assign(Error('SIGN_IN_REQUIRED'), {code: 'SIGN_IN_REQUIRED'});
    return (await requestJson(endpoints.problemReports, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf},
        body: JSON.stringify(report)
    })) as {id: string};
}
