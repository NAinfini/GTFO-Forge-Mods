import {useEffect, useMemo, useState} from 'react';
import {Copy, DoorOpen, FileDown, MapPinned, Trash2, UsersRound} from 'lucide-react';
import {t} from '../../shared/i18n/i18n.ts';
import {filterRoomRows, sortRoomTemplates, type RoomFilterOption, type RoomRow} from './room-editor-library.ts';
import {Button} from '../../shared/ui/button.tsx';
import {Empty} from '../../shared/ui/empty.tsx';
import {FilterBar} from '../../shared/ui/filter-bar.tsx';
import {SearchInput} from '../../shared/ui/search-input.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../shared/ui/toggle-group.tsx';
import {PreviewImage, WorksHome} from '../../shared/ui/works-home.tsx';
import type {RecycleBinSource, WorkRemoval} from '../../shared/ui/recycle-bin.tsx';

export interface RoomLibraryViewProps {
    rows: readonly RoomRow[];
    query: string;
    complex: string;
    environment: string;
    complexOptions: readonly RoomFilterOption[];
    environmentOptions: readonly RoomFilterOption[];
    busy: boolean;
    loading: boolean;
    error?: string;
    labelOption: (value: string) => string;
    onQueryChange: (value: string) => void;
    onComplexChange: (value: string) => void;
    onEnvironmentChange: (value: string) => void;
    onOpen: (row: RoomRow) => void;
    /** 点一张原版卡就用它开始；预览是另一个动作。 */
    onCreate: (row: RoomRow) => void;
    /** The page commands' starting points: every one, whatever the filters show now. */
    commandStart: (key: string, name?: string) => boolean;
    onPreview: (row: RoomRow) => void;
    onDelete: (row: RoomRow) => void;
    /** The same deletion as onDelete without the questions: site_delete asks for them itself. */
    removal: (row: RoomRow) => WorkRemoval;
    onCopy: (row: RoomRow) => void;
    /** The same copy as onCopy, rejecting with the reason instead of showing it (site_duplicate). */
    copyNow: (row: RoomRow) => Promise<void>;
    /** A backup or other file taken into the library, as a file dropped on the page is (site_import). */
    importFile: (file: File) => void;
    onRename: (row: RoomRow, name: string) => void;
    onReferences: (row: RoomRow) => void;
    onDownload: (row: RoomRow) => void;
    /** The same file as onDownload, rejecting with the reason instead of showing it (site_export). */
    onBackup: (row: RoomRow) => Promise<void>;
    /** 选择器「空白」页的卡片。 */
    blankStarts: React.ReactNode;
    onImport: () => void;
    onBrowseCommunity: () => void;
    /** 社区里还没有房间作品：按钮上直接这么写，不开空弹窗。 */
    communityEmpty: boolean;
    recycleBin?: {source: RecycleBinSource; onRestored: () => void};
}

const PAGE_SIZE = 24;

/** 卡片下的一行只写区域数和占地。 */
function rowMeta(row: RoomRow): string {
    return [
        row.areaCount === null ? null : t('roomEditorPage.areaCount', {count: row.areaCount}),
        row.footprint ? t('roomEditorPage.footprintShort', {x: Number(row.footprint[0].toFixed(1)), z: Number(row.footprint[1].toFixed(1))}) : null
    ]
        .filter(Boolean)
        .join(' · ');
}

/** 房间卡片的图：原版是发布的俯视缩略图，自己的房间是保存时截的图；都没有时显示一扇门。 */
const roomPicture = (row: RoomRow) => <PreviewImage src={row.thumbnail} placeholder={<DoorOpen aria-hidden="true" />} />;

/** 一排筛选芯片：前面是这排的名字，每个芯片带数量，再点一次取消。 */
function FilterChips({
    label,
    value,
    options,
    labelOption,
    onChange,
    data
}: {
    label: string;
    value: string;
    options: readonly RoomFilterOption[];
    labelOption: (value: string) => string;
    onChange: (value: string) => void;
    data: string;
}) {
    if (!options.length) return null;
    return (
        <div className="flex min-w-0 items-start gap-2" data-room-filter={data}>
            <span className="shrink-0 pt-1 text-label font-semibold text-fg-3">{label}</span>
            <ToggleGroup
                size="sm"
                aria-label={label}
                value={value ? [value] : []}
                onValueChange={next => onChange(next[0] ?? '')}
                className="flex min-w-0 flex-1 flex-wrap gap-1 border-0 bg-transparent p-0"
            >
                {options.map(option => (
                    <ToggleGroupItem
                        key={option.value}
                        value={option.value}
                        data-room-filter-value={option.value}
                        className="rounded-control border border-line px-2 data-pressed:border-accent-line"
                    >
                        {labelOption(option.value)}
                        <span className="font-mono text-eyebrow text-fg-3 tabular-nums">{option.count}</span>
                    </ToggleGroupItem>
                ))}
            </ToggleGroup>
        </div>
    );
}

export function RoomEditorLibraryView(props: RoomLibraryViewProps) {
    const {rows, query, complex, environment, busy, loading} = props;
    const [visible, setVisible] = useState(PAGE_SIZE);
    const [viewport, setViewport] = useState<HTMLDivElement | null>(null);
    const projects = useMemo(() => rows.filter(row => row.category === 'local'), [rows]);
    const templates = useMemo(() => rows.filter(row => row.category === 'native'), [rows]);
    const filteredTemplates = useMemo(
        () => sortRoomTemplates(filterRoomRows(templates, {category: 'native', query, complex, environment}), 'areas'),
        [templates, query, complex, environment]
    );
    const shownTemplates = filteredTemplates.slice(0, visible),
        filtered = !!query.trim() || !!complex || !!environment;
    // 原版名映射不到中文的选项不进芯片：芯片上不出现英文原名。
    const readable = (options: readonly RoomFilterOption[]) => options.filter(option => !/^[\x20-\x7e]+$/.test(props.labelOption(option.value)));
    useEffect(() => setVisible(PAGE_SIZE), [query, complex, environment]);
    useEffect(() => {
        const node = viewport;
        if (!node) return;
        const onScroll = () => {
            if (node.scrollTop + node.clientHeight >= node.scrollHeight - 280) setVisible(value => Math.min(filteredTemplates.length, value + PAGE_SIZE));
        };
        node.addEventListener('scroll', onScroll, {passive: true});
        return () => node.removeEventListener('scroll', onScroll);
    }, [viewport, filteredTemplates.length]);
    return (
        <WorksHome
            id="room"
            kind="room"
            data={{'data-room-library': 'true'}}
            title={t('site.room-editor')}
            commandStart={props.commandStart}
            busy={busy}
            loading={loading}
            error={props.error}
            templatesViewportRef={setViewport}
            recycleBin={props.recycleBin}
            blank={props.blankStarts}
            onImport={props.onImport}
            onDropFile={props.importFile}
            newLabel={t('roomEditorPage.startFromVanilla')}
            community={
                <div className="grid min-h-60 place-items-center">
                    <Button
                        variant="outline"
                        aria-live="polite"
                        data-room-community-empty={props.communityEmpty || undefined}
                        disabled={props.communityEmpty}
                        onClick={props.onBrowseCommunity}
                    >
                        <UsersRound />
                        {t(props.communityEmpty ? 'roomEditorPage.communityEmpty' : 'roomEditorPage.communityBrowse')}
                    </Button>
                </div>
            }
            works={projects.map(row => {
                // 读不出来的房间照样一张卡：写明原因，打不开、不能改名，只能删除。
                const unreadable = row.unreadable !== null;
                return {
                    // The room's own id, the one the editor opens and works list name.
                    key: row.roomId,
                    name: row.name,
                    sourcePublication: row.sourcePublication,
                    updatedAt: row.updatedAt,
                    metaMultiline: true,
                    media: roomPicture(row),
                    meta: unreadable ? (
                        <span className="block text-danger-ink" data-room-unreadable="">
                            {row.unreadable}
                        </span>
                    ) : (
                        <>{rowMeta(row) || t('roomEditorPage.thisDevice')}</>
                    ),
                    data: {'data-room-project': '', 'data-room-id': row.roomId},
                    unreadable: row.unreadable,
                    onOpen: unreadable ? undefined : () => props.onOpen(row),
                    onRename: unreadable ? undefined : (name: string) => props.onRename(row, name),
                    onBackup: unreadable ? undefined : () => props.onBackup(row),
                    onDuplicate: unreadable ? undefined : () => props.copyNow(row),
                    removal: props.removal(row),
                    actions: [
                        {
                            id: 'references',
                            label: t('site.worksUsedWhereAction'),
                            icon: <MapPinned />,
                            disabled: unreadable,
                            data: {'data-action': 'work-references'},
                            onSelect: () => props.onReferences(row)
                        },
                        {
                            id: 'copy',
                            label: t('site.worksCopy'),
                            icon: <Copy />,
                            disabled: unreadable,
                            data: {'data-action': 'copy-work'},
                            onSelect: () => props.onCopy(row)
                        },
                        {
                            id: 'download',
                            label: t('roomEditorPage.downloadRoomFile'),
                            icon: <FileDown />,
                            disabled: unreadable,
                            onSelect: () => props.onDownload(row)
                        },
                        {
                            id: 'delete',
                            label: t('roomEditorPage.deleteRoom'),
                            icon: <Trash2 />,
                            danger: true,
                            data: {'data-action': 'delete-work'},
                            onSelect: () => props.onDelete(row)
                        }
                    ]
                };
            })}
            templatesAside={
                <span className="font-mono text-label tabular-nums text-fg-3">
                    {t('roomEditorPage.filteredRoomCount', {shown: filteredTemplates.length, total: templates.length})}
                </span>
            }
            templatesToolbar={
                <FilterBar
                    search={
                        <SearchInput
                            value={query}
                            onValueChange={props.onQueryChange}
                            label={t('roomEditorPage.searchRooms')}
                            clearLabel={t('roomEditorPage.clearSearch')}
                            shortcutKey="/"
                            placeholder={t('roomEditorPage.searchRoomPlaceholder')}
                            className="w-full"
                        />
                    }
                    controls={
                        <>
                            <FilterChips
                                data="complex"
                                label={t('roomEditorPage.filterComplex')}
                                value={complex}
                                options={readable(props.complexOptions)}
                                labelOption={props.labelOption}
                                onChange={props.onComplexChange}
                            />
                            <FilterChips
                                data="environment"
                                label={t('roomEditorPage.filterStyle')}
                                value={environment}
                                options={readable(props.environmentOptions)}
                                labelOption={props.labelOption}
                                onChange={props.onEnvironmentChange}
                            />
                        </>
                    }
                    tags={[
                        ...(complex ? [{key: 'complex', label: props.labelOption(complex), onRemove: () => props.onComplexChange('')}] : []),
                        ...(environment ? [{key: 'environment', label: props.labelOption(environment), onRemove: () => props.onEnvironmentChange('')}] : [])
                    ]}
                    onClear={() => {
                        props.onComplexChange('');
                        props.onEnvironmentChange('');
                    }}
                />
            }
            templates={shownTemplates.map(row => ({
                key: row.key,
                title: row.name,
                meta: rowMeta(row) || t('roomEditorPage.unknownValue'),
                media: roomPicture(row),
                data: {'data-room-template': '', 'data-room-id': row.roomId},
                onUse: () => props.onCreate(row),
                onPreview: () => props.onPreview(row)
            }))}
            templatesEmpty={
                <Empty
                    className="min-h-52"
                    icon={<DoorOpen />}
                    title={t('roomEditorPage.noMatch')}
                    description={filtered ? t('roomEditorPage.tryClearingFilters') : undefined}
                />
            }
            templatesFooter={
                shownTemplates.length < filteredTemplates.length && (
                    <p className="py-4 text-center text-ui-sm text-fg-4" role="status">
                        {t('roomEditorPage.loadingMore')}
                    </p>
                )
            }
        />
    );
}
