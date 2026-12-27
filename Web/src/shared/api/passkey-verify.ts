import {requestJson} from './api.ts';
import {endpoints} from '../../forge/api-contract.ts';
import {getSession} from '../lib/session.ts';
import {confirm} from '../ui/alert-dialog.tsx';
import {t} from '../i18n/i18n.ts';
import {readAuthenticationOptions, readPasskeyResult} from './passkey-options.ts';

let prompt: Promise<boolean> | undefined;
/** 管理改动被服务端以 VERIFY_REQUIRED 拒绝时，请读者用通行密钥验证一次（S4）。读者点“验证”才开始
 *  WebAuthn 流程；验证失败时原因留在对话框里，可以重试或取消。服务端记下验证后返回 true，取消返回 false。
 *  同时被拒的几个请求共用一次询问。 */
export function verifyWithPasskey(): Promise<boolean> {
    return (prompt ??= confirm({
        title: t('account.verifyPromptTitle'),
        message: t('account.verifyPromptMessage'),
        confirmLabel: t('account.verifyPasskey'),
        onConfirm: async () => {
            const session = await getSession(true);
            if (!session) throw Error(t('request.signin'));
            const post = <T>(suffix: string, data: unknown, parse: (value: unknown) => T) =>
                requestJson(
                    endpoints.passkeys + '/authenticate/' + suffix,
                    {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf}, body: JSON.stringify(data)},
                    parse
                );
            const {startAuthentication} = await import('@simplewebauthn/browser');
            await post('verify', await startAuthentication({optionsJSON: await post('options', {}, readAuthenticationOptions)}), readPasskeyResult);
        }
    }).finally(() => {
        prompt = undefined;
    }));
}
