import {FileText, Hash, History, Moon, Package, Radio, Search, type LucideIcon} from 'lucide-react';
import {GuideTripMine, defenseIcons, mapObjectIcons, objectiveIcons, resourceIcons} from './guide-icons.ts';
import {bulkheadIcons} from './map-symbols.ts';
import type {Glyph} from './map-anim.ts';

/** 动画特效、教程物品与动画图例共用的一张图标表：同一种东西在地图、动画和图例里是同一个图标。 */
export const glyphIcons: Record<Glyph, LucideIcon> = {
    health: resourceIcons.health,
    ammo: resourceIcons.ammo,
    tool: resourceIcons.tool,
    disinfection: resourceIcons.disinfection,
    log: FileText,
    keycard: mapObjectIcons.keycard,
    'power-cell': mapObjectIcons.powerCell,
    'bulkhead-key': bulkheadIcons.key,
    'objective-item': Package,
    elevator: mapObjectIcons.elevator,
    extract: mapObjectIcons.extractElevator,
    warp: mapObjectIcons.warp,
    terminal: objectiveIcons.terminal,
    code: Hash,
    flask: objectiveIcons.hsu,
    reactor: objectiveIcons.reactor,
    uplink: Radio,
    blood: mapObjectIcons.bloodDoor,
    threat: mapObjectIcons.enemy,
    mine: GuideTripMine,
    search: Search,
    sleep: Moon,
    foam: defenseIcons.foam,
    sentry: defenseIcons.sentry,
    fog: mapObjectIcons.fogFull,
    lights: mapObjectIcons.lightsOff,
    checkpoint: History
};
