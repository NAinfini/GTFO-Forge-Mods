import {loungeGameRules, loungeScanSpot} from '../../forge/api-contract.ts';
import type {LoungeGeometry} from '../../forge/lounge/geometry.ts';
import type {LoungeNavigation} from '../../forge/lounge/navigation.ts';

/** The scan circle of `round` in world metres: its room, centre and radius. */
export function scanArea(geometry: LoungeGeometry, round: number) {
    const spot = loungeScanSpot(round),
        [u, v] = geometry.fromZoneLocal(spot.zone, spot.x, spot.y);
    return {zone: spot.zone, u, v, r: loungeGameRules.scanRadiusMeters};
}
/** Whether a floor point lies in the circle (and in its room). */
export function inScanArea(geometry: LoungeGeometry, area: ReturnType<typeof scanArea>, u: number, v: number) {
    return geometry.zoneAt(u, v) === area.zone && Math.hypot(u - area.u, v - area.v) <= area.r;
}
/** A free floor point inside the scan circle near its centre, spread by `salt` so people do not stack. */
export function scanSpot(geometry: LoungeGeometry, nav: LoungeNavigation, round: number, salt: number): [number, number] | null {
    const area = scanArea(geometry, round);
    for (let ring = 0; ring < 6; ring++)
        for (let k = 0; k < 8; k++) {
            const a = (((k + salt) % 8) / 8) * Math.PI * 2 + ring * 0.4,
                r = (ring / 7) * area.r;
            const u = area.u + Math.cos(a) * r,
                v = area.v + Math.sin(a) * r;
            if (nav.walkable(u, v)) return [u, v];
        }
    return null;
}
