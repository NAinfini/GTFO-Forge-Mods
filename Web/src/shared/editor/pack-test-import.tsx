import * as React from 'react';
import {CircleCheck, CircleX, FileUp, FlaskConical, Terminal} from 'lucide-react';
import type {ConsoleRun, ConsoleRunRow} from '../../forge/console-run.ts';
import {importConsoleRun, writeStoredRun, storedRunVerdict, type RunFiles} from '../storage/pack-test-results.ts';
import {t} from '../i18n/i18n.ts';
import {useLanguage} from '../i18n/use-language.ts';
import {Button} from '../ui/button.tsx';
import {InlineNotice} from '../ui/inline-notice.tsx';
import {SectionHeader, StatTile, ToneBadge} from '../visual/pieces.tsx';
import {DialogShell} from './dialog-shell.tsx';
import {errorMessage} from '../../forge/json.ts';

// 脚本结果页：作者用开发模组的指令台跑完一份 .test 脚本，把得到的 run.json（或整个结果文件夹的 zip）选进来。
// 逐行列出脚本里每一行的内容、实际读到的值和要求；展开一行能看到它的日志和截图。结果只存在这台浏览器里，每个包的每个版本只留最近一次。

interface Shown {
    fileName: string;
    run: ConsoleRun;
    files: RunFiles;
    saved: 'saved' | 'none' | 'failed';
}

/** 顶栏「⋯」里的「导入脚本结果」。 */
export function PackTestImportDialog({open, onOpenChange}: {open: boolean; onOpenChange: (open: boolean) => void}) {
    return (
        open && (
            <DialogShell
                open
                onOpenChange={onOpenChange}
                title={t('editorShell.testImport')}
                size="xl"
                hideCancel
                primary={{label: t('editorShell.exportFinish'), onClick: () => onOpenChange(false)}}
            >
                <PackTestImport />
            </DialogShell>
        )
    );
}

function PackTestImport() {
    useLanguage();
    const input = React.useRef<HTMLInputElement>(null);
    const [busy, setBusy] = React.useState(false),
        [failure, setFailure] = React.useState<string | null>(null),
        [shown, setShown] = React.useState<Shown | null>(null);
    async function choose(file: File | undefined) {
        if (!file) return;
        setBusy(true);
        setFailure(null);
        try {
            const read = await importConsoleRun(file);
            if (!read.ok) {
                setFailure(t('packTest.run.refused.' + read.reason));
                return;
            }
            let saved: Shown['saved'] = 'none';
            if (read.run.packages.length)
                saved = await writeStoredRun(read.run, read.files).then(
                    () => 'saved',
                    () => 'failed'
                );
            setShown({fileName: file.name, run: read.run, files: read.files, saved});
        } catch (error) {
            setFailure(errorMessage(error));
        } finally {
            setBusy(false);
        }
    }
    return (
        <section data-pack-test-import="" aria-busy={busy} className="grid min-w-0 gap-3">
            <SectionHeader level={3} icon={FlaskConical} tone="info" title={t('packTest.run.title')} help={t('packTest.run.help')} />
            <div className="flex flex-wrap items-center gap-2">
                <Button data-action="import-pack-test" variant="secondary" size="sm" disabled={busy} onClick={() => input.current?.click()}>
                    <FileUp />
                    {t('editorShell.testImport')}
                </Button>
                <input
                    ref={input}
                    hidden
                    type="file"
                    accept=".json,.zip"
                    aria-label={t('editorShell.testImport')}
                    data-pack-test-files=""
                    onChange={event => {
                        const file = event.currentTarget.files?.[0];
                        void choose(file).finally(() => {
                            if (input.current) input.current.value = '';
                        });
                    }}
                />
            </div>
            <p className="m-0 text-ui-sm text-fg-3">{t('packTest.run.localOnly')}</p>
            {busy && (
                <p role="status" aria-live="polite" className="m-0 text-ui-sm text-fg-3">
                    {t('packTest.run.reading')}
                </p>
            )}
            {failure && <InlineNotice tone="danger" title={failure} />}
            {shown && <RunResult shown={shown} />}
        </section>
    );
}

function RunResult({shown: {fileName, run, files, saved}}: {shown: Shown}) {
    const verdict = storedRunVerdict(run);
    return (
        <div className="grid min-w-0 gap-3" data-pack-test-shown={fileName} data-pack-test-verdict={verdict}>
            {saved === 'saved' && <InlineNotice tone="ok" title={t('packTest.run.saved')} />}
            {saved === 'none' && <InlineNotice tone="warn" title={t('packTest.run.notSaved')} />}
            {saved === 'failed' && <InlineNotice tone="warn" title={t('packTest.run.saveFailed')} />}
            <p className="m-0 flex flex-wrap items-center gap-2 text-ui text-fg-1">
                <ToneBadge tone={verdict === 'pass' ? 'ok' : verdict === 'fail' ? 'danger' : 'neutral'}>{t('packTest.run.verdict.' + verdict)}</ToneBadge>
                {t('packTest.run.summary', {
                    commands: run.summary.commands,
                    expects: run.summary.expects,
                    passed: run.summary.passed,
                    failed: run.summary.failed
                })}
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <StatTile compact icon={Terminal} tone="info" label={t('packTest.run.commands')} value={run.summary.commands} data-pack-test-count="commands" />
                <StatTile
                    compact
                    icon={FlaskConical}
                    tone="info"
                    label={t('packTest.run.expects')}
                    value={run.summary.expects}
                    data-pack-test-count="expects"
                />
                <StatTile compact icon={CircleCheck} tone="ok" label={t('packTest.run.passed')} value={run.summary.passed} data-pack-test-count="pass" />
                <StatTile compact icon={CircleX} tone="danger" label={t('packTest.run.failed')} value={run.summary.failed} data-pack-test-count="fail" />
            </div>
            <p className="m-0 text-ui-sm text-fg-3 [overflow-wrap:anywhere]">
                {t('packTest.run.script', {path: run.script.path || fileName, lines: run.script.lines})}
                {run.packages.length > 0 && ' · ' + t('packTest.run.packages', {list: run.packages.map(pack => pack.id + ' ' + pack.version).join('，')})}
            </p>
            <div className="min-w-0 overflow-x-auto">
                <table className="w-full border-collapse text-ui-sm" data-pack-test-rows="">
                    <thead>
                        <tr>
                            {['line', 'text', 'result', 'actual', 'expected'].map(column => (
                                <th key={column} className="whitespace-nowrap px-2 py-1.5 text-left text-label font-medium text-fg-3">
                                    {t('packTest.run.column.' + column)}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {run.rows.map(row => (
                            <RunRow key={row.line} row={row} files={files} />
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

const td = 'px-2 py-1.5 align-top [overflow-wrap:anywhere]';

function RunRow({row, files}: {row: ConsoleRunRow; files: RunFiles}) {
    const log = files.logs[row.log],
        shot = files.shots[row.screenshot.split(/[\\/]/).pop() ?? ''];
    const more = !!(row.detail || log || shot);
    return (
        <tr data-pack-test-row={row.line} data-ok={row.ok} className="border-t border-line">
            <td className={td + ' tabular-nums text-fg-3'}>{row.line}</td>
            <td className={td}>
                <code>{row.text}</code>
                {more && (
                    <details className="pt-1 text-fg-2">
                        <summary className="cursor-pointer text-fg-3">{t('packTest.run.more')}</summary>
                        {row.detail && <p className="m-0 pt-1">{row.detail}</p>}
                        {log && <pre className="m-0 max-h-60 overflow-auto whitespace-pre-wrap pt-1 [overflow-wrap:anywhere]">{log}</pre>}
                        {shot && <Shot blob={shot} />}
                    </details>
                )}
            </td>
            <td className={td}>
                <ToneBadge tone={row.ok ? 'ok' : 'danger'}>{t(row.ok ? 'packTest.run.pass' : 'packTest.run.fail')}</ToneBadge>
            </td>
            <td className={td}>{row.actual}</td>
            <td className={td}>{row.expected}</td>
        </tr>
    );
}

function Shot({blob}: {blob: Blob}) {
    const [url, setUrl] = React.useState<string>();
    React.useEffect(() => {
        const next = URL.createObjectURL(blob);
        setUrl(next);
        return () => URL.revokeObjectURL(next);
    }, [blob]);
    return url ? <img src={url} alt={t('packTest.run.screenshot')} className="mt-1 max-h-60 max-w-full" /> : null;
}
