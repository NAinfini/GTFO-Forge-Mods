import {t} from '../../../shared/i18n/i18n.ts';
import {objectiveZoneRoleLabelKey} from '../canvas/map-plan-objectives.ts';
import {objectiveTypeLabelKey} from '../../../forge/map/map-objective-zones.ts';
import {isObjectiveLocation, type PlanObjective} from '../../../forge/map/map-objective-zones.ts';

/** 每个区域只列它实际承担的角色。节点身份区分位置，选中身份仍指向同一项任务。 */
export function outlineObjectiveRows(objectives: readonly PlanObjective[], zoneId: string) {
    return objectives.flatMap(objective =>
        objective.zones
            .filter(zone => zone.zoneId === zoneId)
            .map(zone => {
                const typeKey = objectiveTypeLabelKey(objective.type),
                    name = typeKey ? t(typeKey) : t('mapGameUi.objectiveTypeMissing');
                return {
                    id: `objective:${objective.key}:${zoneId}:${zone.role}`,
                    selectionId: `objective:${objective.key}`,
                    key: objective.key,
                    role: zone.role,
                    primary: isObjectiveLocation(zone.role),
                    label: t('mapOutline.objectiveAtRole', {name, role: t(objectiveZoneRoleLabelKey(zone.role))})
                };
            })
    );
}
