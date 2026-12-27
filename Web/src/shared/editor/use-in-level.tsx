import {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {useRouter} from '@tanstack/react-router';
import {ArrowLeft, ChevronDown, MapPinPlus} from 'lucide-react';
import {t} from '../i18n/i18n.ts';
import {useLanguage} from '../i18n/use-language.ts';
import {parseUrlSearch} from '../lib/url-search.ts';
import {openLibraryDocuments} from '../storage/document-library.ts';
import type {DocumentStore} from '../storage/document-store.ts';
import type {MapRundown} from '../../forge/map/map-document.ts';
import {Button} from '../ui/button.tsx';
import {DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuActionItems, type MenuAction} from '../ui/menu.tsx';
import {SelectField} from '../ui/select.tsx';
import {PropertyRow} from '../ui/property-row.tsx';
import {RadioGroup, RadioGroupItem} from '../ui/radio-group.tsx';
import {notify} from '../ui/toast.tsx';
import {DialogShellBody, openDialogShell} from './dialog-shell.tsx';
import {EditorReactContext, InternalsContext} from './context.ts';
import {levelPurposes, localEditorUrl, useInLevelUrl, type LevelWork, type LevelPurpose} from './use-in-level-intent.ts';
import {errorMessage, isFiniteNumber} from '../../forge/json.ts';

export const useLevelText = (key: string, params?: Record<string, unknown>) => t('useInLevel.' + key, params);
export interface LevelPurposeOption {
    value: LevelPurpose;
    reason?: string;
}
interface UseOptions {
    work: LevelWork;
    signal: AbortSignal;
    back: string;
    purposes?: readonly LevelPurposeOption[];
}
/** 打开选关对话框，选定后跳到该关的编辑页。 */
export async function placeInLevel(router: ReturnType<typeof useRouter>, options: UseOptions): Promise<void> {
    const href = await openDialogShell<string>(options.signal, (finish, signal) => <ChooseLevel {...options} signal={signal} finish={finish} />, {size: 'md'});
    if (href && !options.signal.aborted) {
        const url = new URL(href, location.origin);
        await router.navigate({to: url.pathname, search: parseUrlSearch(url.search) as never});
    }
}
function ChooseLevel({work, back, purposes, signal, finish}: UseOptions & {finish: (href: string | null) => void}) {
    useLanguage();
    const [rows, setRows] = useState<{key: string; name: string}[]>([]),
        [rundown, setRundown] = useState<MapRundown | null>(null),
        [key, setKey] = useState(''),
        [level, setLevel] = useState('');
    const options: readonly LevelPurposeOption[] = purposes ?? levelPurposes[work.kind].map(value => ({value}));
    const [purpose, setPurpose] = useState<LevelPurpose | ''>(options.find(row => !row.reason)?.value ?? ''),
        [busy, setBusy] = useState(true),
        [error, setError] = useState('');
    const library = useRef<DocumentStore<MapRundown> | null>(null),
        request = useRef(0);
    useEffect(() => {
        let live = true;
        void openLibraryDocuments('rundown')
            .then(async store => {
                if (!live) {
                    store.close();
                    return;
                }
                library.current = store;
                const rows = (await store.list()).filter(row => !row.error);
                if (!live) return;
                setRows(rows.map(row => ({key: row.key, name: row.name})));
                // 只有一套关卡时不让作者再点一次去选它。
                if (rows.length === 1) void select(rows[0]!.key);
            })
            .catch(error => {
                if (live) setError(String(error instanceof Error ? error.message : error));
            })
            .finally(() => {
                if (live) setBusy(false);
            });
        return () => {
            live = false;
            library.current?.close();
            library.current = null;
        };
    }, []);
    async function select(key: string) {
        const ticket = ++request.current;
        setKey(key);
        setRundown(null);
        setLevel('');
        setError('');
        if (!key) return;
        setBusy(true);
        try {
            const value = await library.current?.get(key, {reload: true});
            if (signal.aborted || ticket !== request.current) return;
            if (!value) throw Error(useLevelText('missing'));
            setRundown(value);
            setLevel(value.expeditions[0]?.id ?? '');
        } catch (error) {
            if (!signal.aborted && ticket === request.current) setError(errorMessage(error));
        } finally {
            if (!signal.aborted && ticket === request.current) setBusy(false);
        }
    }
    // A failed read is a toast, not a banner in the form; the primary button stays off until a set and level are chosen.
    useEffect(() => {
        if (error) notify(error, {id: 'use-in-level'});
    }, [error]);
    const reason = options.find(row => row.value === purpose)?.reason;
    const levels = rundown?.expeditions ?? [];
    return (
        <DialogShellBody
            title={work.name + ' · ' + useLevelText('use')}
            footer
            onCancel={() => finish(null)}
            note={!busy && !rows.length ? useLevelText('noLevels') : undefined}
            primary={{
                label: useLevelText('continue'),
                disabled: busy || !rundown || !level || !purpose || !!reason,
                onClick: () => {
                    if (purpose) finish(useInLevelUrl(key, level, {work, purpose, back}));
                },
                data: {'data-use-level-continue': ''}
            }}
        >
            <div className="grid min-w-0 gap-1" data-use-level-chooser="" aria-busy={busy}>
                <PropertyRow label={useLevelText('rundown')}>
                    <SelectField
                        inline
                        label={useLevelText('rundown')}
                        value={key}
                        disabled={busy || !rows.length}
                        onValueChange={value => void select(value)}
                        items={[{value: '', label: useLevelText('choose')}, ...rows.map(row => ({value: row.key, label: row.name}))]}
                    />
                </PropertyRow>
                <PropertyRow label={useLevelText('level')}>
                    <SelectField
                        inline
                        label={useLevelText('level')}
                        value={level}
                        disabled={busy || !rundown}
                        onValueChange={setLevel}
                        items={[
                            ...(rundown ? [] : [{value: '', label: useLevelText('chooseFirst')}]),
                            ...levels.map(row => ({value: row.id, label: row.project.name}))
                        ]}
                    />
                </PropertyRow>
                {options.length > 1 ? (
                    <RadioGroup
                        value={purpose}
                        onValueChange={value => setPurpose(value as LevelPurpose)}
                        aria-label={useLevelText('purpose')}
                        className="mt-2 w-full gap-1"
                    >
                        {options.map(row => (
                            <label
                                key={row.value}
                                title={row.reason}
                                className={'flex min-h-8 items-start gap-2 text-ui text-fg-1' + (row.reason ? ' opacity-60' : '')}
                            >
                                <RadioGroupItem value={row.value} disabled={!!row.reason} data-use-level-purpose={row.value} className="mt-1" />
                                <span className="min-w-0">
                                    <span>{useLevelText('purpose.' + row.value)}</span>
                                    {row.reason && <span className="block text-ui-sm text-fg-3">{row.reason}</span>}
                                </span>
                            </label>
                        ))}
                    </RadioGroup>
                ) : (
                    <PropertyRow label={useLevelText('purpose')}>
                        <span className="min-w-0 text-right text-ui text-fg-1" data-use-level-purpose={options[0]?.value}>
                            {options[0] && useLevelText('purpose.' + options[0].value)}
                        </span>
                    </PropertyRow>
                )}
                {options.length === 1 && reason && <p className="m-0 text-ui-sm text-fg-3">{reason}</p>}
                <p className="m-0 mt-2 text-ui-sm text-fg-3">
                    {useLevelText(work.kind === 'gear' && purpose === 'equipment' ? 'liveEquipment' : work.kind === 'model' ? 'followsModel' : 'locked')}
                </p>
            </div>
        </DialogShellBody>
    );
}

/** 「用于关卡 ▾」下拉里的一项。不给 `run` 的那一项走内置的选关流程（选 Rundown、关卡与用途，再跳到地图工坊），
 *  与单按钮形态点下去一样；其余项由调用方自己做（「放进当前关卡」「复制引用」……）。`reason`/`reasonDetail` 同菜单行的规矩。 */
export type UseInLevelMenuItem = Omit<MenuAction, 'run' | 'danger'> & {run?: () => void | Promise<void>};

// ---- 顶栏里「放进关卡…」的位置 ----
// 顶栏只有一个「用在哪 N」：同一处工具条里的 UseInLevelButton 不单独占按钮，而是画进 WhereUsed 浮层的底部。
// 外壳用 PlaceInLevelSlot 包住工坊工具条；按钮挂在工具条里（返回时恢复选中与视角、浮层关上后选关对话框仍在都要它一直在），
// 只把看得见的那颗按钮通过 portal 放进浮层，浮层关着时不画。
interface PlaceSlot {
    host: HTMLElement | null;
    setHost: (node: HTMLElement | null) => void;
    claimed: boolean;
    claim: () => () => void;
}
const PlaceSlotContext = createContext<PlaceSlot | null>(null);
export function PlaceInLevelSlot({children}: {children: ReactNode}) {
    const [host, setHost] = useState<HTMLElement | null>(null),
        [claims, setClaims] = useState(0);
    const claim = useCallback(() => {
        setClaims(count => count + 1);
        return () => setClaims(count => count - 1);
    }, []);
    const value = useMemo(() => ({host, setHost, claimed: claims > 0, claim}), [host, claims, claim]);
    return <PlaceSlotContext value={value}>{children}</PlaceSlotContext>;
}
/** WhereUsed 浮层底部那一格的 ref；工具条里没有「放进关卡」时是 null（不画分隔线）。 */
export function usePlaceInLevelHost(): ((node: HTMLElement | null) => void) | null {
    const slot = useContext(PlaceSlotContext);
    return slot?.claimed ? slot.setHost : null;
}

export function UseInLevelButton({
    prepare,
    purposes,
    disabledReason,
    selection,
    onRestore,
    restoreReady = true,
    menu
}: {
    prepare: () => Promise<LevelWork>;
    purposes?: readonly LevelPurposeOption[];
    disabledReason?: string;
    selection?: readonly string[];
    onRestore?: (selection: readonly string[]) => void;
    restoreReady?: boolean;
    /** 给了就是下拉形态：按钮「放进关卡 ▾」打开这些项；不给是单按钮。 */
    menu?: readonly UseInLevelMenuItem[];
}) {
    const router = useRouter(),
        context = useContext(EditorReactContext),
        internals = useContext(InternalsContext),
        [busy, setBusy] = useState(false),
        lifetime = useRef<AbortController | null>(null),
        restored = useRef(false);
    const slot = useContext(PlaceSlotContext),
        claim = slot?.claim;
    useEffect(() => claim?.(), [claim]);
    useEffect(() => {
        const own = new AbortController();
        lifetime.current = own;
        return () => own.abort();
    }, []);
    useEffect(() => {
        if (!restoreReady || restored.current || (!context && !onRestore) || (internals && !internals.viewportLayoutReady)) return;
        const raw = new URLSearchParams(location.search).get('workReturn');
        if (!raw || raw.length > 20000) return;
        try {
            const state = JSON.parse(raw);
            if (!Array.isArray(state.selection) || !state.selection.every((id: unknown) => typeof id === 'string')) return;
            // 这一帧真的跑了才算恢复过：首屏几帧里再重渲一次会取消它，下一次 effect 要重新排。
            const frame = requestAnimationFrame(() => {
                restored.current = true;
                context?.select(state.selection);
                onRestore?.(state.selection);
                if (state.view !== undefined) internals?.restoreView?.(state.view);
                const elements = document.querySelectorAll<HTMLElement>('[data-slot="scroll-area-viewport"]');
                if (Array.isArray(state.scroll))
                    state.scroll.forEach((value: unknown, index: number) => {
                        if (isFiniteNumber(value) && elements[index]) elements[index].scrollTop = value;
                    });
            });
            return () => cancelAnimationFrame(frame);
        } catch {
            /* 地址里的返回状态损坏：按没有可恢复的状态处理 */
        }
    }, [context, internals?.viewportLayoutReady, onRestore, restoreReady]);
    async function run() {
        const signal = lifetime.current?.signal;
        if (!signal || busy) return;
        setBusy(true);
        try {
            if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
            const state = {
                selection: selection ?? context?.selection ?? [],
                view: internals?.captureView?.(),
                scroll: [...document.querySelectorAll<HTMLElement>('[data-slot="scroll-area-viewport"]')].map(element => element.scrollTop)
            };
            const work = await prepare();
            if (signal.aborted) return;
            const back = new URL(location.href);
            back.searchParams.delete('useInLevel');
            back.searchParams.set('workReturn', JSON.stringify(state));
            await placeInLevel(router, {work, purposes, signal, back: back.pathname + back.search + back.hash});
        } catch (error) {
            if (!signal.aborted) notify(errorMessage(error), {id: 'use-in-level'});
        } finally {
            if (!signal.aborted) setBusy(false);
        }
    }
    if (menu) {
        const pick = async (item: UseInLevelMenuItem) => {
            if (!item.run) {
                await run();
                return;
            }
            try {
                await item.run();
            } catch (error) {
                notify(errorMessage(error), {id: 'use-in-level'});
            }
        };
        return placed(
            <span title={disabledReason} className="inline-flex" tabIndex={disabledReason ? 0 : undefined}>
                <DropdownMenu>
                    <DropdownMenuTrigger
                        disabled={busy || !!disabledReason}
                        render={
                            <Button variant="ghost" size="sm" data-use-in-level="" data-use-in-level-menu="">
                                <MapPinPlus />
                                {t('editorShell.placeInLevel')}
                                <ChevronDown />
                            </Button>
                        }
                    />
                    <DropdownMenuContent align="end">
                        <MenuActionItems actions={menu.map(item => ({...item, run: () => void pick(item)}))} />
                    </DropdownMenuContent>
                </DropdownMenu>
            </span>
        );
    }
    return placed(
        <span title={disabledReason} className="inline-flex" tabIndex={disabledReason ? 0 : undefined}>
            <Button variant="ghost" size="sm" data-use-in-level="" disabled={busy || !!disabledReason} onClick={() => void run()}>
                <MapPinPlus />
                {t('editorShell.placeInLevel')}
            </Button>
        </span>
    );
    function placed(button: ReactNode) {
        return slot ? (slot.host ? createPortal(button, slot.host) : null) : button;
    }
}
export function UseInLevelReturn({back}: {back: string}) {
    return localEditorUrl(back) ? (
        <Button variant="outline" size="sm" nativeButton={false} render={<a href={back} />} data-use-level-return="">
            <ArrowLeft />
            {useLevelText('return')}
        </Button>
    ) : null;
}
