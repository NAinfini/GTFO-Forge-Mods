import {t} from '../../shared/i18n/i18n.ts';
import {chipIcon, chipName} from './map-facts.ts';
import {formatNumber} from './map-format.ts';
import {keyJobUse, zoneTitle, type BulkheadKeyJob} from './map-model.ts';
import {bulkheadIcons} from './map-symbols.ts';
import type {MapStep} from './map-steps.ts';
import type {MapModel} from './map-types.ts';

/** 钥匙用途与物品拾取来自同一份路线推演，不改攻略源文字。 */
export function StepItemLines({model, step, jobs}: {model: MapModel; step: MapStep; jobs: readonly BulkheadKeyJob[]}) {
    const lines: {id: string; text: string; icon: typeof bulkheadIcons.key}[] = [];
    const zoneName = (address: string) => {
        const zone = model.byAddress.get(address)?.zone;
        return zone ? zoneTitle(zone) : t('levelGuide.levelGuideMap.detail.unknownZone');
    };
    for (const job of jobs) {
        if (job.pickup?.step === step.key)
            lines.push({
                id: 'take-key-' + job.key,
                icon: bulkheadIcons.key,
                text: t('levelGuide.keyJob.pickup', {zone: zoneName(job.pickup.zone), number: formatNumber(job.number), job: keyJobUse(job)})
            });
        const carry = step.motion.carries.find(entry => entry.id === 'bulkhead/' + job.key && entry.end !== null && entry.to);
        if (job.use?.step === step.key && carry) {
            const controller = model.bulkheadMarkers.find(marker => marker.address === job.use!.controller);
            lines.push({
                id: 'insert-key-' + job.key,
                icon: bulkheadIcons.dc,
                text: t('levelGuide.keyJob.insert', {
                    zone: zoneName(controller!.zone),
                    number: formatNumber(job.number),
                    job: job.use.layer
                        ? t('levelGuide.keyJob.open', {layer: t('levelGuide.levelGuideMap.layer.' + job.use.layer)})
                        : t('levelGuide.keyJob.insertJob')
                })
            });
        }
    }
    const picked = new Map<number, number>();
    for (const act of step.motion.acts) {
        for (const entry of act.gathered) picked.set(entry.item, (picked.get(entry.item) ?? 0) + entry.count);
        for (const id of act.found) {
            const carry = step.motion.carries.find(entry => entry.id === id && entry.start !== null);
            if (!carry || carry.kind === 'bulkhead-key') continue;
            const index = /^(?:cell|item)\/(\d+)\//.exec(id)?.[1];
            const chip =
                index === undefined
                    ? (model.chips.find(candidate => carry.hide.includes(candidate.address)) ??
                      model.chips.find(candidate => candidate.keyIdentity && id === 'keycard-' + candidate.keyIdentity.number))
                    : model.chips.find(candidate => candidate.itemIndex === Number(index));
            if (chip?.itemIndex !== undefined) picked.set(chip.itemIndex, (picked.get(chip.itemIndex) ?? 0) + 1);
        }
    }
    for (const [index, count] of picked) {
        // 路线按物品组推演拾取；任务位置未采集的物品组没有地图标记，名称与图标直接取物品组本身。
        const item = model.layout.items[index];
        if (!item) throw Error('Route picks up item group ' + index + ' that the level layout does not define');
        const chip = model.chips.find(candidate => candidate.itemIndex === index) ?? {
            kind: item.kind,
            ...(item.objectiveKind ? {objectiveKind: item.objectiveKind} : {}),
            itemIndex: index
        };
        lines.push({
            id: 'take-item-' + index,
            icon: chipIcon(chip, model.layout.items),
            text: t('levelGuide.itemFact.pickup', {
                name: chip.kind === 'power-cell' ? t('levelGuide.item.kind.power-cell') : chipName(chip, model.layout.items[index]),
                count: formatNumber(count)
            })
        });
    }
    for (const carry of step.motion.carries.filter(entry => entry.kind === 'power-cell' && entry.end !== null && entry.to)) {
        const receiver = model.chips.find(chip => chip.address === carry.receiver);
        if (receiver)
            lines.push({
                id: 'insert-item-' + carry.id,
                icon: chipIcon(receiver),
                text: t('levelGuide.itemFact.insert', {
                    name: t('levelGuide.item.kind.power-cell'),
                    target:
                        zoneName(receiver.zone) +
                        ' ' +
                        chipName(receiver, receiver.itemIndex === undefined ? undefined : model.layout.items[receiver.itemIndex])
                })
            });
    }
    return lines.length ? (
        <ul className="gm-pair-lines" data-guide-item-lines="">
            {lines.map(({id, text, icon: Glyph}) => (
                <li key={id} style={{'--c': 'var(--ui-info)'} as never}>
                    <Glyph aria-hidden="true" />
                    <span className="gm-pair-text">{text}</span>
                </li>
            ))}
        </ul>
    ) : null;
}
