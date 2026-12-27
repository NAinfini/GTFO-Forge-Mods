// 选动作：三个来源。游戏：原版片段，运行时从游戏里读，不进包。我的：这台电脑上转好的动作，可以上传、可以发布到社区。社区：别人发布的。
import {useEffect, useMemo, useState} from 'react';
import {useQuery, useQueryClient} from '@tanstack/react-query';
import {Trash2, Upload} from 'lucide-react';
import {DialogShellBody, openDialogShell} from '../../shared/editor/dialog-shell.tsx';
import {useSession} from '../../shared/api/queries.ts';
import {failureText} from '../../shared/api/community-resources.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {confirm} from '../../shared/ui/alert-dialog.tsx';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {ListRow} from '../../shared/ui/list-row.tsx';
import {SearchInput} from '../../shared/ui/search-input.tsx';
import {SelectField} from '../../shared/ui/select.tsx';
import {Tabs, TabsList, TabsTrigger} from '../../shared/ui/tabs.tsx';
import {listAnimationLibrary, removeFromAnimationLibrary} from '../../shared/storage/animation-library.ts';
import {readCustomAnimation, type CustomAnimation} from '../../forge/custom-animation.ts';
import {enemyActionIsCustom, type EnemyActionChoice, type EnemyActionClip, type EnemyGameAction} from '../../forge/enemy/enemy-actions.ts';
import {showResourcePublishDialog} from '../../shared/editor/publish-consent.tsx';
import {publishLocalResource} from '../../shared/storage/work-resources.ts';
import {CommunityResourceList} from '../../shared/ui/community-resource-list.tsx';
import {showAnimationUploadDialog} from './animation-upload-dialog.tsx';

const text = (key: string, params?: Record<string, unknown>) => t('enemy.actionPicker.' + key, params);
const seconds = (value: number) => t('enemy.actions.seconds', {seconds: value.toFixed(1)});
const animationSeconds = (row: {frames: number; rate: number}) => seconds((row.frames - 1) * row.rate);
const libraryQuery = {queryKey: ['animation-library'], queryFn: listAnimationLibrary} as const;

type PickerTab = 'game' | 'mine' | 'community';
export interface ActionSourceEnemy {
    id: number;
    name: string;
    clips: readonly EnemyActionClip[];
}

export function showActionPickerDialog(options: {
    signal: AbortSignal;
    name: string;
    enemies: readonly ActionSourceEnemy[];
    enemy: number | null;
    current?: EnemyActionChoice;
    carried: readonly CustomAnimation[];
}): Promise<EnemyActionChoice | null> {
    return openDialogShell<EnemyActionChoice>(options.signal, finish => <ActionPicker {...options} finish={finish} />, {size: 'lg'});
}

function ActionPicker({
    name,
    enemies,
    enemy,
    current,
    carried,
    finish
}: {
    name: string;
    enemies: readonly ActionSourceEnemy[];
    enemy: number | null;
    current?: EnemyActionChoice;
    carried: readonly CustomAnimation[];
    finish: (choice: EnemyActionChoice | null) => void;
}) {
    useLanguage();
    const custom = enemyActionIsCustom(current) ? current : undefined;
    const [tab, setTab] = useState<PickerTab>(custom ? 'mine' : 'game'),
        [chosen, setChosen] = useState<EnemyActionChoice | null>(current ?? null);
    return (
        <DialogShellBody
            title={text('title', {name})}
            primary={{
                label: text('use'),
                disabled: !chosen,
                disabledReason: text('pickFirst'),
                onClick: () => {
                    if (chosen) finish(chosen);
                },
                data: {'data-action-picker-use': ''}
            }}
            bodyClassName="grid min-h-96 content-start gap-3"
        >
            <Tabs value={tab} onValueChange={value => setTab(value as PickerTab)} className="shrink-0">
                <TabsList aria-label={text('tabsLabel')}>
                    {(['game', 'mine', 'community'] as const).map(which => (
                        <TabsTrigger key={which} value={which} data-action-picker-tab={which}>
                            {text('tab.' + which)}
                        </TabsTrigger>
                    ))}
                </TabsList>
            </Tabs>
            {tab === 'game' && (
                <GamePanel
                    enemies={enemies}
                    enemy={enemy}
                    chosen={chosen && !enemyActionIsCustom(chosen) ? chosen.game : null}
                    onChoose={game => setChosen({game})}
                />
            )}
            {tab === 'mine' && <MinePanel carried={carried} chosen={enemyActionIsCustom(chosen) ? chosen.reference.id : null} onChoose={setChosen} />}
            {tab === 'community' && <CommunityPanel chosen={enemyActionIsCustom(chosen) ? chosen.reference.id : null} onChoose={setChosen} />}
        </DialogShellBody>
    );
}

function GamePanel({
    enemies,
    enemy,
    chosen,
    onChoose
}: {
    enemies: readonly ActionSourceEnemy[];
    enemy: number | null;
    chosen: EnemyGameAction | null;
    onChoose: (game: EnemyGameAction) => void;
}) {
    const [source, setSource] = useState(chosen?.enemy ?? enemy ?? enemies[0]?.id ?? 0),
        [search, setSearch] = useState(''),
        [category, setCategory] = useState('all');
    const clips = enemies.find(row => row.id === source)?.clips ?? [];
    const categories = useMemo(() => [...new Set(clips.map(clip => clip.category))].sort(), [clips]);
    const needle = search.trim().toLocaleLowerCase(),
        shown = clips.filter(clip => (category === 'all' || clip.category === category) && clip.clip.toLocaleLowerCase().includes(needle));
    return (
        <div className="grid min-h-0 gap-2" data-action-picker-panel="game">
            <div className="flex flex-wrap items-end gap-2">
                <SelectField
                    label={text('sourceEnemy')}
                    value={String(source)}
                    items={enemies.map(row => ({value: String(row.id), label: row.name}))}
                    className="min-w-44 flex-1"
                    onValueChange={value => setSource(Number(value))}
                />
                <SelectField
                    label={text('category')}
                    value={category}
                    items={[{value: 'all', label: text('categoryAll')}, ...categories.map(value => ({value, label: text('categoryName.' + value)}))]}
                    className="min-w-32"
                    onValueChange={setCategory}
                />
            </div>
            <SearchInput value={search} onValueChange={setSearch} label={text('search')} clearLabel={text('clearSearch')} />
            <p className="m-0 text-ui-sm text-fg-3">{text('gameNote')}</p>
            <div className="grid max-h-80 auto-rows-max gap-0.5 overflow-y-auto" data-action-game-list="">
                {shown.map(clip => (
                    <ListRow
                        key={clip.clip}
                        selected={chosen?.enemy === source && chosen.clip === clip.clip}
                        data-action-game-clip={clip.clip}
                        onClick={() => onChoose({enemy: source, clip: clip.clip})}
                        title={clip.clip}
                        secondary={text('categoryName.' + clip.category)}
                        trailing={seconds(clip.duration)}
                    />
                ))}
                {!shown.length && <p className="m-0 p-4 text-center text-ui-sm text-fg-3">{text('noMatch')}</p>}
            </div>
        </div>
    );
}

function MinePanel({carried, chosen, onChoose}: {carried: readonly CustomAnimation[]; chosen: string | null; onChoose: (animation: CustomAnimation) => void}) {
    const library = useQuery(libraryQuery),
        client = useQueryClient(),
        session = useSession().data;
    const [failure, setFailure] = useState<string | null>(null),
        [notice, setNotice] = useState<string | null>(null),
        [upload, setUpload] = useState<AbortController | null>(null);
    useEffect(() => () => upload?.abort(), [upload]);
    const refresh = () => client.invalidateQueries({queryKey: libraryQuery.queryKey});
    const stored = library.data ?? [],
        ids = new Set(stored.map(row => row.reference.id));
    const rows = [...stored, ...carried.filter(row => !ids.has(row.reference.id))];
    async function add() {
        const controller = new AbortController();
        setUpload(controller);
        setFailure(null);
        const made = await showAnimationUploadDialog(controller.signal);
        if (made) {
            await refresh();
            onChoose(made);
        }
    }
    async function publish(animation: CustomAnimation) {
        if (!session) return;
        const controller = new AbortController();
        setUpload(controller);
        setFailure(null);
        const rights = await showResourcePublishDialog(controller.signal, {name: animation.name, ...(animation.rights ? {stored: animation.rights} : {})});
        if (!rights) return;
        try {
            const {existing} = await publishLocalResource(
                'animation',
                animation as unknown as Record<string, unknown>,
                rights,
                session.csrf,
                controller.signal
            );
            await refresh();
            setNotice(text(existing ? 'publishedExisting' : 'published', {name: animation.name}));
        } catch (error) {
            setFailure(failureText(error));
        }
    }
    async function remove(animation: CustomAnimation) {
        await confirm({
            title: text('removeTitle', {name: animation.name}),
            message: text('removeBody'),
            confirmLabel: text('remove'),
            danger: true,
            onConfirm: async () => {
                try {
                    await removeFromAnimationLibrary(animation.reference.id);
                    await refresh();
                } catch (error) {
                    setFailure(failureText(error));
                }
            }
        });
    }
    return (
        <div className="grid min-h-0 gap-2" data-action-picker-panel="mine">
            <div>
                <Button variant="secondary" size="sm" data-action-upload="" onClick={() => void add()}>
                    <Upload />
                    {text('upload')}
                </Button>
            </div>
            {failure && <InlineNotice tone="danger" title={failure} />}
            {notice && <InlineNotice tone="ok" title={notice} />}
            <div className="grid max-h-80 auto-rows-max gap-0.5 overflow-y-auto">
                {rows.map(row => (
                    <ListRow
                        key={row.reference.id}
                        render={<div role="option" />}
                        selected={chosen === row.reference.id}
                        data-action-mine={row.reference.id}
                        onClick={() => onChoose(row)}
                        title={row.name}
                        secondary={animationSeconds(row)}
                        trailing={
                            ids.has(row.reference.id) && row.data ? (
                                <span className="flex gap-0.5">
                                    <IconButton
                                        size="icon-sm"
                                        variant="ghost"
                                        label={text('publish')}
                                        icon={<Upload />}
                                        disabled={!session}
                                        disabledReason={text('signInToPublish')}
                                        onClick={event => {
                                            event.stopPropagation();
                                            void publish(row);
                                        }}
                                    />
                                    <IconButton
                                        size="icon-sm"
                                        variant="ghost"
                                        label={text('remove')}
                                        icon={<Trash2 />}
                                        onClick={event => {
                                            event.stopPropagation();
                                            void remove(row);
                                        }}
                                    />
                                </span>
                            ) : undefined
                        }
                    />
                ))}
                {!rows.length && !library.isPending && (
                    <p className="m-0 p-4 text-center text-ui-sm text-fg-3" data-action-mine-empty="">
                        {text('mineEmpty')}
                    </p>
                )}
            </div>
        </div>
    );
}

function CommunityPanel({chosen, onChoose}: {chosen: string | null; onChoose: (animation: CustomAnimation) => void}) {
    const [search, setSearch] = useState('');
    return (
        <div className="grid min-h-0 gap-2" data-action-picker-panel="community">
            <SearchInput value={search} onValueChange={setSearch} label={text('search')} clearLabel={text('clearSearch')} />
            <div className="max-h-80 overflow-y-auto">
                <CommunityResourceList
                    kind="animation"
                    search={search}
                    label={text('tab.community')}
                    selected={chosen}
                    empty={text('communityEmpty')}
                    detail={row => [row.author, animationSeconds(row)].filter(Boolean).join(' · ')}
                    onSelect={row =>
                        onChoose(
                            readCustomAnimation({
                                reference: {id: row.id, revision: row.revision},
                                name: row.name,
                                frames: row.frames,
                                rate: row.rate,
                                bytes: row.bytes,
                                rights: row.rights,
                                data: ''
                            })
                        )
                    }
                />
            </div>
        </div>
    );
}
