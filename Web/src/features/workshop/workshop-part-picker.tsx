/** 换零件（检查器里原位展开的网格）与重选起始枪（选择器对话框）。 */
import * as React from 'react';
import {Box} from 'lucide-react';
import {AddPicker, type PickerCategory, type PickerItem} from '../../shared/ui/add-picker.tsx';
import {slotLooks} from '../../shared/visual/kinds.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {defaultEquipmentType, equipmentTypes} from '../../forge/equipment/workshop-data.ts';
import {equipmentTypeLabel} from './equipment-copy.ts';
import {partDisplayName, titleWhenClipped} from './workshop-parts.tsx';
import type {WorkshopCatalog, WorkshopPart, WorkshopTemplate} from './workshop-types.ts';

/** 检查器「零件」节里原位展开的零件网格：3 列真实缩略图，只列这个部位能装的零件，最后一格是「空」。
 *  悬停一张就在 3D 里临时换上（`onPreview`，不进撤销、不改选中），点一张装上并收起；Esc 只收起。 */
export function PartGrid({
    parts,
    current,
    vanilla,
    disabled,
    onPreview,
    onPick,
    onClose
}: {
    parts: readonly WorkshopPart[];
    current: string | null;
    vanilla: string | null;
    disabled: boolean;
    onPreview: (part: string | null | undefined) => void;
    onPick: (part: string | null) => void;
    onClose: () => void;
}) {
    const root = React.useRef<HTMLDivElement>(null);
    React.useEffect(() => {
        root.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
        return () => onPreview(undefined);
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    const choose = (part: string | null) => {
        onPreview(undefined);
        if (part !== current) onPick(part);
        onClose();
    };
    const card = (key: string | null, name: string, thumbnail: string | null | undefined, tag?: string) => (
        <button
            key={key ?? 'empty'}
            type="button"
            disabled={disabled}
            aria-pressed={key === current}
            onPointerEnter={() => onPreview(key)}
            onPointerLeave={() => onPreview(undefined)}
            onFocus={() => onPreview(key)}
            onBlur={() => onPreview(undefined)}
            onClick={() => choose(key)}
            className="group grid min-w-0 content-start gap-1 rounded-control border border-line bg-panel p-1 text-left outline-none hover:border-line-strong focus-visible:ring-2 focus-visible:ring-accent aria-pressed:border-accent aria-pressed:bg-accent-soft disabled:opacity-50"
        >
            <span className="relative grid aspect-[4/3] place-items-center overflow-hidden rounded-[3px] bg-raised">
                {thumbnail ? (
                    <img src={thumbnail} alt="" loading="lazy" className="size-full object-cover" />
                ) : (
                    <Box aria-hidden className="size-5 text-fg-3" />
                )}
                {tag && <span className="absolute top-1 left-1 rounded-[3px] bg-panel/85 px-1 text-ui-xs leading-4 text-fg-2">{tag}</span>}
            </span>
            <span className="truncate px-0.5 text-ui-sm text-fg-1" onPointerEnter={titleWhenClipped(name)}>
                {name}
            </span>
        </button>
    );
    return (
        <div
            ref={root}
            data-part-grid=""
            role="group"
            aria-label={t('workshop.parts.choose')}
            className="grid grid-cols-3 gap-1.5 pt-1"
            onKeyDown={event => {
                if (event.key === 'Escape') {
                    event.stopPropagation();
                    onPreview(undefined);
                    onClose();
                }
            }}
        >
            {parts.map(part => card(part.key, partDisplayName(part), part.thumbnail, part.key === vanilla ? t('workshop.parts.vanillaTag') : undefined))}
            {card(null, t('workshop.parts.empty'), null)}
        </div>
    );
}

/** 换原版模板（单选）：按装备用途分类，带缩略图；确认与保留作者内容由调用方做。 */
export function TemplatePickerDialog({
    catalog,
    current,
    open,
    onOpenChange,
    onPick
}: {
    catalog: WorkshopCatalog;
    current: number;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onPick: (template: WorkshopTemplate) => void;
}) {
    const typeOf = (template: WorkshopTemplate) => {
        try {
            return defaultEquipmentType(template).key;
        } catch {
            return null;
        }
    };
    const categories: PickerCategory[] = equipmentTypes
        .filter(type => catalog.templates.some(template => typeOf(template) === type.key))
        .map(type => {
            const look = slotLooks[type.key as keyof typeof slotLooks] ?? {icon: Box, tone: 'neutral' as const};
            return {id: type.key, label: equipmentTypeLabel(type.key), icon: look.icon, tone: look.tone};
        });
    const items = React.useMemo(
        () =>
            catalog.templates.flatMap(template => {
                const category = typeOf(template);
                return category
                    ? [
                          {
                              id: String(template.id),
                              category,
                              name: template.name,
                              thumbnail: template.thumbnail ? '/' + template.thumbnail : null,
                              keywords: '#' + template.id
                          } satisfies PickerItem
                      ]
                    : [];
            }),
        [catalog]
    ); // eslint-disable-line react-hooks/exhaustive-deps
    const own = catalog.templates.find(template => template.id === current);
    return (
        <AddPicker
            mode="choose"
            open={open}
            onOpenChange={onOpenChange}
            title={t('workshop.library.template')}
            categories={categories}
            items={items}
            memoryKey="workshop.template"
            initialCategory={own ? (typeOf(own) ?? undefined) : undefined}
            searchPlaceholder={t('workshop.library.templateSearch')}
            value={String(current)}
            onChoose={item => {
                const template = item && catalog.templates.find(entry => String(entry.id) === item.id);
                if (template && template.id !== current) onPick(template);
            }}
        />
    );
}
