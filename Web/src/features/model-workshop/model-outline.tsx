import {Box, Copy, Trash2, TriangleAlert} from 'lucide-react';
import type {ComposedModel} from '../../forge/composed-model.ts';
import type {EditorContext} from '../../shared/editor/definition.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {Tree, useTreeHeight} from '../../shared/ui/tree.tsx';
import {Lamp} from '../../shared/ui/status-badge.tsx';

export interface ModelOutlineRow {
    id: string;
    name: string;
    /** Picture of the part's own model; null for a part the catalogue no longer shows. */
    thumbnail: string | null;
    /** The part cannot go into the game. */
    notInGame: boolean;
}

/** 零件树：一行一件，缩略图和名字，只用来选；属性在右栏，位置旋转大小在画布上拖。 */
export function ModelOutline({
    context,
    rows,
    failed,
    query,
    onDuplicate,
    onRemove
}: {
    context: EditorContext<ComposedModel>;
    rows: readonly ModelOutlineRow[];
    failed: ReadonlySet<string>;
    query: string;
    onDuplicate: () => void;
    onRemove: () => void;
}) {
    const [treeRef, treeHeight] = useTreeHeight();
    if (!rows.length)
        return (
            <p className="m-0 px-3 py-3 text-ui-sm text-fg-3" data-model-outline-empty="">
                {t('modelWorkshop.assemblyEmpty')}
            </p>
        );
    return (
        <div ref={treeRef} data-slot="model-outline" className="h-full min-h-0 min-w-0 px-1 pt-1">
            {treeHeight > 0 && (
                <Tree<ModelOutlineRow>
                    data={rows}
                    height={treeHeight}
                    label={t('modelWorkshop.outline')}
                    indent={14}
                    getId={row => row.id}
                    getLabel={row => row.name}
                    getIcon={row =>
                        row.thumbnail ? (
                            <img
                                src={row.thumbnail}
                                alt=""
                                width={18}
                                height={18}
                                loading="lazy"
                                decoding="async"
                                className="size-[18px] rounded-key bg-stage-3d object-contain"
                            />
                        ) : (
                            <Box />
                        )
                    }
                    getMeta={row =>
                        failed.has(row.id) ? (
                            <span
                                title={t('modelWorkshop.previewFailedPart')}
                                role="img"
                                aria-label={t('modelWorkshop.previewFailedPart')}
                                className="text-danger-ink"
                            >
                                <TriangleAlert className="size-3.5" />
                            </span>
                        ) : row.notInGame ? (
                            <span
                                title={t('modelWorkshop.runtimePending')}
                                role="img"
                                aria-label={t('modelWorkshop.runtimePending')}
                                data-model-not-in-game=""
                                className="flex items-center"
                            >
                                <Lamp tone="warn" />
                            </span>
                        ) : null
                    }
                    multiple
                    selectedIds={context.selection}
                    onSelectIds={ids => context.select(ids)}
                    searchTerm={query.trim()}
                    getMenu={() => [
                        {id: 'duplicate', label: t('modelWorkshop.duplicate'), icon: <Copy />, shortcut: 'Ctrl+D', run: onDuplicate},
                        'separator',
                        {id: 'remove', label: t('modelWorkshop.remove'), icon: <Trash2 />, danger: true, run: onRemove}
                    ]}
                    menuLabel={row => t('modelWorkshop.partMenu', {name: row.name})}
                />
            )}
        </div>
    );
}
