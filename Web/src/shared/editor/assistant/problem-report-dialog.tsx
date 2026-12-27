import * as React from 'react';
import {t} from '../../i18n/i18n.ts';
import {DialogShellBody, openDialogShell} from '../dialog-shell.tsx';
import {sendProblemReport} from '../../api/problem-reports.ts';
import {errorMessage} from '../../../forge/json.ts';
import type {ProblemReport} from '../../../forge/api-contract.ts';
import {notify} from '../../ui/toast.tsx';

// The window of a problem report site_report prepared (contract §3.7): the author reads everything that would be sent and presses Send, or
// closes it. This window is the only caller of sendProblemReport; no page command may call it (Tools/Forge/check-page-commands.ts).

function ProblemReportBody({report, finish}: {report: ProblemReport; finish: (sent: string | null) => void}) {
    const [busy, setBusy] = React.useState(false),
        [problem, setProblem] = React.useState<string | null>(null);
    const send = () => {
        if (busy) return;
        setBusy(true);
        setProblem(null);
        sendProblemReport(report).then(
            ({id}) => {
                notify(t('assistant.report.sent'), {type: 'success'});
                finish(id);
            },
            error => {
                const code = (error as {code?: unknown}).code;
                setProblem(code === 'SIGN_IN_REQUIRED' ? t('assistant.report.signIn') : t('assistant.report.failed', {reason: errorMessage(error)}));
                setBusy(false);
            }
        );
    };
    const rows: [string, string][] = [
        [t('assistant.report.summary'), report.summary],
        [t('assistant.report.expected'), report.expected],
        [t('assistant.report.actual'), report.actual]
    ];
    return (
        <DialogShellBody
            title={t('assistant.report.title')}
            description={t('assistant.report.description')}
            primary={{label: t('assistant.report.send'), onClick: send, disabled: busy, data: {'data-action': 'problem-report-send'}}}
            note={
                problem && (
                    <span className="text-danger-ink" role="alert">
                        {problem}
                    </span>
                )
            }
        >
            <div className="grid min-w-0 gap-3" data-problem-report="">
                {rows.map(([label, value]) =>
                    value ? (
                        <div key={label} className="grid gap-0.5">
                            <span className="text-ui-sm text-fg-3">{label}</span>
                            <span className="text-ui whitespace-pre-wrap text-fg-1">{value}</span>
                        </div>
                    ) : null
                )}
                {report.steps.length > 0 && (
                    <div className="grid gap-0.5">
                        <span className="text-ui-sm text-fg-3">{t('assistant.report.steps')}</span>
                        <ol className="m-0 grid gap-0.5 pl-5 text-ui text-fg-1">
                            {report.steps.map((step, index) => (
                                <li key={index}>{step}</li>
                            ))}
                        </ol>
                    </div>
                )}
                <div className="grid gap-0.5">
                    <span className="text-ui-sm text-fg-3">{t('assistant.report.everything')}</span>
                    <pre
                        className="m-0 max-h-80 overflow-auto rounded-control border border-line bg-panel p-2 text-ui-sm whitespace-pre-wrap break-all text-fg-2"
                        data-problem-report-json=""
                    >
                        {JSON.stringify(report, null, 2)}
                    </pre>
                </div>
            </div>
        </DialogShellBody>
    );
}

/** Opens the report's window; a report is sent only when the author presses Send there. A second report prepared while one is open enters
 *  the same window (the dialog host's rule); the earlier one shows again when it closes. */
export function showProblemReport(report: ProblemReport): void {
    void openDialogShell<string>(new AbortController().signal, finish => <ProblemReportBody report={report} finish={finish} />, {size: 'lg'});
}
