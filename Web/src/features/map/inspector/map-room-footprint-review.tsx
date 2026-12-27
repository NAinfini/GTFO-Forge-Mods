import {t} from '../../../shared/i18n/i18n.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {FieldHelp} from '../../../shared/ui/field-help.tsx';
import {roomFootprintIssues} from '../../../forge/map/map-room-footprint-review.ts';
import type {MapProject, NativeRoomTemplate} from '../../../forge/map/map-types.ts';
import {nativeRoomCenters} from '../../../forge/map/map-room-locators.ts';
import {roomCenterOf} from '../../../forge/map/map-view-frame.ts';
import type {MapSelection} from '../state/map-selection.ts';

/** A read-only footprint review. Selecting an issue reuses the ordinary inspector/reposition
 * tools; neither reviewing nor replacing a room changes any authored attachment position. */
export function RoomFootprintReview({
    project,
    templates,
    roomId,
    select
}: {
    project: MapProject;
    templates: readonly NativeRoomTemplate[];
    roomId: string;
    select: (selection: MapSelection) => void;
}) {
    const issues = roomFootprintIssues(project, roomCenterOf(project.rooms, nativeRoomCenters(templates)), roomId);
    // 没有要看的摆放就什么都不显示；检查范围说明只在有问题时放进 ⓘ。
    if (!issues.length) return null;
    return (
        <section className="grid gap-2" data-room-footprint-review="" aria-label={t('map.replacement.footprintTitle')}>
            <p className="m-0 flex items-center gap-1 text-ui-sm">
                {t('map.replacement.footprintCount', {count: issues.length})}
                <FieldHelp text={t('map.replacement.footprintHelp')} />
            </p>
            {issues.map(issue => (
                <div key={issue.key} className="grid gap-1" data-footprint-issue={issue.kind}>
                    <p className="text-ui-sm">
                        {t('map.replacement.object.' + issue.kind, issue.params as never)} · {t('map.replacement.footprint.' + issue.code)}
                    </p>
                    <Button size="sm" variant="secondary" onClick={() => select(issue.selection ?? {type: 'room', id: roomId, roomId})}>
                        {t(issue.selection ? 'map.replacement.selectObject' : 'map.replacement.selectRoom')}
                    </Button>
                    {!issue.selection && <p className="text-ui-sm text-fg-3">{t('map.replacement.noDirectRelocation')}</p>}
                </div>
            ))}
        </section>
    );
}
