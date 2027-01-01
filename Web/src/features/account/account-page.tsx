import {useState} from 'react';
import {useQuery, useQueryClient} from '@tanstack/react-query';
import {siteConfigQuery, sessionQuery, useSession} from '../../shared/api/queries.ts';
import {Link, useSearch} from '@tanstack/react-router';
import {
    Armchair,
    ArrowRight,
    ChevronRight,
    CircleUserRound,
    Clock,
    Download,
    FolderOpen,
    KeyRound,
    LoaderCircle,
    LogIn,
    LogOut,
    RefreshCw,
    Shapes,
    ShieldCheck,
    Trash2,
    UserPen,
    type LucideIcon
} from 'lucide-react';
import {DiscordMark, SteamMark, discordBlurple} from '../../shared/ui/brand-marks.tsx';
import {requestJson, ApiError} from '../../shared/api/api.ts';
import {endpoints, type SessionResponse, type SiteConfig, loginIdentitiesSchema, type LoginIdentity, type LoginProvider} from '../../forge/api-contract.ts';
import {isRecord} from '../../forge/json.ts';
import {
    classifyPasskeyError,
    readAuthenticationOptions,
    readPasskeyResult,
    readRegistrationOptions,
    type PasskeyProblem
} from '../../shared/api/passkey-options.ts';
import {signOut} from '../../shared/lib/session.ts';
import {downloadBlob} from '../../shared/lib/download-blob.ts';
import {cn} from '../../shared/lib/utils.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {Button} from '../../shared/ui/button.tsx';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {Skeleton} from '../../shared/ui/skeleton.tsx';
import {ScrollArea} from '../../shared/ui/scroll-area.tsx';
import {SettingsSection} from '../settings/settings-section.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {confirm as confirmAction} from '../../shared/ui/alert-dialog.tsx';
import {Backdrop, IconTile, ToneBadge} from '../../shared/visual/pieces.tsx';
import {contentLooks, statusLooks} from '../../shared/visual/kinds.ts';
import type {Tone} from '../../shared/visual/tone.ts';
import {editorsHere} from '../../shared/desktop-host.ts';

const tr = (key: string, params?: Record<string, unknown>) => t('account.' + key, params);
const providerName = (provider?: string) => (provider === 'steam' ? 'Steam' : 'Discord');
const loginProblem = (issue?: string, provider?: string) =>
    issue === 'IDENTITY_ALREADY_LINKED'
        ? tr('identityTaken', {provider: providerName(provider)})
        : issue === 'OWNER_ACCOUNT_CONFLICT'
          ? tr('ownerIdentityTaken')
          : issue === 'PROVIDER_ALREADY_LINKED'
            ? tr('providerAlreadyLinked')
            : tr('failed');
const providers = ['steam', 'discord'] as const;
const providerAvailable = (config: SiteConfig, provider: LoginProvider) => (provider === 'steam' ? config.steamLogin : config.discordLogin);
const identitiesQuery = (userId: string) => ({
    queryKey: ['login-identities', userId],
    queryFn: () => requestJson(endpoints.identities, undefined, loginIdentitiesSchema.parse)
});

/** 登录方式的官方标志（simple-icons 原样路径）。`ink`：Steam 跟随文字色、Discord 官方 Blurple；`white`：放在品牌底上；
 *  `muted`：暂未开放。尺寸由调用处写 size-*：按钮对没写 size-* 的 svg 一律压到 16px。 */
function ProviderMark({provider, look = 'ink', className}: {provider: LoginProvider; look?: 'ink' | 'white' | 'muted'; className?: string}) {
    const props = {'aria-hidden': true, className: cn('shrink-0', look === 'muted' && 'text-fg-4', className)} as const;
    return provider === 'steam' ? (
        <SteamMark {...props} fill={look === 'white' ? '#FFFFFF' : 'currentColor'} />
    ) : (
        <DiscordMark {...props} fill={look === 'white' ? '#FFFFFF' : look === 'ink' ? discordBlurple : 'currentColor'} />
    );
}

// 品牌底色是两家平台自己的颜色，不是站内含义色：Steam 取它客户端的深蓝灰渐变（暗色主题下也和面板拉得开），
// Discord 取官方 Blurple #5865F2（白字 4.6:1）。只用在登录按钮和登录方式的标志方块上。
const brandFill: Record<LoginProvider, string> = {
    steam: 'bg-[linear-gradient(135deg,#1B2838,#2A475E)] text-white ring-1 ring-inset ring-white/10',
    discord: 'bg-[#5865F2] text-white'
};

/** 一种登录方式的大按钮。服务端没开这一种时按钮仍在原处、不可按，并直接写「暂未开放」。 */
function ProviderButton({
    provider,
    available,
    busy,
    pending,
    onClick
}: {
    provider: LoginProvider;
    available: boolean;
    busy: boolean;
    pending: boolean;
    onClick: () => void;
}) {
    // 窄屏下名字和「暂未开放」挤不下时名字换行，不截成省略号。
    const base =
        'flex min-h-12 w-full min-w-0 items-center gap-3 rounded-control px-4 py-2 text-ui leading-tight font-semibold outline-none transition-[filter,background-color] duration-(--ui-dur-fast) ease-standard focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-accent pointer-coarse:min-h-13';
    if (!available)
        return (
            <button
                type="button"
                disabled
                data-action={provider + '-login'}
                className={cn(base, 'cursor-not-allowed border border-dashed border-line-strong bg-transparent text-fg-3')}
            >
                <ProviderMark provider={provider} look="muted" className="size-6" />
                <span className="min-w-0 flex-1 text-left [overflow-wrap:anywhere]">{tr(provider + 'Login')}</span>
                <ToneBadge tone="neutral" icon={Clock}>
                    {tr('comingSoon')}
                </ToneBadge>
            </button>
        );
    return (
        <button
            type="button"
            disabled={busy}
            onClick={onClick}
            data-action={provider + '-login'}
            className={cn(base, brandFill[provider], 'hover:brightness-115 disabled:cursor-wait disabled:opacity-60')}
        >
            <ProviderMark provider={provider} look="white" className="size-6" />
            <span className="min-w-0 flex-1 text-left [overflow-wrap:anywhere]">{tr(provider + 'Login')}</span>
            {pending ? <LoaderCircle aria-hidden="true" className="size-4 animate-spin" /> : <ArrowRight aria-hidden="true" className="size-4 opacity-80" />}
        </button>
    );
}

/** The server names the login URL; only the selected provider's own page is accepted. */
async function startLogin(provider: LoginProvider, csrf?: string) {
    const endpoint = provider === 'steam' ? endpoints.steamStart : endpoints.discordStart;
    const result = await requestJson(endpoint + (csrf ? '?intent=link' : ''), {method: 'POST', ...(csrf ? {headers: {'X-CSRF-Token': csrf}} : {})}, value => {
        if (!isRecord(value) || typeof value.url !== 'string') throw Error(t('account.invalidResponse'));
        return {url: value.url};
    });
    const destination = new URL(result.url);
    if (
        destination.username ||
        destination.password ||
        (provider === 'discord'
            ? destination.origin !== 'https://discord.com' || destination.pathname !== '/oauth2/authorize'
            : destination.origin !== 'https://steamcommunity.com' || destination.pathname !== '/openid/login')
    )
        throw Error(t('account.unexpectedProvider'));
    location.assign(destination.href);
}

/** 账号角色的徽章：管理人员是社区靛，成员中性。 */
const roleLook = (role: string): {icon: LucideIcon; tone: Tone} =>
    role === 'member' ? {icon: CircleUserRound, tone: 'neutral'} : {icon: ShieldCheck, tone: 'community'};

/** 设施里那盏暖灯：照在抬头面板左上角，和首页工作台同一个写法。 */
const Lamp = () => (
    <span
        aria-hidden="true"
        className="pointer-events-none absolute -top-32 -left-24 -z-10 size-[420px] rounded-full bg-[radial-gradient(circle,var(--ui-lamp)_0%,transparent_68%)]"
    />
);

// 账号页的几块只是分区，不是内容种类：块头图标中性，不分色。
function Panel({
    title,
    icon: Icon,
    description,
    children,
    className
}: {
    title: string;
    icon: LucideIcon;
    description?: React.ReactNode;
    children: React.ReactNode;
    className?: string;
}) {
    return (
        <SettingsSection title={title} icon={<Icon />} description={description} className={className}>
            <div className="grid gap-4">{children}</div>
        </SettingsSection>
    );
}

/**
 * 通行证线稿：一张挂绳门禁卡，照片框、名字、两枚登录芯片（Steam / Discord 官方标志）。它说的是「一个账号，两把钥匙」，
 * 不画假名字、假头像。线用线色，只有右上角的状态灯是成功绿。
 */
function AccessCard({className}: {className?: string}) {
    const line = 'var(--ui-line-strong)',
        fine = 'var(--ui-line)';
    return (
        <svg viewBox="0 0 300 196" aria-hidden="true" fill="none" className={cn('h-auto w-full', className)}>
            <rect x="128" y="2" width="44" height="12" rx="6" stroke={line} strokeWidth="2" />
            <path d="M150 14v10" stroke={line} strokeWidth="2" />
            <rect x="20" y="24" width="260" height="168" rx="12" fill="var(--ui-bg-panel)" stroke={line} strokeWidth="2" />
            <path d="M21 50V36a11 11 0 0 1 11-11h236a11 11 0 0 1 11 11v14Z" fill="var(--ui-bg-raised)" />
            <path d="M20 50h260" stroke={fine} strokeWidth="2" />
            <text x="36" y="41" stroke="none" fill="var(--ui-fg-3)" style={{font: '600 9px var(--ui-font-mono)', letterSpacing: '.18em'}}>
                GTFO FORGE
            </text>
            <circle cx="262" cy="37" r="4" fill="var(--ui-ok)" />
            <rect x="38" y="66" width="68" height="84" rx="6" stroke={line} strokeWidth="2" />
            <circle cx="72" cy="96" r="13" stroke="var(--ui-fg-3)" strokeWidth="2" />
            <path d="M50 144c3-15 12-22 22-22s19 7 22 22" stroke="var(--ui-fg-3)" strokeWidth="2" strokeLinecap="round" />
            <path d="M124 76h100" stroke="var(--ui-fg-2)" strokeWidth="7" strokeLinecap="round" />
            <path d="M124 96h134M124 110h112" stroke={line} strokeWidth="3" strokeLinecap="round" />
            {(['steam', 'discord'] as const).map((provider, index) => {
                const x = 124 + index * 68;
                return (
                    <g key={provider}>
                        <rect x={x} y="124" width="60" height="26" rx="5" fill="var(--ui-bg-raised)" stroke={fine} strokeWidth="2" />
                        {provider === 'steam' ? (
                            <SteamMark x={x + 8} y={129} size={16} fill="var(--ui-fg-1)" />
                        ) : (
                            <DiscordMark x={x + 8} y={129} size={16} fill={discordBlurple} />
                        )}
                        <path d={`M${x + 31} 137h20`} stroke={line} strokeWidth="3" strokeLinecap="round" />
                    </g>
                );
            })}
            <path d="M38 172h224" stroke={fine} strokeWidth="8" strokeDasharray="3 5" />
        </svg>
    );
}

const perks = [
    {key: 'Download', ...contentLooks.model},
    {key: 'Share', ...contentLooks.community},
    {key: 'Lounge', icon: Armchair, tone: 'neutral'}
] as const satisfies readonly {key: string; icon: LucideIcon; tone: Tone}[];

function SignIn({config, result, issue, provider}: {config: SiteConfig; result?: string; issue?: string; provider?: string}) {
    const [pending, setPending] = useState<LoginProvider | null>(null),
        [failed, setFailed] = useState(false);
    const login = async (provider: LoginProvider) => {
        setPending(provider);
        setFailed(false);
        try {
            await startLogin(provider);
        } catch (error) {
            setPending(null);
            if (error instanceof ApiError && error.status === 429) notify(error.message, {id: 'account-status'});
            else setFailed(true);
        }
    };
    const problem =
        !config.discordLogin && !config.steamLogin ? 'unavailable' : failed || result === 'failed' ? 'failed' : result === 'cancelled' ? 'cancelled' : null;
    // 两种登录方式永远都在、同等分量：服务端没开某一种时，它的按钮仍在原处，只是不可按，并写明暂未开放。
    return (
        <section
            aria-labelledby="account-signin-title"
            data-slot="account-signin"
            className="relative isolate grid overflow-hidden rounded-overlay border border-line bg-panel shadow-e1 @min-[840px]:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]"
        >
            <div className="relative isolate grid content-center gap-6 p-[clamp(24px,4cqi,48px)]">
                <Lamp />
                <div className="grid gap-2">
                    <h2 id="account-signin-title" className="m-0 text-display tracking-[-.025em] text-balance text-fg-1">
                        {tr('signinTitle')}
                    </h2>
                    <p className="m-0 text-doc text-fg-2">{tr('signinLead')}</p>
                </div>
                {problem && (
                    <InlineNotice
                        tone={problem === 'unavailable' ? 'warn' : problem === 'cancelled' ? 'info' : 'danger'}
                        title={problem === 'failed' ? loginProblem(issue, provider) : tr(problem)}
                    />
                )}
                <div className="grid max-w-[420px] gap-2.5">
                    {providers.map(item => (
                        <ProviderButton
                            key={item}
                            provider={item}
                            available={providerAvailable(config, item)}
                            busy={!!pending}
                            pending={pending === item}
                            onClick={() => void login(item)}
                        />
                    ))}
                </div>
                <p className="m-0 flex max-w-[420px] items-start gap-2 text-ui-sm text-fg-3">
                    <ShieldCheck aria-hidden="true" className="mt-px size-4 shrink-0" />
                    <span>
                        {tr('privacy')}{' '}
                        <Link to="/privacy" className="text-accent underline">
                            {t('site.privacy')}
                        </Link>
                    </span>
                </p>
                <p role="status" aria-live="polite" className="m-0 text-ui-sm text-fg-3 empty:hidden">
                    {pending ? tr('redirect') : ''}
                </p>
            </div>
            <aside
                aria-labelledby="account-perks-title"
                className="relative isolate grid content-center gap-7 border-line bg-page p-[clamp(24px,4cqi,48px)] @min-[840px]:border-l @max-[839px]:border-t"
            >
                <Backdrop tone="neutral" className="-z-10" />
                <AccessCard className="max-w-[300px] justify-self-center @max-[839px]:hidden" />
                <div className="grid gap-4">
                    <h3 id="account-perks-title" className="m-0 text-ui font-semibold text-fg-1">
                        {tr('perksTitle')}
                    </h3>
                    <ul className="m-0 grid list-none gap-4 p-0">
                        {perks.map(perk => (
                            <li key={perk.key} className="flex min-w-0 items-start gap-3">
                                <IconTile icon={perk.icon} tone={perk.tone} />
                                <div className="grid min-w-0 gap-0.5">
                                    <span className="text-ui font-semibold text-fg-1">{tr('perk' + perk.key)}</span>
                                    <span className="text-ui-sm leading-[1.5] text-fg-2">{tr('perk' + perk.key + 'Help')}</span>
                                </div>
                            </li>
                        ))}
                    </ul>
                </div>
            </aside>
        </section>
    );
}

/** 头像；没有或加载失败时是名字首字。 */
function Avatar({user}: {user: SessionResponse['user']}) {
    const [failed, setFailed] = useState(false);
    if (user.avatarUrl && !failed)
        return (
            <img
                src={user.avatarUrl}
                alt=""
                width="72"
                height="72"
                className="size-18 shrink-0 rounded-full object-cover ring-2 ring-line-strong"
                onError={() => setFailed(true)}
            />
        );
    return (
        <span
            aria-hidden="true"
            className="flex size-18 shrink-0 items-center justify-center rounded-full bg-raised text-title text-fg-2 ring-2 ring-line-strong"
        >
            {[...user.name.trim()][0]?.toUpperCase() ?? '?'}
        </span>
    );
}

/** 抬头：头像、名字、角色、账号编号、已绑定的登录方式，右侧退出登录。 */
function Profile({session, identities}: {session: SessionResponse; identities: LoginIdentity[] | undefined}) {
    const {user} = session;
    const [busy, setBusy] = useState(false);
    const logout = async () => {
        setBusy(true);
        try {
            await signOut();
        } catch {
            notify(t('controls.logoutFailed'), {id: 'account-status'});
        } finally {
            setBusy(false);
        }
    };
    return (
        <section
            aria-labelledby="account-profile-name"
            data-slot="account-profile"
            className="relative isolate overflow-hidden rounded-overlay border border-line bg-panel shadow-e1"
        >
            <Lamp />
            <Backdrop tone="neutral" className="-z-20" />
            <div className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-4 p-[clamp(20px,3cqi,32px)]">
                <Avatar user={user} />
                <div className="grid min-w-0 flex-[1_1_200px] gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                        <h2
                            id="account-profile-name"
                            className="m-0 min-w-0 text-display tracking-[-.025em] text-fg-1 [overflow-wrap:anywhere]"
                            data-field="name"
                        >
                            {user.name}
                        </h2>
                        <ToneBadge {...roleLook(user.role)}>{tr(user.role)}</ToneBadge>
                    </div>
                    <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 text-ui-sm text-fg-3">
                        <span>
                            {tr('id')}{' '}
                            <span className="font-mono text-fg-2 tabular-nums [overflow-wrap:anywhere]" data-field="id">
                                {user.id}
                            </span>
                        </span>
                        {identities?.length ? (
                            <ul aria-label={tr('loginMethods')} className="m-0 flex list-none flex-wrap gap-1.5 p-0">
                                {identities.map(identity => (
                                    <li
                                        key={identity.provider}
                                        className="inline-flex max-w-full items-center gap-1.5 rounded-key border border-line bg-raised px-2 py-0.5 text-fg-2"
                                    >
                                        <ProviderMark provider={identity.provider} className="size-3.5" />
                                        <span className="sr-only">{providerName(identity.provider)}</span>
                                        <span className="min-w-0 truncate">{identity.name}</span>
                                    </li>
                                ))}
                            </ul>
                        ) : null}
                    </div>
                </div>
                <Button variant="outline" disabled={busy} onClick={logout} data-action="logout">
                    <LogOut />
                    {tr('logout')}
                </Button>
            </div>
        </section>
    );
}

function LoginMethods({
    session,
    config,
    onChanged,
    result,
    issue,
    provider: failedProvider
}: {
    session: SessionResponse;
    config: SiteConfig;
    onChanged: () => Promise<unknown>;
    result?: string;
    issue?: string;
    provider?: string;
}) {
    const identities = useQuery(identitiesQuery(session.user.id));
    const [busy, setBusy] = useState(false),
        [problem, setProblem] = useState<string | null>(null);
    const run = async (provider: LoginProvider, action: 'link' | 'unlink' | 'login') => {
        if (
            action === 'unlink' &&
            !(await confirmAction({
                title: tr('unlink') + ' · ' + providerName(provider),
                message: tr('unlinkConfirm', {provider: providerName(provider)}),
                confirmLabel: tr('unlink'),
                danger: true
            }))
        )
            return;
        setBusy(true);
        setProblem(null);
        try {
            if (action === 'unlink') {
                await requestJson(endpoints.identities + '/' + provider + '/unlink', {method: 'POST', headers: {'X-CSRF-Token': session.csrf}}, value => {
                    if (!isRecord(value) || value.ok !== true) throw Error(tr('invalidResponse'));
                    return value;
                });
                await identities.refetch();
                await onChanged();
                setBusy(false);
            } else await startLogin(provider, action === 'link' ? session.csrf : undefined);
        } catch (error) {
            setBusy(false);
            const code = error instanceof ApiError ? error.code : null;
            setProblem(
                error instanceof ApiError && error.status === 429
                    ? error.message
                    : code === 'IDENTITY_ALREADY_LINKED'
                      ? tr('identityTaken', {provider: providerName(provider)})
                      : tr(code === 'LAST_IDENTITY_REQUIRED' ? 'lastIdentity' : code === 'PASSKEY_REQUIRED' ? 'needPasskey' : 'identityFailed')
            );
        }
    };
    const linked = identities.data?.length ?? 0;
    return (
        <Panel title={tr('loginMethods')} icon={LogIn} description={tr('loginMethodsHelp')}>
            {(problem || result === 'failed' || result === 'cancelled') && (
                <InlineNotice
                    tone={problem || result === 'failed' ? 'danger' : 'info'}
                    title={problem ?? (result === 'failed' ? loginProblem(issue, failedProvider) : tr('cancelled'))}
                />
            )}
            {identities.isPending ? (
                <div aria-busy="true" className="grid gap-2">
                    <p role="status" className="sr-only">
                        {tr('checking')}
                    </p>
                    <Skeleton className="h-16" />
                    <Skeleton className="h-16" />
                </div>
            ) : identities.error ? (
                <InlineNotice tone="warn" title={tr('unavailable')} action={<Button onClick={() => void identities.refetch()}>{tr('retry')}</Button>} />
            ) : (
                <ul className="m-0 grid list-none gap-2 p-0">
                    {providers.map(provider => {
                        const identity = identities.data?.find(item => item.provider === provider),
                            available = providerAvailable(config, provider);
                        return (
                            <li
                                key={provider}
                                data-provider={provider}
                                className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-3 rounded-control border border-line bg-raised/40 p-3"
                            >
                                <span
                                    aria-hidden="true"
                                    className={cn(
                                        'flex size-10 shrink-0 items-center justify-center rounded-control',
                                        identity || available ? brandFill[provider] : 'border border-dashed border-line-strong'
                                    )}
                                >
                                    <ProviderMark provider={provider} look={identity || available ? 'white' : 'muted'} className="size-6" />
                                </span>
                                <div className="grid min-w-0 flex-[1_1_160px] gap-0.5">
                                    <p className="m-0 flex flex-wrap items-center gap-2 text-ui font-semibold text-fg-1">
                                        {providerName(provider)}
                                        {identity ? (
                                            <ToneBadge tone="ok" icon={statusLooks.ok.icon}>
                                                {tr('linked')}
                                            </ToneBadge>
                                        ) : (
                                            !available && (
                                                <ToneBadge tone="neutral" icon={Clock}>
                                                    {tr('comingSoon')}
                                                </ToneBadge>
                                            )
                                        )}
                                    </p>
                                    <p className="m-0 text-ui-sm text-fg-3 [overflow-wrap:anywhere]">{identity ? identity.name : tr('notLinked')}</p>
                                </div>
                                <div className="flex flex-wrap items-center gap-1">
                                    {identity ? (
                                        <>
                                            {available && (
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    disabled={busy}
                                                    onClick={() => run(provider, 'login')}
                                                    data-action={'reauthenticate-' + provider}
                                                >
                                                    <RefreshCw />
                                                    {tr('reauthenticate')}
                                                </Button>
                                            )}
                                            <Button
                                                variant="destructive-ghost"
                                                size="sm"
                                                disabled={busy || linked <= 1}
                                                title={linked <= 1 ? tr('lastIdentity') : undefined}
                                                onClick={() => run(provider, 'unlink')}
                                                data-action={'unlink-' + provider}
                                            >
                                                {tr('unlink')}
                                            </Button>
                                        </>
                                    ) : (
                                        available && (
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                disabled={busy}
                                                onClick={() => run(provider, 'link')}
                                                data-action={'link-' + provider}
                                            >
                                                <ProviderMark provider={provider} className="size-4" />
                                                {tr(provider === 'steam' ? 'linkSteam' : 'linkDiscord')}
                                            </Button>
                                        )
                                    )}
                                </div>
                            </li>
                        );
                    })}
                </ul>
            )}
            {linked === 1 && <p className="m-0 text-ui-sm text-fg-3">{tr('lastIdentity')}</p>}
        </Panel>
    );
}

function Username({session, onChanged}: {session: SessionResponse; onChanged: () => Promise<unknown>}) {
    const [name, setName] = useState(session.user.name),
        [busy, setBusy] = useState(false),
        [problem, setProblem] = useState<string | null>(null);
    const save = async (event: React.FormEvent) => {
        event.preventDefault();
        setBusy(true);
        setProblem(null);
        try {
            const result = await requestJson(
                endpoints.accountName,
                {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf}, body: JSON.stringify({name})},
                value => {
                    if (!isRecord(value) || typeof value.name !== 'string') throw Error(tr('invalidResponse'));
                    return {name: value.name};
                }
            );
            setName(result.name);
            await onChanged();
            notify(tr('usernameSaved'), {type: 'success', id: 'account-name'});
        } catch (error) {
            setProblem(
                error instanceof ApiError && error.status === 429
                    ? tr('usernameLimited')
                    : tr(error instanceof ApiError && error.code === 'USERNAME_INVALID' ? 'usernameInvalid' : 'usernameFailed')
            );
        } finally {
            setBusy(false);
        }
    };
    return (
        <Panel title={tr('username')} icon={UserPen}>
            <form onSubmit={save} className="grid gap-2">
                <label htmlFor="account-username" className="sr-only">
                    {tr('username')}
                </label>
                <div className="flex flex-wrap gap-2">
                    <input
                        id="account-username"
                        name="username"
                        autoComplete="nickname"
                        value={name}
                        onChange={event => setName(event.target.value)}
                        maxLength={4096}
                        disabled={busy}
                        aria-describedby="account-username-help"
                        className="h-control min-w-0 flex-[1_1_220px] rounded-control border border-line-strong bg-raised px-3 text-ui text-fg-1"
                    />
                    <Button type="submit" disabled={busy || name === session.user.name}>
                        {tr('saveUsername')}
                    </Button>
                </div>
                <p id="account-username-help" className="m-0 text-ui-sm text-fg-3">
                    {tr('usernameHelp')}
                </p>
                {problem && <InlineNotice tone="danger" title={problem} />}
            </form>
        </Panel>
    );
}

function ExportData() {
    const [busy, setBusy] = useState(false);
    const save = async () => {
        setBusy(true);
        try {
            downloadBlob(
                new Blob([JSON.stringify(await requestJson(endpoints.accountExport, undefined, value => value), null, 1)], {type: 'application/json'}),
                'gtfo-forge-account.json'
            );
        } catch (error) {
            notify(error instanceof ApiError && error.status === 429 ? error.message : tr('exportFailed'), {id: 'account-export'});
        } finally {
            setBusy(false);
        }
    };
    return (
        <Panel title={tr('export')} icon={Download}>
            <div>
                <Button variant="outline" size="sm" disabled={busy} onClick={() => void save()} data-action="export-account">
                    <Download />
                    {tr('exportSave')}
                </Button>
            </div>
        </Panel>
    );
}

function DeleteAccount({session, onChanged}: {session: SessionResponse; onChanged: () => Promise<unknown>}) {
    const [confirming, setConfirming] = useState(false),
        [name, setName] = useState(''),
        [busy, setBusy] = useState(false),
        [problem, setProblem] = useState<string | null>(null);
    const remove = async (event: React.FormEvent) => {
        event.preventDefault();
        setBusy(true);
        setProblem(null);
        try {
            await requestJson(
                endpoints.accountDelete,
                {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf}, body: JSON.stringify({name})},
                value => {
                    if (!isRecord(value) || value.ok !== true) throw Error(tr('invalidResponse'));
                    return value;
                }
            );
            notify(tr('deleteDone'), {type: 'success', id: 'account-delete'});
            // The account is already gone; a failed refresh is not a failed deletion.
            await onChanged().catch(error => console.error('Account refresh after deletion failed:', error));
        } catch (error) {
            const code = error instanceof ApiError ? error.code : null;
            setProblem(
                tr(
                    code === 'OWNER_PROTECTED'
                        ? 'deleteOwner'
                        : code === 'ACCOUNT_CONFIRMATION_INVALID'
                          ? 'deleteMismatch'
                          : code === 'PASSKEY_REQUIRED'
                            ? 'needPasskey'
                            : error instanceof ApiError && error.status === 429
                              ? 'deleteLimited'
                              : 'deleteFailed'
                )
            );
            setBusy(false);
        }
    };
    return (
        <Panel title={tr('deleteAccount')} icon={Trash2}>
            {session.user.owner ? (
                <p className="m-0 text-ui-sm text-fg-3">{tr('deleteOwner')}</p>
            ) : (
                <>
                    <p className="m-0 text-ui-sm text-fg-2">{tr('deleteHelp')}</p>
                    {!confirming ? (
                        <div>
                            <Button variant="destructive" size="sm" onClick={() => setConfirming(true)}>
                                {tr('deleteAccount')}
                            </Button>
                        </div>
                    ) : (
                        <form onSubmit={remove} className="grid gap-3">
                            <InlineNotice tone="danger" title={tr('deleteWarning')} />
                            {session.user.role !== 'member' && <p className="m-0 text-ui-sm text-fg-3">{tr('deleteStaff')}</p>}
                            <label htmlFor="delete-account-name" className="text-ui-sm">
                                {tr('deleteConfirm', {name: session.user.name})}
                            </label>
                            <input
                                id="delete-account-name"
                                autoComplete="off"
                                value={name}
                                onChange={event => setName(event.target.value)}
                                disabled={busy}
                                className="h-control min-w-0 rounded-control border border-line-strong bg-raised px-3 text-ui text-fg-1"
                            />
                            {problem && <InlineNotice tone="danger" title={problem} />}
                            <div className="flex flex-wrap gap-2">
                                <Button variant="destructive" type="submit" disabled={busy || name !== session.user.name} data-action="delete-account">
                                    {busy ? tr('deleting') : tr('deleteConfirmButton')}
                                </Button>
                                <Button
                                    variant="outline"
                                    type="button"
                                    disabled={busy}
                                    onClick={() => {
                                        setConfirming(false);
                                        setName('');
                                        setProblem(null);
                                    }}
                                >
                                    {tr('deleteCancel')}
                                </Button>
                            </div>
                        </form>
                    )}
                </>
            )}
        </Panel>
    );
}

const passkeyMessages: Readonly<
    Record<
        PasskeyProblem,
        | 'keyCancelled'
        | 'keyUnsupported'
        | 'keyExists'
        | 'keyDomain'
        | 'keyLimit'
        | 'keyExpired'
        | 'keyRejected'
        | 'invalidResponse'
        | 'recentLogin'
        | 'verifyFirst'
        | 'signInAgain'
        | 'keyFailed'
    >
> = {
    cancelled: 'keyCancelled',
    unsupported: 'keyUnsupported',
    exists: 'keyExists',
    domain: 'keyDomain',
    limit: 'keyLimit',
    expired: 'keyExpired',
    rejected: 'keyRejected',
    invalid: 'invalidResponse',
    recentLogin: 'recentLogin',
    verifyFirst: 'verifyFirst',
    signIn: 'signInAgain',
    failed: 'keyFailed'
};

function Security({session, onChanged}: {session: SessionResponse; onChanged: () => Promise<unknown>}) {
    const [busy, setBusy] = useState<string | null>(null);
    const passkey = async (kind: 'register' | 'authenticate') => {
        setBusy(kind);
        const post = <T,>(suffix: string, data: unknown, parse: (value: unknown) => T) =>
            requestJson(
                endpoints.passkeys + '/' + kind + '/' + suffix,
                {method: 'POST', headers: {'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf}, body: JSON.stringify(data)},
                parse
            );
        try {
            const client = await import('@simplewebauthn/browser');
            const response =
                kind === 'register'
                    ? await client.startRegistration({optionsJSON: await post('options', {}, readRegistrationOptions)})
                    : await client.startAuthentication({optionsJSON: await post('options', {}, readAuthenticationOptions)});
            await post('verify', response, readPasskeyResult);
            notify(tr(kind === 'register' ? 'keyReady' : 'verified'), {type: 'success', id: 'account-security'});
            await onChanged();
        } catch (error) {
            if (error instanceof ApiError && error.status === 429) notify(error.message, {id: 'account-security'});
            else notify(tr(passkeyMessages[classifyPasskeyError(error, error instanceof ApiError ? error.code : undefined)]), {id: 'account-security'});
        } finally {
            setBusy(null);
        }
    };
    const count = session.user.passkeys;
    return (
        <Panel title={tr('security')} icon={ShieldCheck}>
            <div>
                {count ? (
                    <ToneBadge tone="ok" icon={KeyRound}>
                        {tr('passkeyCount', {count})}
                    </ToneBadge>
                ) : (
                    <ToneBadge tone="neutral" icon={KeyRound}>
                        {tr('passkeyNone')}
                    </ToneBadge>
                )}
            </div>
            <p className="m-0 text-ui-sm text-fg-2">{tr('securityHelp')}</p>
            <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" disabled={!!busy} onClick={() => passkey('register')} data-action="passkey-register">
                    <KeyRound />
                    {tr('addPasskey')}
                </Button>
                <Button variant="outline" size="sm" disabled={!!busy || !count} onClick={() => passkey('authenticate')} data-action="passkey-verify">
                    <ShieldCheck />
                    {tr('verifyPasskey')}
                </Button>
            </div>
        </Panel>
    );
}

/** 去处：一行一个，整行是链接。 */
function WorkLink({
    icon,
    tone,
    title,
    help,
    to,
    hash
}: {
    icon: LucideIcon;
    tone: Tone;
    title: string;
    help: string;
    to: '/community' | '/settings';
    hash: string;
}) {
    return (
        <Link
            to={to}
            hash={hash}
            className="group/link flex min-w-0 items-center gap-3 rounded-control border border-line p-3 text-fg-1 no-underline outline-none transition-colors duration-(--ui-dur-fast) ease-standard hover:border-line-strong hover:bg-hover focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
            <IconTile icon={icon} tone={tone} />
            <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="text-ui font-semibold">{title}</span>
                <span className="text-ui-sm text-fg-3">{help}</span>
            </span>
            <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-fg-3 transition-transform group-hover/link:translate-x-0.5" />
        </Link>
    );
}

function Works() {
    return (
        <Panel title={tr('works')} icon={Shapes}>
            <div className="grid gap-2">
                <WorkLink
                    to="/community"
                    hash="mine"
                    icon={contentLooks.community.icon}
                    tone={contentLooks.community.tone}
                    title={tr('uploads')}
                    help={tr('uploadsHelp')}
                />
                {editorsHere() && <WorkLink to="/settings" hash="settings-data" icon={FolderOpen} tone="neutral" title={tr('local')} help={tr('localHelp')} />}
            </div>
        </Panel>
    );
}

/** /account: signed out, sign-in unavailable, or signed in (FORGE-FRAMEWORK §3.6 账号). A failure to reach
 * the service is a page state, not a popup. */
export function AccountPage() {
    useLanguage();
    const client = useQueryClient();
    const search = useSearch({strict: false}) as Record<string, string | undefined>;
    const config = useQuery(siteConfigQuery),
        session = useSession();
    const identities = useQuery({...identitiesQuery(session.data?.user.id ?? ''), enabled: !!session.data});
    const refresh = async () => {
        await Promise.all([client.invalidateQueries({queryKey: sessionQuery.queryKey}), client.invalidateQueries({queryKey: ['community']})]);
    };
    const error = config.error ?? session.error;
    const loading = config.isPending || session.isPending;
    const signedIn = !error && !loading && !!session.data;
    let body: React.ReactNode;
    if (error)
        body = (
            <Panel title={tr('signin')} icon={LogIn}>
                <InlineNotice
                    tone="warn"
                    title={error instanceof ApiError && error.status === 429 ? error.message : tr('unavailable')}
                    action={
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                                void config.refetch();
                                void session.refetch();
                            }}
                        >
                            {tr('retry')}
                        </Button>
                    }
                />
            </Panel>
        );
    else if (loading)
        body = (
            <div className="grid gap-4" aria-busy="true">
                <p role="status" className="sr-only">
                    {tr('checking')}
                </p>
                <Skeleton className="h-[360px] rounded-overlay" />
            </div>
        );
    else if (!session.data)
        body = config.data ? (
            <SignIn config={config.data} result={search.login} issue={search.issue} provider={search.provider} />
        ) : (
            <Panel title={tr('signin')} icon={LogIn}>
                <InlineNotice tone="warn" title={tr('unavailable')} />
            </Panel>
        );
    else
        body = (
            <>
                <Profile session={session.data} identities={identities.data} />
                <div className="grid items-start gap-5 @min-[1000px]:grid-cols-[minmax(0,1fr)_minmax(320px,400px)]">
                    <div className="grid min-w-0 gap-5">
                        {config.data && (
                            <LoginMethods
                                session={session.data}
                                config={config.data}
                                onChanged={refresh}
                                result={search.login}
                                issue={search.issue}
                                provider={search.provider}
                            />
                        )}
                        <Username session={session.data} onChanged={refresh} />
                    </div>
                    <div className="grid min-w-0 gap-5">
                        <Works />
                        <Security session={session.data} onChanged={refresh} />
                        <ExportData />
                        <DeleteAccount
                            session={session.data}
                            onChanged={async () => {
                                client.removeQueries({queryKey: ['login-identities', session.data!.user.id]});
                                client.removeQueries({queryKey: ['community']});
                                await refresh();
                            }}
                        />
                    </div>
                </div>
            </>
        );
    // 页名只在站壳顶栏上（那里是本页唯一的 h1）。未登录时登录面板在可视区里竖直居中；登录后从顶上排起。
    return (
        <ScrollArea className="h-full" viewportClassName="[scrollbar-gutter:stable]">
            <div className="@container">
                <main
                    data-ready={error || !loading ? 'true' : undefined}
                    className={cn(
                        'mx-auto grid w-full max-w-[1200px] content-start gap-5 p-6 max-[600px]:p-4',
                        !signedIn && 'min-h-[calc(100dvh-var(--forge-header-height,52px))] max-w-[1080px] content-center @max-[599px]:content-start'
                    )}
                >
                    {body}
                </main>
            </div>
        </ScrollArea>
    );
}
