import type {RoomDocument} from '../../forge/room/room-library-model.ts';
import type {EditorContext} from '../../shared/editor/definition.ts';
import {PanelBody, PanelSection} from '../../shared/ui/panel-section.tsx';
import {AttachmentTransformFields} from '../../shared/editor/model-attachment-fields.tsx';
import {RoomSurfaceSection} from './room-part-look.tsx';
import {decorationScenePart, useRoomLiveTransforms} from './room-live-transform.ts';
import {runRoomSteps} from './room-command-run.ts';
import {FieldRow} from '../../shared/editor/field-control.tsx';
import {Switch} from '../../shared/ui/switch.tsx';
import {t} from '../../shared/i18n/i18n.ts';
import * as React from 'react';
import type {ModelAttachmentSource} from '../../forge/model-assembly.ts';
import {loadImportedModel} from '../../shared/storage/imported-models.ts';

// 装饰模型默认只改房间的外形，打开「撞得上」后带上模型自己的碰撞：结构树里列出它们，点一个就在画布和右栏里选中它（拖动或填数改位置）。
// 导入模型的碰撞只来自它自带的碰撞形状（源文件里 COL_ 开头的节点）；没有的那件打开也不挡人，开关下面写明。

/** How many of the placement's imported parts carry no collision shape, read from this device's library: null while unknown or when
 *  the model has no imported part. */
function useImportedPartsWithoutCollision(source: ModelAttachmentSource | undefined): number | null {
    const references =
            source?.kind === 'composed' ? source.snapshot.parts.flatMap(part => (part.source.kind === 'imported' ? [part.source.reference] : [])) : [],
        key = references.map(reference => reference.id + '@' + reference.revision).join(',');
    const [missing, setMissing] = React.useState<number | null>(null);
    React.useEffect(() => {
        setMissing(null);
        if (!references.length) return;
        let alive = true;
        void Promise.all(references.map(reference => loadImportedModel(reference))).then(
            models => {
                if (alive && models.every(Boolean)) setMissing(models.filter(model => !model!.descriptor.collision?.length).length);
            },
            () => {
                /* 读不到本机库时不提示：游戏里照常按模型自带的数据建 */
            }
        );
        return () => {
            alive = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);
    return missing;
}

/** 选中一个装饰模型：位置、旋转、缩放、撞得上与表面（名字在面板头，删除在「⋯」里）。 */
export function DecorationSettings({context, id}: {context: EditorContext<RoomDocument>; id: string}) {
    const dragged = useRoomLiveTransforms()?.get(decorationScenePart(id));
    const row = context.document.modelAttachments?.find(item => item.id === id);
    const withoutCollision = useImportedPartsWithoutCollision(row?.source);
    if (!row) return null;
    const update = (command: string, args: Record<string, unknown>, merge?: string) =>
        runRoomSteps(context, [{command, args: {object: id, ...args}}], merge ? {merge} : {});
    return (
        <PanelBody>
            <PanelSection>
                <AttachmentTransformFields
                    transform={dragged ?? row.transform}
                    deferred
                    onCommit={context.seal}
                    onChange={transform =>
                        update(
                            'room.setTransform',
                            {position: [...transform.position], rotation: [...transform.rotation], scale: [...transform.scale]},
                            'decoration:' + id
                        )
                    }
                />
                <FieldRow
                    label={t('roomEditorPage.modelAttachment.collision')}
                    help={t('roomEditorPage.modelAttachment.collisionHelp')}
                    notes={[!!withoutCollision && {text: t('roomEditorPage.modelAttachment.collisionImportedNone'), tone: 'info'}]}
                >
                    <Switch inline checked={row.collision === 'native'} onCheckedChange={next => update('room.setCollision', {solid: next === true})} />
                </FieldRow>
            </PanelSection>
            <RoomSurfaceSection
                look={row.appearance}
                field={'modelAttachment:' + id}
                onSeal={context.seal}
                onChange={(appearance, merge) => update('room.setLook', {look: appearance}, merge)}
            />
        </PanelBody>
    );
}
