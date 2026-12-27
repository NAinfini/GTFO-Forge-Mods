import {parseMapObjectAddress} from '../../forge/map-object-address.ts';
import type {PublicLevelLayout} from '../../forge/level-guide/guide-layout.ts';
import type {MapMechanism, MapRelation} from './map-types.ts';

/** 每个已配置终端一个节点，密码候选另用文档节点；地图没有房间坐标，不制造实际箱体或物品身份。 */
export function buildMapMechanisms(layout: PublicLevelLayout) {
    const markers: MapMechanism[] = [],
        relations: Omit<MapRelation, 'from' | 'to'>[] = [];
    const zones = new Set(layout.zones.map(zone => zone.address)),
        doors = new Set(layout.zones.flatMap(zone => (zone.door ? [zone.door.address] : [])));
    let passwordGroup = 0;
    for (const terminal of [...(layout.terminals ?? [])].sort((a, b) => a.address.localeCompare(b.address, 'en', {numeric: true}))) {
        const parsed = parseMapObjectAddress(terminal.address);
        if (!zones.has(terminal.zone) || (terminal.sourceKind === 'placement' && parsed?.category !== 'terminal')) continue;
        const certain = terminal.sourceKind === 'placement';
        markers.push({
            address: terminal.address,
            kind: 'terminal',
            zone: terminal.zone,
            point: {x: 0, y: 0},
            label: (certain ? 'T' : 'T?') + (terminal.slot + 1),
            certain,
            terminal
        });
        terminal.controls.forEach((control, index) => {
            if (control.target && doors.has(control.target))
                relations.push({
                    id: `terminal-control/${terminal.address}/${index}`,
                    source: terminal.address,
                    target: control.target,
                    certain,
                    kind: 'terminal',
                    conditional: !!control.condition
                });
        });
        terminal.password?.sourceGroups.forEach((group, groupIndex) => {
            passwordGroup++;
            // 有未解析候选时也不把余下唯一可见候选标为确定位置。
            const candidateZones = new Set(group.candidates.map(candidate => candidate.zone));
            group.candidates.forEach((candidate, candidateIndex) => {
                if (!candidate.zone || !zones.has(candidate.zone)) return;
                if (group.candidates.findIndex(other => other.zone === candidate.zone && other.terminal === candidate.terminal) !== candidateIndex) return;
                const address = `password-source/${terminal.address}/${groupIndex}/${candidateIndex}`;
                const certain = candidateZones.size === 1;
                markers.push({
                    address,
                    kind: 'password',
                    zone: candidate.zone,
                    point: {x: 0, y: 0},
                    label: 'PW' + passwordGroup,
                    certain,
                    terminal,
                    groupIndex,
                    candidateIndex
                });
                relations.push({id: 'password-link/' + address, source: address, target: terminal.address, certain, kind: 'password'});
            });
        });
    }
    return {markers, relations};
}
