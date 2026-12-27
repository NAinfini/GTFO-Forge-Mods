import {requestJson, ApiError} from '../../shared/api/api.ts';
import {getSession} from '../../shared/lib/session.ts';
import {queryClient} from '../../shared/lib/query-client.ts';
import {
    endpoints,
    loungePostClosePath,
    loungePostRenewPath,
    loungePostUpdatePath,
    loungePostWithdrawPath,
    loungePrefixPath,
    loungePostSchema,
    loungePostsResponseSchema,
    loungePrefixResultSchema,
    loungeProfileSchema,
    type LoungePost,
    type LoungePostInput,
    type LoungePostsResponse,
    type LoungePrefixResult,
    type LoungeRegion,
    type LoungeProfileUpdate,
    type LoungeReportRequest
} from '../../forge/api-contract.ts';
import {hasMessage, t} from '../../shared/i18n/i18n.ts';

/** A write needs the session's CSRF token; a signed-out reader cannot write at all. */
async function csrf(accountId?: string) {
    const session = await getSession(accountId !== undefined, {strict: true});
    if (!session) throw Error('SIGN_IN_REQUIRED');
    if (accountId !== undefined && session.user.id !== accountId) throw Error('STATE_CHANGED');
    return session.csrf;
}
async function post<T>(url: string, body: unknown, parse: (value: unknown) => T, init: RequestInit = {}, accountId?: string): Promise<T | null> {
    const token = await csrf(accountId);
    const result = await requestJson(
        url,
        {...init, method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': token}, body: JSON.stringify(body)},
        parse
    );
    if (accountId !== undefined) {
        // The server has committed. A changed or unreadable session only invalidates presentation state.
        const session = await getSession(true, {strict: true}).catch(() => null /* 会话读不出时按 null 处理：下面把它当作会话已变，只刷新界面数据 */);
        if (session?.user.id !== accountId || session.csrf !== token) {
            await Promise.allSettled([
                queryClient.invalidateQueries({queryKey: ['lounge']}),
                queryClient.invalidateQueries({queryKey: ['settings', 'lounge-profile']})
            ]);
            return null;
        }
    }
    return result;
}
const ok = (value: unknown) => {
    if (!value || typeof value !== 'object' || (value as {ok?: unknown}).ok !== true) throw Error('INVALID_RESPONSE');
    return true as const;
};

export const loungeApi = {
    profile: (signal?: AbortSignal) => requestJson(endpoints.loungeProfile, {signal}, loungeProfileSchema.parse),
    saveProfile: (update: LoungeProfileUpdate, accountId: string) => post(endpoints.loungeProfile, update, loungeProfileSchema.parse, {}, accountId),
    posts: (before?: string, region?: LoungeRegion | null, signal?: AbortSignal): Promise<LoungePostsResponse> => {
        const query = new URLSearchParams();
        if (before) query.set('before', before);
        if (region) query.set('region', region);
        return requestJson(endpoints.loungePosts + (query.size ? '?' + query : ''), {signal}, loungePostsResponseSchema.parse);
    },
    mine: (signal?: AbortSignal) => requestJson(endpoints.loungePostsMine, {signal}, value => (value === null ? null : loungePostSchema.parse(value))),
    createPost: (input: LoungePostInput, accountId: string) => post(endpoints.loungePosts, input, loungePostSchema.parse, {}, accountId),
    updatePost: (post_: LoungePost, input: LoungePostInput) =>
        post(loungePostUpdatePath(post_.id), {post: input, expectedUpdated: post_.updated}, loungePostSchema.parse),
    renewPost: (post_: LoungePost) => post(loungePostRenewPath(post_.id), {expectedUpdated: post_.updated}, loungePostSchema.parse),
    closePost: (post_: LoungePost) => post(loungePostClosePath(post_.id), {expectedUpdated: post_.updated}, ok),
    withdrawPost: (post_: LoungePost, reason: string) => post(loungePostWithdrawPath(post_.id), {expectedUpdated: post_.updated, reason}, ok),
    report: (postId: string, reason: string) =>
        post(endpoints.communityReports, {kind: 'lounge', targetId: postId, reason} satisfies LoungeReportRequest, value => value),
    prefix: (memberId: string, signal?: AbortSignal): Promise<LoungePrefixResult> =>
        requestJson(loungePrefixPath(memberId), {signal}, loungePrefixResultSchema.parse),
    setPrefix: (target: LoungePrefixResult, prefix: string, reason: string, accountId: string) =>
        post(loungePrefixPath(target.id), {prefix, reason, expectedVersion: target.version}, loungePrefixResultSchema.parse, {}, accountId)
};

/** Reader-facing text for a failed lounge request: the lounge's own message for its code, else the site's. */
export function loungeFailure(error: unknown) {
    const code = error instanceof ApiError ? error.code : error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : null;
    if (code && hasMessage('lounge.error.' + code)) return t('lounge.error.' + code);
    if (error instanceof ApiError) return error.message;
    return t('lounge.error.generic');
}
