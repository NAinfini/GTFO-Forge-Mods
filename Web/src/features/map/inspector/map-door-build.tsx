import {MapField} from './map-fields.tsx';
/** 门的建造设置在 Inspector 里的两处：入口门的“开局就开着 / 安全门装反”在门上，区域里弱门的锁在区域上。
 *  三项都由 Forge 地图模组在关卡生成时写进门，导出时写成包里的门建造文档。 */
import {t} from '../../../shared/i18n/i18n.ts';
import {setZoneDoorBuild, zoneHasEntranceGate, type WeakLockType} from '../../../forge/map/map-door-build.ts';
import type {MapZone} from '../../../forge/map/map-types.ts';
import type {MapState} from '../state/map-state.ts';

import {MapFieldHeading} from '../map-info.tsx';

const ts = (key: string) => t('mapShell.doorBuild.' + key);

/** 入口门：开局强开与安全门翻面。出生区域没有入口门，不显示。 */
export function DoorGateFields({store, zone}: {store: MapState; zone: MapZone}) {
    if (!zoneHasEntranceGate(zone)) return null;
    const build = zone.doorBuild ?? {};
    return (
        <section className="grid gap-1" data-door-build={zone.id}>
            <MapFieldHeading title={ts('title')} help={ts('help')} />
            <MapField
                control="map-door-build.doorBuild.openAtStart"
                value={build.openAtStart === true}
                onCommit={value =>
                    store.change(next => {
                        setZoneDoorBuild(next, zone.id, {openAtStart: value});
                    })
                }
            />
            <MapField
                control="map-door-build.doorBuild.flipSecurity"
                value={build.flipSecurity === true}
                onCommit={value =>
                    store.change(next => {
                        setZoneDoorBuild(next, zone.id, {flipSecurity: value});
                    })
                }
            />
        </section>
    );
}

/** 区域里的弱门（区域内部房间之间的小门）上什么锁；“游戏决定”就是不写。 */
export function ZoneWeakLockField({store, zone}: {store: MapState; zone: MapZone}) {
    const value = zone.doorBuild?.weakLock;
    return (
        <MapField
            control="map-door-build.doorBuild.weakLock"
            value={value === undefined ? '' : String(value)}
            onCommit={next =>
                store.change(project => {
                    setZoneDoorBuild(project, zone.id, {weakLock: next === '' ? null : (Number(next) as WeakLockType)});
                })
            }
        />
    );
}
