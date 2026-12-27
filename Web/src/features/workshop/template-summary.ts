import type {WorkshopTemplate} from '../../forge/equipment/workshop-data.ts';
import type {hackingToolBase} from '../../forge/equipment/consumable-data.ts';
import {toolBlocksFor, toolFieldShown, weaponToolOriginal} from '../../forge/equipment/weapon-tool-fields.ts';
import {isFiniteNumber} from '../../forge/json.ts';

export type TemplateCardCopyKey =
    | 'templatePurpose.tracker'
    | 'templatePurpose.cfoam'
    | 'templatePurpose.mine'
    | 'templatePurpose.sentryBurst'
    | 'templatePurpose.sentryAuto'
    | 'templatePurpose.sentrySniper'
    | 'templatePurpose.sentryShotgun'
    | 'templateStat.magazine'
    | 'templateStat.detectionRange'
    | 'templateStat.scanDistance'
    | 'templateStat.scanAngle'
    | 'templateStat.fullPressure'
    | 'templateStat.burstAmount'
    | 'templateStat.baseDamage'
    | 'templateStat.blastRadius'
    | 'templateStat.hackDuration';

export interface TemplateCardFact {
    label: TemplateCardCopyKey;
    value: number | readonly [number, number];
    unit?: 's' | 'm' | 'deg';
}
export interface TemplateCardSummary {
    title?: TemplateCardCopyKey;
    model?: string;
    facts: readonly TemplateCardFact[];
}

const purposeByInternalName: Readonly<Record<string, TemplateCardCopyKey>> = {
    Bio_Tracker: 'templatePurpose.tracker',
    Glue_distance: 'templatePurpose.cfoam',
    Mine_Deployer: 'templatePurpose.mine',
    SentryGun_Burst: 'templatePurpose.sentryBurst',
    SentryGun_Auto_staggering: 'templatePurpose.sentryAuto',
    SentryGun_Semi_Sniper: 'templatePurpose.sentrySniper',
    SentryGun_ShotgunSemi: 'templatePurpose.sentryShotgun'
};
const finite = (value: unknown) => (isFiniteNumber(value) ? value : undefined);
const present = <T>(value: T | undefined): value is T => value !== undefined;
const fact = (label: TemplateCardCopyKey, value: number | undefined, unit?: TemplateCardFact['unit']): TemplateCardFact | undefined =>
    value === undefined ? undefined : {label, value, ...(unit ? {unit} : {})};
const rangeFact = (label: TemplateCardCopyKey, minimum: number | undefined, maximum: number | undefined): TemplateCardFact | undefined =>
    minimum === undefined || maximum === undefined ? undefined : {label, value: [minimum, maximum]};

/** Reads a displayed tool value through the same field declaration and vanilla-value projection as the editor. */
function toolNumber(itemId: number, behavior: string, block: string, path: string): number | undefined {
    const field = toolBlocksFor(behavior)
        .find(entry => entry.block === block)
        ?.fields.find(entry => entry.path === path);
    if (!field) return undefined;
    const original = weaponToolOriginal(itemId, block, field);
    if (
        !original ||
        !['found-offline', 'found-ingame', 'from-code'].includes(original.status) ||
        (typeof original.value !== 'number' && typeof original.value !== 'string')
    )
        return undefined;
    return finite(toolFieldShown(field, original.value));
}

/** G02 facts for the audited Tool tab. Unknown or inapplicable values stay absent. */
export function toolTemplateCardSummary(template: WorkshopTemplate): TemplateCardSummary | undefined {
    const title = purposeByInternalName[template.internalName];
    if (!title) return undefined;
    const stats = template.stats as Record<string, unknown>,
        itemId = template.baseItem.persistentID;
    let facts: (TemplateCardFact | undefined)[];
    if (template.kind === 'sentry')
        facts = [
            fact('templateStat.magazine', finite(stats.DefaultClipSize)),
            fact('templateStat.detectionRange', finite(stats.Sentry_DetectionMaxRange), 'm')
        ];
    else if (template.internalName === 'Bio_Tracker')
        facts = [
            fact('templateStat.scanDistance', toolNumber(itemId, 'tracker', 'forge.vanilla.tool.enemy-scanner-tool', 'm_maxScanWorldRadius'), 'm'),
            fact('templateStat.scanAngle', toolNumber(itemId, 'tracker', 'forge.vanilla.tool.enemy-scanner-tool', 'm_scanConeDotMin'), 'deg')
        ];
    else if (template.internalName === 'Glue_distance')
        facts = [
            fact('templateStat.fullPressure', toolNumber(itemId, 'cfoam', 'forge.vanilla.tool.glue-gun', 'm_timeToMaxpressure'), 's'),
            rangeFact(
                'templateStat.burstAmount',
                toolNumber(itemId, 'cfoam', 'forge.vanilla.tool.glue-gun', 'm_burstShotsMin'),
                toolNumber(itemId, 'cfoam', 'forge.vanilla.tool.glue-gun', 'm_burstShotsMax')
            )
        ];
    else
        facts = [
            fact('templateStat.baseDamage', toolNumber(itemId, 'mine', 'forge.etc.MineDeployer', 'DamageMin')),
            fact('templateStat.blastRadius', toolNumber(itemId, 'mine', 'forge.etc.MineDeployer', 'Radius'), 'm')
        ];
    return {title, model: template.name, facts: facts.filter(present)};
}

/** The original hacking tool has one applicable authoring value, so its card shows one instead of inventing a second. */
export function hackingToolCardSummary(base: ReturnType<typeof hackingToolBase>): TemplateCardSummary | undefined {
    if (!base) return undefined;
    return {
        facts: [fact('templateStat.hackDuration', toolNumber(base.item, 'hacking', 'forge.vanilla.tool.hacking-tool', 'hackDuration'), 's')].filter(present)
    };
}
