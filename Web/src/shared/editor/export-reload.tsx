import {t} from '../i18n/i18n.ts';
import {InlineNotice} from '../ui/inline-notice.tsx';
import {ProblemList, type EditorProblem, type ProblemField} from './problems.tsx';
import {Button} from '../ui/button.tsx';
import type {ExportReceipt} from './export-receipt.ts';
import {isLobbyReason, refusalText, rejoinText} from './reload-text.ts';
import {errorMessage} from '../../forge/json.ts';
import type {ReloadOutcome, ReloadRejection} from '../desktop-host.ts';
import {chosenProfile, GameProfileSelect, useWorkshopState} from './workshop-state.tsx';

// 本地地图工坊装进档案后开着的游戏的回答（FORGE-FRAMEWORK §3.2 I-RELOAD「工坊与游戏的交接」）：已换上、被拒（原因）或没有游戏可问。
// 游戏读包时拒收的每一行（与离线准入同一种行：层、文件、路径、代码、原因）成为一条问题；知道这些行出自哪里的编辑器把它指到节点上。

/** 编辑器把游戏拒收的行指到自己的对象上：返回字段地址，指不到时返回 undefined（问题仍列出，只是不能定位）。 */
export type ReloadRejectionLocator = (row: ReloadRejection) => ProblemField | undefined;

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

/** 顶栏「装进游戏」装完后通知里的一句话；`detail` 是要点开看的内容（游戏拒收了哪几行）。 */
export function installNotice(receipt: ExportReceipt): {type: 'success' | 'warning' | 'error'; title: string; message: string; detail: boolean} {
    const {reload} = receipt,
        title = t('editorShell.exportDone.reload');
    // 装进档案时另外要说的（自带的 Forge 包、重启后载入），第一行是包名和档案，不重复。
    const notes = receipt.files.slice(1);
    if (reload?.state === 'refused')
        return {type: 'error', title: t('editorShell.reload.refused'), message: [refusalText(reload), ...notes].join('\n'), detail: true};
    const refusedRows = reload?.state === 'committed' && reload.packages.some(pkg => pkg.rejections.length > 0);
    const answer = !reload
        ? undefined
        : reload.state === 'committed'
          ? refusedRows
              ? t('editorShell.reload.problems')
              : (rejoinText(reload.rejoin) ?? t('editorShell.reload.committed'))
          : t('editorShell.reload.noGame.' + reload.reason, {detail: reload.detail});
    return {
        type: refusedRows ? 'warning' : 'success',
        title,
        message: [answer, ...notes].filter(Boolean).join('\n') || receipt.files.join('\n'),
        detail: refusedRows
    };
}

/** 导出窗口里的游戏档案：就是设置里选中的那一个，在这里换等于在设置里换。 */
export function ReloadProfileField({version, exported, nativeOnly}: {version: string | null; exported: boolean; nativeOnly: boolean}) {
    const {state, error} = useWorkshopState();
    if (error) return <InlineNotice tone="danger" title={errorMessage(error)} />;
    if (!state) return null;
    const chosen = chosenProfile(state);
    const info = nativeOnly ? 'mapPackageUi.nativeInstallRestart' : chosen?.running ? 'mapPackageUi.reloadGameRunning' : 'mapPackageUi.reloadGameNotRunning';
    return (
        <div className="grid min-w-0 gap-2" data-reload-profile={chosen?.path ?? ''}>
            {state.profiles.length === 0 ? (
                <InlineNotice tone="danger" title={t('mapPackageUi.reloadProfileNone')} />
            ) : (
                <GameProfileSelect state={state} label={t('mapPackageUi.reloadProfile')} empty={t('mapPackageUi.reloadProfileChoose')} />
            )}
            {chosen ? (
                <InlineNotice
                    tone="info"
                    title={t(info)}
                    description={version ? t(exported ? 'mapPackageUi.reloadVersionInfo' : 'mapPackageUi.reloadVersionNone', {version}) : undefined}
                />
            ) : (
                <Button variant="outline" size="sm" className="justify-self-start" nativeButton={false} render={<a href="/settings#settings-profile" />}>
                    {t('mapPackageUi.reloadOpenSettings')}
                </Button>
            )}
        </div>
    );
}

/** 游戏怎么处理这次装进档案的内容：导出完成页与「装进游戏」的详情共用。 */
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
                <InlineNotice tone="ok" title={t('editorShell.reload.committed')} description={rejoin ?? undefined} />
            ) : reload.state === 'refused' ? (
                <InlineNotice
                    tone="danger"
                    title={t('editorShell.reload.refused')}
                    description={
                        <>
                            {refusalText(reload)}
                            {reload.detail && !isLobbyReason(reload.detail) && (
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
