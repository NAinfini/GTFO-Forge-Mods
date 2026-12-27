import * as React from 'react';
import {t} from '../i18n/i18n.ts';
import {InlineNotice} from '../ui/inline-notice.tsx';
import {ProblemList, type EditorProblem, type ProblemField} from './problems.tsx';
import {Button} from '../ui/button.tsx';
import {SelectField} from '../ui/select.tsx';
import {desktopHost, type ReloadOutcome, type ReloadProfile, type ReloadRejection} from '../desktop-host.ts';

// 本地地图工坊装进档案后开着的游戏的回答（FORGE-FRAMEWORK §3.2 I-RELOAD「工坊与游戏的交接」）：已换代、被拒（原因）或没有游戏可问。
// 游戏读包时拒收的每一行（与离线准入同一种行：层、文件、路径、代码、原因）成为一条问题；知道这些行出自哪里的编辑器把它指到节点上。

/** 编辑器把游戏拒收的行指到自己的对象上：返回字段地址，指不到时返回 undefined（问题仍列出，只是不能定位）。 */
export type ReloadRejectionLocator = (row: ReloadRejection) => ProblemField | undefined;

const knownCodes = new Set([
    'reload-lobby-not-clean',
    'reload-participant-unsupported',
    'reload-authoring-required',
    'reload-content-stopped',
    'reload-package-mismatch',
    'reload-request-unreadable',
    'reload-leave-failed'
]);
const lobbyReasons = new Set(['not-host', 'not-in-lobby', 'floor-not-empty', 'other-player-in-lobby', 'runtime-busy']);

/** 游戏拒收的行成为问题；定位器给了字段地址的可以点过去。 */
export function reloadProblems(outcome: ReloadOutcome, locate?: ReloadRejectionLocator): EditorProblem[] {
    if (outcome.state === 'no-game') return [];
    return outcome.packages.flatMap(pkg =>
        pkg.rejections.map((row, index): EditorProblem => {
            const field = locate?.(row);
            return {
                id: 'reload:' + pkg.package + ':' + index,
                severity: 'blocker',
                message: t('editorShell.reload.rejected', {code: row.code, detail: row.detail}),
                where: row.document || row.path,
                ...(field ? {field} : {}),
                diagnostics: [{source: 'native', detail: row.layer + ' ' + row.path}]
            };
        })
    );
}

function refusalText(outcome: Extract<ReloadOutcome, {state: 'refused'}>): string {
    const reason = knownCodes.has(outcome.code) ? t('editorShell.reload.code.' + outcome.code) : t('editorShell.reload.code.other', {code: outcome.code});
    if (outcome.code === 'reload-lobby-not-clean' && lobbyReasons.has(outcome.detail)) return reason + ' ' + t('editorShell.reload.lobby.' + outcome.detail);
    return reason;
}

function rejoinText(rejoin: {state: string; level: string; detail: string}): string | null {
    if (rejoin.state === 'started' || rejoin.state === 'in-level') return t('editorShell.reload.rejoinStarted', {level: rejoin.level});
    if (rejoin.state === 'skipped-not-in-level') return t('editorShell.reload.rejoinSkipped');
    if (rejoin.state === 'no-level') return t('editorShell.reload.rejoinNoLevel');
    if (rejoin.state === 'failed' || rejoin.state === 'not-started') return t('editorShell.reload.rejoinFailed', {detail: rejoin.detail});
    return null;
}

export function ReloadProfileField({
    ui,
    version,
    exported,
    nativeOnly
}: {
    ui: {profile: string | null};
    version: string | null;
    exported: boolean;
    nativeOnly: boolean;
}) {
    const [state, setState] = React.useState<{profile: string | null; profiles: ReloadProfile[]} | null>(null);
    const [failure, setFailure] = React.useState<string | null>(null);
    const host = desktopHost();
    React.useEffect(() => {
        if (!host) return;
        let live = true;
        host.reloadProfiles().then(
            value => {
                if (!live) return;
                ui.profile ??= value.profile ?? value.profiles[0]?.path ?? null;
                setState(value);
            },
            error => live && setFailure(error instanceof Error ? error.message : String(error))
        );
        return () => {
            live = false;
        };
    }, [host]);
    if (!host) return <InlineNotice tone="info" title={t('mapPackageUi.reloadWorkshopOnly')} />;
    if (failure) return <InlineNotice tone="danger" title={failure} />;
    if (!state) return null;
    const chosen = state.profiles.find(row => row.path === ui.profile);
    const openSettings = (
        <Button variant="outline" size="sm" className="justify-self-start" onClick={() => void host.openSettings()}>
            {t('mapPackageUi.reloadOpenSettings')}
        </Button>
    );
    return (
        <div className="grid min-w-0 gap-2" data-reload-profile={ui.profile ?? ''}>
            {state.profiles.length === 0 ? (
                <>
                    <InlineNotice tone="danger" title={t('mapPackageUi.reloadProfileNone')} />
                    {openSettings}
                </>
            ) : (
                <>
                    <SelectField
                        label={t('mapPackageUi.reloadProfile')}
                        value={ui.profile ?? ''}
                        items={state.profiles.map(row => ({value: row.path, label: row.name, description: row.path}))}
                        onValueChange={path => {
                            ui.profile = path;
                            setState({...state});
                        }}
                    />
                    <InlineNotice
                        tone="info"
                        title={t(
                            nativeOnly
                                ? 'mapPackageUi.nativeInstallRestart'
                                : chosen?.running
                                  ? 'mapPackageUi.reloadGameRunning'
                                  : 'mapPackageUi.reloadGameNotRunning'
                        )}
                        description={version ? t(exported ? 'mapPackageUi.reloadVersionInfo' : 'mapPackageUi.reloadVersionNone', {version}) : undefined}
                    />
                    {!chosen && openSettings}
                </>
            )}
        </div>
    );
}

/** 完成页的「游戏内换代」一节。 */
export function ExportReload({
    reload,
    problems,
    onLocate
}: {
    reload: ReloadOutcome;
    problems: readonly EditorProblem[];
    onLocate: (problem: EditorProblem) => void;
}) {
    const rejoin = reload.state === 'committed' ? rejoinText(reload.rejoin) : null;
    return (
        <section className="grid min-w-0 gap-2" data-export-reload={reload.state}>
            <h4 className="m-0 text-ui font-semibold text-fg-1">{t('editorShell.reload.title')}</h4>
            {reload.state === 'committed' ? (
                <InlineNotice tone="ok" title={t('editorShell.reload.committed', {generation: reload.generation})} description={rejoin ?? undefined} />
            ) : reload.state === 'refused' ? (
                <InlineNotice
                    tone="danger"
                    title={t('editorShell.reload.refused')}
                    description={
                        <>
                            {refusalText(reload)}
                            {reload.detail && !lobbyReasons.has(reload.detail) && (
                                <span className="mt-1 block font-mono text-ui-sm [overflow-wrap:anywhere]">
                                    {(reload.participant ? reload.participant + ': ' : '') + reload.detail}
                                </span>
                            )}
                        </>
                    }
                />
            ) : (
                <InlineNotice tone="info" title={t('editorShell.reload.noGame.' + reload.reason, {detail: reload.detail})} />
            )}
            {problems.length > 0 && (
                <>
                    <h5 className="m-0 text-ui-sm font-semibold text-fg-1">{t('editorShell.reload.problems')}</h5>
                    <ProblemList problems={problems} onLocate={onLocate} />
                </>
            )}
        </section>
    );
}
