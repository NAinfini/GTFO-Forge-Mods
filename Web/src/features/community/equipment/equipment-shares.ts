import type {EquipmentProject, WorkshopCatalog} from '../../../forge/equipment/workshop-data.ts';
import {formatNumber} from '../../../shared/i18n/format.ts';
import {isFiniteNumber} from '../../../forge/json.ts';

export interface GalleryStat {
    id: string;
    label: string;
    value: string;
}
/** Real authored/native values only. Load the workshop helpers after a visible card has its project and catalog. */
export async function galleryStats(catalog: WorkshopCatalog, project: EquipmentProject): Promise<GalleryStat[]> {
    const [workshop, items, tools, fields, copy] = await Promise.all([
        import('../../../forge/equipment/workshop-data.ts'),
        import('../../../forge/equipment/consumable-data.ts'),
        import('../../../forge/equipment/weapon-tool-fields.ts'),
        import('../../../forge/equipment/weapon-fields.ts'),
        import('../../../shared/i18n/i18n.ts')
    ]);
    const number = {format: (value: number) => formatNumber(value, {useGrouping: false, maximumSignificantDigits: 12})};
    const result: GalleryStat[] = [];
    const showTool = (behavior: string, item: number) => {
        for (const block of tools.toolBlocksFor(behavior))
            for (const field of block.fields) {
                if (result.length >= 6) return;
                const value = project.toolFields?.[block.block]?.[field.path] ?? tools.weaponToolOriginal(item, block.block, field)?.value;
                if (!isFiniteNumber(value)) continue;
                const shown = tools.toolFieldShown(field, value);
                if (!isFiniteNumber(shown)) continue;
                const unit = fields.weaponUnitText(field.unit);
                result.push({
                    id: block.block + '.' + field.path,
                    label: tools.weaponToolLabel(block.block, field.path),
                    value: number.format(shown) + (unit ? ' ' + unit : '')
                });
            }
    };
    if (workshop.isConsumableProject(project)) {
        const base = items.itemProjectBase(catalog, project.item);
        if (!base) return result;
        if (project.equipmentType === 'consumable') {
            const amount = items.consumableAmount(base, project);
            result.push({
                id: 'pickup-amount',
                label: copy.t('equipmentAuthoring.amount'),
                value: amount.min === amount.max ? number.format(amount.min) : number.format(amount.min) + '–' + number.format(amount.max)
            });
        }
        if (base.tool) showTool(base.tool, base.item);
        return result;
    }
    const template = catalog.templates.find(row => row.id === project.templateId);
    if (!template) return result;
    const stats = workshop.effectiveStats(template, project.stats);
    // Magazine parts change these two fields in the game; share the workshop's existing calculation.
    const [{weaponCalculationContext}, {gameClipSize}] = await Promise.all([
        import('../../workshop/weapon-context.ts'),
        import('../../workshop/weapon-calculator.ts')
    ]);
    const context = weaponCalculationContext(catalog, project, template);
    for (const field of workshop.statDefinitions()) {
        if (result.length >= 6) break;
        if (field.tier !== 'basic' || !workshop.statVisible(field, template, stats)) continue;
        let value = stats[field.key];
        if (workshop.statValueProblem(field, value)) continue;
        if (field.key === 'DefaultClipSize' || field.key === 'DefaultReloadTime') {
            if (context.error || !isFiniteNumber(value)) continue;
            value = field.key === 'DefaultClipSize' ? gameClipSize(value, context.clipMultiplier) : value * context.reloadMultiplier;
        }
        const shown =
            typeof value === 'boolean'
                ? copy.t(value ? 'workshop.diff.on' : 'workshop.diff.off')
                : field.type === 'enum'
                  ? workshop.statOptionLabel(field, value)
                  : isFiniteNumber(value)
                    ? number.format(value)
                    : undefined;
        if (shown === undefined) continue;
        const unit = fields.weaponUnitText(field.unit);
        result.push({id: field.key, label: workshop.statLabel(field), value: shown + (unit ? ' ' + unit : '')});
    }
    if (project.equipmentType === 'tool' && result.length < 6) {
        let behavior: string | undefined;
        try {
            behavior = workshop.equipmentBehavior(template).key;
        } catch {
            /* Unsupported native source remains unavailable. */
        }
        if (behavior) showTool(behavior, template.baseItem.persistentID);
    }
    return result;
}
