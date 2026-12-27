import {localized, t} from '../../shared/i18n/i18n.ts';
import type {PublicText} from '../../forge/level-guide/guide-public.ts';
import type {Act} from './map-journey.ts';
import type {ActKind} from './map-scene.ts';
import type {MapModel} from './map-types.ts';
import type {MapStep} from './map-steps.ts';
import {isStaticZone} from './map-model.ts';

type Copy = (key: string, values?: Record<string, unknown>) => string;
type StepSuccess = {text: string; kinds: ActKind[]};

/** Result conditions use the selected route's actions, never words in its headline.
 * Copy is an explicit input so the same pure function serves both languages and tests. */
export function stepCardSuccess(step: MapStep, model: Pick<MapModel, 'layout' | 'chips'>, copy: Copy, language: string): StepSuccess {
    const message = (key: string, values: Record<string, unknown> = {}) => copy('levelGuide.stepCard.' + key, values);
    const commandName = (text: string) =>
        text.replace(/<([^<>\s]+)>/g, (_match, parameter: string) => '<' + copy('guideHome.command.placeholder.' + parameter) + '>');
    const zoneName = (address: string) => {
        const zone = model.layout.zones.find(zone => zone.address === address);
        return zone
            ? copy(
                  isStaticZone(zone) ? 'levelGuide.overview.dimension' : 'levelGuide.object.zone',
                  isStaticZone(zone) ? {dimension: zone.dimension} : {zone: zone.zone}
              )
            : '';
    };
    const itemName = (index: number) => {
        const item = model.layout.items[index];
        if (item?.kind === 'power-cell') return copy('levelGuide.item.kind.power-cell');
        return item?.objectiveKind
            ? copy('levelGuide.levelGuideMap.object.' + item.objectiveKind)
            : item?.item?.name || copy('levelGuide.item.kind.' + (item?.kind ?? 'objective-item'));
    };
    const foundName = (id: string) => {
        const pair = step.pairs.find(entry => entry.pair.kind + '-' + entry.pair.number === id)?.pair;
        if (pair)
            return pair.kind === 'bulkhead-key' ? message('bulkheadKey', {number: pair.number}) : copy('levelGuide.item.kind.' + pair.kind) + ' ' + pair.label;
        const carried = step.motion.carries.find(carry => carry.id === id);
        if (carried?.kind === 'ammo' || carried?.kind === 'tool') return message('loot.' + carried.kind);
        if (/^(?:cell|objective-cell)\//.test(id)) return copy('levelGuide.item.kind.power-cell');
        const item = /^(?:cell|item|objective-cell)\/(\d+)\//.exec(id);
        if (item) return itemName(Number(item[1]));
        const bulkhead = /^bulkhead\/(\d+)$/.exec(id);
        return bulkhead ? message('bulkheadKey', {number: Number(bulkhead[1]) + 1}) : message('carriedItem');
    };
    const results = new Map<string, {kind: ActKind; key: string; zone: string; values: Record<string, unknown>}>();
    const put = (id: string, act: Act, key: string, values: Record<string, unknown> = {}) => results.set(id, {kind: act.kind, key, zone: act.zone, values});
    for (const act of step.motion.acts) {
        if (act.nativeRound) {
            const native = act.nativeRound,
                objective = model.layout.objectiveRounds?.find(rounds => rounds.target === native.source);
            const name = message(objective?.type === 'TimedTerminalSequence' ? 'timed' : objective?.type?.includes('Uplink') ? 'uplink' : 'reactor');
            put('round/' + native.source, act, 'round.' + native.phase, {name, round: native.round, total: act.round?.total ?? objective?.rounds.length});
        } else if (act.kind === 'extract') put('extract', act, 'extract');
        else if (act.kind === 'scan')
            put(
                (act.opens === null ? 'scan/' : 'door-scan/') + (act.opens ?? act.scan?.filter ?? act.zone),
                act,
                act.opens === null ? 'scan' : 'doorScan',
                act.opens === null ? {} : {zone: act.opens}
            );
        else if (act.kind === 'objective') {
            const kind = act.objective === 'GatherTerminal' ? 'download' : act.objective === 'HSU_FindSample' ? 'sample' : 'device';
            if ((act.objective && act.objective !== 'GatherTerminal') || act.download)
                put('objective/' + act.zone, act, kind, act.download ? {count: act.download.completed, total: act.download.total} : {});
        } else if (act.kind === 'terminal') {
            if (act.alarmOff) put('terminal/' + act.zone, act, 'alarmOff');
            else if (act.verify) put('terminal/' + act.zone, act, 'verify');
            else if (act.operations?.length && !act.commandResults?.length) put('terminal/' + act.zone, act, 'terminal');
        }
        if (!act.nativeRound)
            for (const outcome of ['returned', 'accepted'] as const) {
                const accepted = act.commandResults?.filter(result => result.outcome === outcome).map(result => result.text) ?? [];
                if (accepted.length && !act.download)
                    put('command/' + act.zone + '/' + outcome, act, outcome === 'returned' ? 'query' : 'command', {
                        commands: accepted.map(commandName).join(' / ')
                    });
            }
        if (act.kind === 'carry' || act.kind === 'set-down') {
            const counts = new Map<string, number>();
            for (const id of act.carried ?? []) {
                const name = foundName(id);
                counts.set(name, (counts.get(name) ?? 0) + 1);
            }
            const names = [...counts].map(([name, count]) => name + (count > 1 ? ' ×' + count : '')).join(t('glance.listSeparator', {}, language));
            if (names) put(act.kind + '/' + act.zone + '/' + act.players.join(','), act, act.kind === 'carry' ? 'carry' : 'setDown', {name: names});
        }
        for (const gathered of act.gathered)
            put('item/' + gathered.item, act, 'gathered', {name: itemName(gathered.item), count: gathered.count, total: gathered.total});
        const found = new Map<string, number>();
        for (const id of act.found) {
            const carry = step.motion.carries.find(carry => carry.id === id);
            if (carry?.end !== null && carry?.end !== undefined) continue;
            const name = foundName(id);
            found.set(name, (found.get(name) ?? 0) + 1);
        }
        for (const [name, count] of found) put('found/' + act.zone + '/' + name, act, 'pickup', {name, count});
    }
    for (const carry of step.motion.carries) {
        if (carry.end === null || !carry.to) continue;
        const receiver = model.chips.find(chip => chip.address === carry.receiver);
        const zone =
            receiver?.zone ??
            step.motion.acts.find(act => act.kind === 'insert' && Math.hypot(act.center.x - carry.to!.x, act.center.y - carry.to!.y) < 1)?.zone;
        const act = step.motion.acts.find(act => act.kind === 'insert' && act.zone === zone);
        if (carry.endState === 'inserted' && act) {
            const name = carry.kind === 'power-cell' ? copy('levelGuide.item.kind.power-cell') : foundName(carry.id);
            const target =
                receiver?.generatorIndex !== undefined
                    ? copy('levelGuide.levelGuideMap.object.generatorNumber', {number: receiver.generatorIndex + 1})
                    : receiver?.itemIndex !== undefined
                      ? itemName(receiver.itemIndex)
                      : message('receiver');
            put('insert/' + carry.id, act, 'insert', {name, target});
        } else if (carry.endState === 'set-down' && !['keycard', 'bulkhead-key'].includes(carry.kind)) {
            const act = step.motion.acts.find(act => act.kind === 'set-down' && act.carried?.includes(carry.id));
            if (act) put('set-down/' + carry.id, act, 'setDown', {name: foundName(carry.id)});
        }
    }
    if (!results.size) {
        const act = [...step.motion.acts]
            .reverse()
            .find(act => (act.kind === 'collect' ? act.loot.length > 0 : ['clear', 'sneak', 'entry', 'blood', 'warp'].includes(act.kind)));
        if (act)
            put(
                'final',
                act,
                act.kind,
                act.kind === 'warp' && act.warp
                    ? {place: zoneName(act.warp.to)}
                    : act.kind === 'collect'
                      ? {names: [...new Set(act.loot)].map(kind => message('loot.' + kind)).join(' / ')}
                      : {}
            );
    }
    if (!results.size || [...results.values()].every(result => result.key === 'query'))
        for (const act of step.motion.acts.filter(act => act.kind === 'arrive' || act.kind === 'stay'))
            put(act.kind + '/' + act.zone + '/' + act.players.join(','), act, act.door ? act.kind + 'Door' : act.kind, {
                players:
                    act.players.length === 4 ? message('allPlayers') : act.players.map(player => 'P' + player).join(t('glance.listSeparator', {}, language)),
                zone: model.layout.zones.find(zone => zone.door?.address === act.door)?.zone
            });
    const primary = [...results].filter(([id]) => !id.startsWith('door-scan/'));
    const values = primary.length ? primary.map(([, value]) => value) : [...results.values()];
    const groups = new Map<string, typeof values>();
    for (const value of values) {
        const group = [
            value.kind,
            value.key,
            value.zone,
            value.key === 'pickup' ? value.values.count : value.key === 'insert' ? value.values.name : JSON.stringify(value.values)
        ].join('|');
        groups.set(group, [...(groups.get(group) ?? []), value]);
    }
    const compact = (names: string[]) => {
        const unique = [...new Set(names)],
            parts = unique.map(name => /^(.*?)([\d①②③④⑤⑥⑦⑧⑨⑩]+)$/.exec(name));
        return parts.every(part => part && part[1] === parts[0]![1])
            ? parts[0]![1] + parts.map(part => part![2]).join(t('glance.listSeparator', {}, language))
            : unique.join(t('glance.listSeparator', {}, language));
    };
    const sentences = [...groups.values()].map(group => {
        const first = group[0]!,
            values = {...first.values};
        if (first.key === 'pickup')
            values.name = compact(group.map(value => String(value.values.name))) + (Number(values.count) > 1 ? ' ×' + values.count : '');
        if (first.key === 'insert') values.target = compact(group.map(value => String(value.values.target)));
        return message(first.key, {place: zoneName(first.zone), ...values});
    });
    return {
        text: sentences.length ? message('success', {result: sentences.join(message('separator'))}) : '',
        kinds: [...new Set(values.map(value => value.kind))]
    };
}

/** Authored, step-specific result notes remain in the catalog. They are shown with
 * the derived condition; template removal is a source edit, not a render filter. */
export function stepCardBody(text: PublicText | null, language: string): string {
    return text ? localized(text, language).split('\n').slice(1).join('\n') : '';
}
