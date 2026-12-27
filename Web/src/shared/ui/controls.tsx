import {useState, useSyncExternalStore} from 'react';
import {useNavigate} from '@tanstack/react-router';
import {
    Monitor,
    Moon,
    Sun,
    AudioWaveform,
    ArrowLeft,
    Languages,
    ArrowRight,
    Box,
    ChevronDown,
    Check,
    CircleAlert,
    Crosshair,
    DoorOpen,
    Download,
    FileText,
    History,
    KeyRound,
    ListTree,
    LogOut,
    Map as MapIcon,
    Menu as MenuIcon,
    Move,
    Minus,
    Plus,
    PanelLeftClose,
    Redo2,
    RefreshCw,
    RotateCw,
    Scaling,
    Save,
    Scan,
    Search,
    Settings,
    ShieldCheck,
    Shuffle,
    Trash2,
    Undo2,
    Upload,
    UserRound,
    UsersRound,
    Wrench,
    X,
    PanelTop,
    PanelBottom,
    MousePointer2,
    Layers,
    Package,
    ListChecks,
    Scale,
    Flag,
    Zap,
    Terminal,
    SquareDashed,
    ChevronUp,
    TriangleAlert,
    GitCompareArrows
} from 'lucide-react';
import type {LucideIcon} from 'lucide-react';
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger} from './menu.tsx';
import {getLanguage, languages, onLanguageChange, setLanguage, t} from '../i18n/i18n.ts';
import {signOut} from '../lib/session.ts';
import {useSession} from '../api/queries.ts';
import './ui.css';
import {notify} from './toast.tsx';

const lucideIcons: Record<string, LucideIcon> = {
    admin: ShieldCheck,
    alert: CircleAlert,
    arrowRight: ArrowRight,
    audio: AudioWaveform,
    back: ArrowLeft,
    close: X,
    community: UsersRound,
    cube: Box,
    download: Download,
    frame: Scan,
    gear: Settings,
    history: History,
    key: KeyRound,
    library: Box,
    logout: LogOut,
    map: MapIcon,
    menu: MenuIcon,
    panel: PanelLeftClose,
    refresh: RefreshCw,
    redo: Redo2,
    resources: FileText,
    room: DoorOpen,
    rundown: ListTree,
    save: Save,
    search: Search,
    settings: Settings,
    shuffle: Shuffle,
    undo: Undo2,
    upload: Upload,
    users: UsersRound,
    crosshair: Crosshair,
    weapon: Crosshair,
    workshop: Crosshair,
    wrench: Wrench,
    account: UserRound,
    trash: Trash2,
    move: Move,
    minus: Minus,
    plus: Plus,
    rotate: RotateCw,
    scale: Scaling,
    top: PanelTop,
    side: PanelBottom,
    select: MousePointer2,
    layers: Layers,
    package: Package,
    checks: ListChecks,
    balance: Scale,
    goal: Flag,
    power: Zap,
    terminal: Terminal,
    triggerZone: SquareDashed,
    chevronDown: ChevronDown,
    chevronUp: ChevronUp,
    warning: TriangleAlert,
    changes: GitCompareArrows
};

// Router pages render this component inside the existing `.forge-lucide-icon` wrapper.
// An unknown name renders nothing.
export function NamedIcon({name, size = 18}: {name: string; size?: number}) {
    const Icon = lucideIcons[name];
    return Icon ? <Icon size={size} strokeWidth={1.7} aria-hidden="true" focusable="false" /> : null;
}

// 换语言是读者最可能在第一秒需要、又最难在陌生语言里找到的一件事，所以它留在顶栏而不是只在设置里：
// 一个「文A」图标加当前语言自己的写法（English 写 English，中文写中文）。图标在前，看不懂旁边那几个
// 字的人也知道这里管语言。
export function LanguageMenu() {
    const current = useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    const label = languages.find(entry => entry.code === current)?.label ?? current;
    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                data-slot="language-trigger"
                aria-label={t('controls.language')}
                className="flex h-control shrink-0 items-center gap-1.5 rounded-control border border-line bg-raised pr-1.5 pl-2 text-ui-sm text-fg-2 shadow-[inset_0_1px_0_var(--ui-edge-hair)] transition-colors duration-(--ui-dur-fast) ease-standard hover:border-line-strong hover:text-fg-1 data-popup-open:bg-hover focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
                <Languages size={18} aria-hidden="true" className="shrink-0" />
                <span className="max-[860px]:sr-only">{label}</span>
                <ChevronDown size={14} aria-hidden="true" className="shrink-0 text-fg-3 max-[860px]:hidden" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={6} className="w-44">
                {languages.map(entry => (
                    <DropdownMenuItem key={entry.code} data-language={entry.code} onClick={() => void setLanguage(entry.code)}>
                        {entry.code === current ? <Check /> : <span aria-hidden="true" className="size-4 shrink-0" />}
                        <span lang={entry.htmlLang}>{entry.label}</span>
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

// 外观（深 / 浅 / 跟随系统）：图标是现在用的那一套；改动交给 site-theme.ts（它管存储、系统跟随和别的标签页）。
const themeIcons = {dark: Moon, light: Sun, system: Monitor} as const;
type ThemeChoice = keyof typeof themeIcons;
const themeChoice = (): ThemeChoice => {
    const value = document.documentElement.dataset.themePreference;
    return value === 'light' || value === 'system' ? value : 'dark';
};
const onThemeChange = (callback: () => void) => {
    window.addEventListener('forge-theme-changed', callback);
    return () => window.removeEventListener('forge-theme-changed', callback);
};
export function ThemeMenu() {
    const current = useSyncExternalStore(onThemeChange, themeChoice, themeChoice);
    useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    const Icon = themeIcons[current];
    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                data-slot="theme-trigger"
                aria-label={t('controls.appearance')}
                className="flex size-control shrink-0 items-center justify-center rounded-control text-fg-2 transition-colors duration-(--ui-dur-fast) ease-standard hover:bg-hover hover:text-fg-1 data-popup-open:bg-hover focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
                <Icon size={18} aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={6} className="w-44">
                {(Object.keys(themeIcons) as ThemeChoice[]).map(choice => {
                    const ChoiceIcon = themeIcons[choice];
                    return (
                        <DropdownMenuItem
                            key={choice}
                            data-theme-choice={choice}
                            onClick={() => window.dispatchEvent(new CustomEvent('forge-theme-request', {detail: choice}))}
                        >
                            <ChoiceIcon />
                            <span className="flex-1">{t('controls.' + choice)}</span>
                            {choice === current && <Check className="text-accent-ink" />}
                        </DropdownMenuItem>
                    );
                })}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

// 账号菜单：顶栏右端最后一项。
export function AccountMenu() {
    const navigate = useNavigate();
    const session = useSession().data,
        [busy, setBusy] = useState(false),
        [error, setError] = useState(false),
        [failedAvatar, setFailedAvatar] = useState<string | null>(null);
    const user = session?.user,
        avatar = user?.avatarUrl;
    async function logout() {
        setBusy(true);
        setError(false);
        try {
            await signOut();
        } catch {
            setError(true);
            notify(t('controls.logoutFailed'), {id: 'account-logout-error'});
            return;
        } finally {
            setBusy(false);
        }
        notify(t('controls.loggedOut'), {type: 'success', id: 'account-logout'});
        // 已经退出了：跳转没成功只是留在本页，不算退出失败。
        await navigate({to: '/account'}).catch((error: unknown) => console.error(error));
    }
    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                data-slot="account-trigger"
                aria-label={t('controls.account')}
                disabled={busy}
                className="flex size-control shrink-0 items-center justify-center overflow-hidden rounded-full border border-line bg-raised text-fg-2 transition-colors duration-(--ui-dur-fast) ease-standard hover:bg-hover hover:text-fg-1 data-popup-open:bg-hover focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-45"
            >
                {avatar && failedAvatar !== avatar ? (
                    <img
                        src={avatar}
                        alt=""
                        width="32"
                        height="32"
                        className="size-full object-cover"
                        referrerPolicy="no-referrer"
                        onError={() => setFailedAvatar(avatar)}
                    />
                ) : (
                    <UserRound size={18} aria-hidden="true" />
                )}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={6} className="w-56">
                {user && (
                    <div data-slot="account-name" className="mb-1 border-b border-line px-2 pb-2 pt-1 text-ui-sm text-fg-2 [overflow-wrap:anywhere]">
                        {user.name}
                    </div>
                )}
                <DropdownMenuItem render={<a href="/account" className="no-underline" />}>
                    <UserRound />
                    {t('controls.account')}
                </DropdownMenuItem>
                {user && (
                    <DropdownMenuItem closeOnClick={false} disabled={busy} onClick={logout}>
                        <LogOut />
                        {t(busy ? 'controls.loggingOut' : 'controls.logout')}
                    </DropdownMenuItem>
                )}
                {error && (
                    <p data-slot="account-error" role="alert" className="px-2 py-1 text-ui-sm text-danger-ink">
                        {t('controls.logoutFailed')}
                    </p>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
