import * as React from 'react';
import {Box} from 'lucide-react';
import {equipmentText} from './equipment-copy.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {cn} from '../../shared/lib/utils.ts';
import {componentValues} from '../../forge/equipment/workshop-data.ts';
import {PartHoverPreview, titleWhenClipped} from './workshop-parts.tsx';
import type {WorkshopCatalog, WorkshopPart, WorkshopSlot, WorkshopState, WorkshopTemplate} from './workshop-types.ts';

/** 大纲的根：整件装备。选中它，右栏编辑整件；作用范围写在 ? 里。 */
export function OutlineRoot({name, thumbnail, selected, onSelect}: {name: string; thumbnail?: string | null; selected: boolean; onSelect: () => void}) {
    return (
        <button
            type="button"
            data-assembly-root=""
            aria-pressed={selected}
            onClick={onSelect}
            title={equipmentText('wholeScope')}
            className={cn(
                'flex min-h-row w-full min-w-0 items-center gap-2 rounded-control px-2 py-1.5 text-left text-ui outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-accent',
                selected ? 'bg-accent-soft text-accent-soft-ink' : 'text-fg-1 hover:bg-hover'
            )}
        >
            {thumbnail ? (
                <img src={'/' + thumbnail} alt="" width={36} height={36} className="size-9 shrink-0 object-contain" />
            ) : (
                <Box aria-hidden="true" className="size-4 shrink-0" />
            )}
            <span className="min-w-0 truncate">{name}</span>
        </button>
    );
}

interface OutlineRowProps {
    rowKey: string;
    label: string;
    part: WorkshopPart | undefined;
    /** 第二行；不给就是零件名（空着写「空」）。 */
    value?: string;
    changed: boolean;
    active: boolean;
    hovered: boolean;
    disabled: boolean;
    /** 这件部件的模型读不出来：行尾亮红点。 */
    failed?: boolean;
    onSelect: (key: string) => void;
    onHighlight: (key: string | null) => void;
}

/** 大纲里的一行：部位、旧新加部件或模型附件共用。点行只选中，检查器里换零件。 */
export function OutlineRow({rowKey, label, part, value, changed, active, hovered, disabled, failed, onSelect, onHighlight}: OutlineRowProps) {
    const name = value ?? (part ? part.name : t('workshop.ui.emptySlot'));
    const row = React.useRef<HTMLDivElement>(null);
    return (
        <div
            ref={row}
            role="listitem"
            data-outline-row={rowKey}
            className={cn(
                'group/row grid min-w-0 items-center rounded-control transition-colors duration-(--ui-dur-fast) ease-standard',
                active ? 'bg-accent-soft' : hovered ? 'bg-hover' : 'hover:bg-hover'
            )}
            onPointerEnter={() => onHighlight(rowKey)}
            onPointerLeave={() => onHighlight(null)}
        >
            <button
                type="button"
                data-slot="part-button"
                id={'part-' + rowKey}
                aria-label={`${label}: ${name}` + (failed ? ' · ' + t('workshop.parts.loadFailed') : '')}
                aria-pressed={active}
                data-hovered={hovered || undefined}
                data-changed={changed || undefined}
                data-slot-failed={failed ? rowKey : undefined}
                disabled={disabled}
                onClick={() => onSelect(rowKey)}
                onFocus={() => onHighlight(rowKey)}
                onBlur={() => onHighlight(null)}
                className="grid w-full min-w-0 grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-2 rounded-control px-1.5 py-1 text-left outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-accent disabled:opacity-45"
            >
                <PartHoverPreview part={part} row={row}>
                    <span
                        className={cn(
                            'grid size-10 place-items-center overflow-hidden rounded-key p-0.5',
                            part ? 'bg-stage-3d' : 'border border-dashed border-line-strong'
                        )}
                    >
                        {part?.thumbnail && (
                            <img
                                src={part.thumbnail}
                                alt=""
                                width={36}
                                height={36}
                                decoding="async"
                                className="size-full object-contain object-center"
                                onError={event => {
                                    event.currentTarget.hidden = true;
                                }}
                            />
                        )}
                    </span>
                </PartHoverPreview>
                <span className="grid min-w-0">
                    <span className="truncate text-label text-fg-3">{label}</span>
                    <span
                        data-part-id={part?.key}
                        className={cn('truncate text-ui', part || value ? (active ? 'text-accent-soft-ink' : 'text-fg-1') : 'text-fg-4')}
                        onPointerEnter={titleWhenClipped(name)}
                    >
                        {name}
                    </span>
                </span>
                {failed ? (
                    <span
                        aria-label={t('workshop.parts.loadFailed')}
                        title={t('workshop.parts.loadFailed')}
                        role="img"
                        className="size-1.5 rounded-full bg-danger"
                    />
                ) : changed ? (
                    <span aria-label={t('workshop.diff.changed')} role="img" className="size-1.5 rounded-full bg-accent" />
                ) : (
                    <span />
                )}
            </button>
        </div>
    );
}
/** 每一类装备（枪、近战、工具、哨戒炮）在原版里装过零件的部位编号，按目录只算一次。 */
const usedComponents = new WeakMap<WorkshopCatalog, Map<WorkshopTemplate['kind'], ReadonlySet<number>>>();
function componentsOf(catalog: WorkshopCatalog, kind: WorkshopTemplate['kind']): ReadonlySet<number> {
    let byKind = usedComponents.get(catalog);
    if (!byKind) {
        byKind = new Map();
        usedComponents.set(catalog, byKind);
    }
    let used = byKind.get(kind);
    if (!used) {
        const found = new Set<number>();
        for (const template of catalog.templates)
            if (template.kind === kind) {
                try {
                    for (const {c} of componentValues(template.gear)) found.add(c);
                } catch {
                    /* 读不出零件表的模板不算 */
                }
            }
        used = found;
        byKind.set(kind, used);
    }
    return used;
}

/**
 * 这件装备用得上的部位：同一类原版装备装过零件的部位（枪没有工具的机身、握把、弹药、屏幕），加上这件现在装着零件的部位。
 * 其余部位不列成「未安装」，随机外观也不往上面装东西。
 */
export function applicableSlots(catalog: WorkshopCatalog, template: WorkshopTemplate, state: WorkshopState, slots: readonly WorkshopSlot[]): WorkshopSlot[] {
    const used = componentsOf(catalog, template.kind);
    return slots.filter(slot => used.has(slot.component) || state.parts[slot.key] != null);
}
