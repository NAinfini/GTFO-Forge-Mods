import {t} from '../i18n/i18n.ts';

// 游戏对「装进游戏」的回答写成一句话：装完的通知、导出的详情和设置页的「上次换上」都用这里的，不各写一份。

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
/** `detail` 是大厅的原因代码，那一句说的就是它，不再原样列出。 */
export const isLobbyReason = (detail: string) => lobbyReasons.has(detail);

/** 游戏为什么没换。 */
export function refusalText({code, detail}: {code: string; detail: string}): string {
    if (code === 'reload-lobby-not-clean' && lobbyReasons.has(detail)) return t('editorShell.reload.lobby.' + detail);
    return knownCodes.has(code) ? t('editorShell.reload.code.' + code) : t('editorShell.reload.code.other', {code});
}

/** 换上之后有没有回到关卡。 */
export function rejoinText(rejoin: {state: string; level: string; detail: string}): string | null {
    if (rejoin.state === 'in-level') return t('editorShell.reload.rejoinDone', {level: rejoin.level});
    if (rejoin.state === 'started') return t('editorShell.reload.rejoinStarted', {level: rejoin.level});
    if (rejoin.state === 'skipped-not-in-level') return t('editorShell.reload.rejoinSkipped');
    if (rejoin.state === 'no-level') return t('editorShell.reload.rejoinNoLevel');
    if (rejoin.state === 'failed' || rejoin.state === 'not-started') return t('editorShell.reload.rejoinFailed', {detail: rejoin.detail});
    return null;
}
