import type {RoomDocument} from '../../forge/room/room-library-model.ts';
import type {EditorContext} from '../../shared/editor/definition.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {XYZField} from '../../shared/ui/number-field.tsx';
import {PanelSection} from '../../shared/ui/panel-section.tsx';
import {PropertyRow, PropertyText} from '../../shared/ui/property-row.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {useRoomLiveTransforms, roomPoseFormat} from './room-live-transform.ts';
import {moverCount, moversCentre, shiftMovers, type Movers} from './room-selection-shift.ts';
import {roomCommandFailureText, runRoomSteps, transformSteps} from './room-command-run.ts';

/**
 * 多选或成组时的整体位置：这批对象原点的中心，填一个新中心，每件按同一个差平移。
 * 转动和缩放不做整体：每件的朝向各不相同，没有一个统一的数；这里直接说明，要改请单选一件。
 */
export function SelectionMove({context, movers, decorationKey}: {context: EditorContext<RoomDocument>; movers: Movers; decorationKey: (id: string) => string}) {
    const live = useRoomLiveTransforms();
    const document = context.document,
        centre = moversCentre(document, movers, live, decorationKey);
    if (!centre || !moverCount(movers)) return null;
    const move = (next: [number, number, number]) => {
        const base = moversCentre(context.latest(), movers);
        if (!base) return;
        const offset = next.map((value, axis) => value - base[axis]!) as [number, number, number];
        if (offset.every(value => value === 0)) return;
        let steps;
        try {
            steps = transformSteps(context.latest(), shiftMovers(context.latest(), movers, offset));
        } catch {
            notify(t('roomEditorPage.transformRejected'), {id: 'room-transform'});
            return;
        }
        const run = runRoomSteps(context, steps, {merge: 'selection-move'});
        if (run && !run.ok) notify(roomCommandFailureText(run, 'roomEditorPage.transformRejected'), {id: 'room-transform'});
    };
    return (
        <PanelSection title={t('roomEditorPage.selectionMove.title')}>
            <PropertyRow width="wide" label={t('roomEditorPage.positionMetres')} help={t('roomEditorPage.selectionMove.help')} data-room-transform="position">
                <XYZField inline value={centre} step={0.5} format={roomPoseFormat} deferred onCommit={context.seal} onValueChange={move} />
            </PropertyRow>
            <PropertyRow label={t('roomEditorPage.selectionMove.turnScale')}>
                <PropertyText>{t('roomEditorPage.selectionMove.noTurn')}</PropertyText>
            </PropertyRow>
        </PanelSection>
    );
}
