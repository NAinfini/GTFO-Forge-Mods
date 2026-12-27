import {t, getLanguage} from '../../../shared/i18n/i18n.ts';
import {TextResourceField} from './text-resource-field.tsx';
import {singleTextResource, textLanguageOf} from '../../../forge/text-resource.ts';
import {
    defaultPlacedModelBackgroundPadding,
    defaultPlacedModelTextStyle,
    placedModelTextLineWidth,
    placedModelTextSizeMaximum,
    placedModelPrototypes,
    type MapPlacedModel,
    type PlacedModelTextStyle
} from '../../../forge/map/map-placed-model.ts';
import {effectivePlacedModelShotCollider, placedModelsWithShotBehavior} from '../../../forge/map/map-placed-model-shots.ts';
import {loadSignFont, unsupportedSignCharacters} from '../../../forge/map/sign-font.ts';
import {disableModelInteraction, enableModelInteraction, modelInteractionPoint} from '../../../forge/map/map-interaction-point.ts';
import {defaultInteractionPrompt} from '../../../forge/map/map-authoring-language.ts';

// The game reads the width as a Unity float; smaller positive doubles round to zero there.
const smallestPositiveFloat = 1.401298464324817e-45;
import {roomTitle} from '../../../forge/map/map-room-title.ts';
import type {MapState} from '../state/map-state.ts';
import {CheckField, ChoiceField, MapField, TextField, VectorField, NumberInput} from './map-fields.tsx';
import {mapObjectGroupName} from '../../../forge/map/map-object-groups.ts';
import {FogColorField} from '../level/map-environment-panel.tsx';
import {MapFieldHeading} from '../map-info.tsx';
import {lazy, Suspense, useState} from 'react';
import {FlipHorizontal2} from 'lucide-react';
import {
    editPlacedModelShotCollider,
    flipPlacedModel,
    placedModelFacing,
    placedModelFacingRotation,
    placedModelFront,
    setBoardPicture
} from '../../../forge/map/map-placed-model-edit.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {ModelSourcePicker, modelAttachmentSourceName} from '../../../shared/editor/model-source-picker.tsx';
import {showCustomImageDialog} from '../../images/custom-image-dialog.tsx';
import {RemovedResourceNote} from '../../../shared/ui/removed-resources.tsx';
import {customImageKey, imageDataUrl} from '../../../forge/custom-image.ts';
import {previewImageSource} from '../../../forge/map/map-preview-image.ts';
import {InlineNotice} from '../../../shared/ui/inline-notice.tsx';
import {ModelLookFields} from '../../../shared/editor/model-appearance-fields.tsx';

/** The game's sign font is fetched the first time a placed model with words is inspected. */
const MissingGlyphsNotice = lazy(async () => {
    await loadSignFont();
    return {
        default: function MissingGlyphsNotice({text}: {text: string}) {
            const missing = unsupportedSignCharacters(text);
            return missing.length ? <InlineNotice tone="warn" title={t('mapInspector.placedModel.missingGlyphs', {characters: missing.join(' ')})} /> : null;
        }
    };
});
export function PlacedModelPanel({store, modelId: chosenModelId}: {store: MapState; modelId?: string}) {
    const [picking, setPicking] = useState(false),
        [imageFailure, setImageFailure] = useState(false);
    const project = store.doc.project!,
        selection = store.sel.selection,
        model = project.placedModels?.find(row => row.id === (chosenModelId ?? selection?.id));
    if (!model) return null;
    const modelId = model.id,
        front = placedModelFront(model);
    const edit = (write: (value: MapPlacedModel) => void) =>
        store.change(next => {
            const value = next.placedModels?.find(row => row.id === modelId);
            if (value) write(value);
        });
    const shotBehavior = placedModelsWithShotBehavior(project).has(modelId);
    const shotCollider = effectivePlacedModelShotCollider(model, new Set(shotBehavior ? [modelId] : []));
    const editShotCollider = (write: (value: NonNullable<MapPlacedModel['shotCollider']>) => void) => edit(value => editPlacedModelShotCollider(value, write));
    const style = model.textStyle ?? {...defaultPlacedModelTextStyle, ...(model.sign ? {backgroundOpacity: 1} : {})};
    const editStyle = (patch: Partial<PlacedModelTextStyle>) =>
        edit(value => {
            value.textStyle = {...(value.textStyle ?? {...defaultPlacedModelTextStyle, ...(value.sign ? {backgroundOpacity: 1} : {})}), ...patch};
        });
    const prototype = model.model
        ? placedModelPrototypes.find(row => row.sourcePrefab === model.model!.sourcePrefab && row.sourcePath === model.model!.sourcePath)
        : undefined;
    const previewPicture = model.image?.preview;
    const chosen =
        model.image && !previewPicture
            ? (project.images ?? []).find(image => customImageKey(image.reference) === customImageKey(model.image!.reference))
            : undefined;
    const chooseImage = async () => {
        setImageFailure(false);
        try {
            const picture = await showCustomImageDialog({signal: store.signal});
            if (!picture || store.signal.aborted || store.doc.project?.id !== project.id) return;
            store.change(next => setBoardPicture(next, modelId, picture));
        } catch {
            if (!store.signal.aborted) setImageFailure(true);
        }
    };
    const resizeBoard = (axis: 0 | 1, size: number) =>
        edit(value => {
            const board = value.sign ?? value.image;
            if (board) {
                board.size[axis] = size;
                value.collider.size[axis] = size;
            }
        });
    const size = model.sign?.size ?? model.image?.size;
    const surface = placedModelFacing(model.rotation);
    return (
        <fieldset className="m-0 grid min-w-0 gap-0.5 border-0 p-0" data-placed-model-panel={model.id}>
            <legend className="sr-only">
                {t(model.sign ? 'mapMedia.textSign' : model.image ? 'mapPlacedModel.imageBoard' : 'mapInspector.placedModel.title')}
            </legend>
            <RemovedResourceNote work={[model.source, chosen]} />
            <MapField
                control="map-inspector.name"
                value={model.name}
                onCommit={name =>
                    edit(value => {
                        value.name = name;
                    })
                }
            />
            <TextField
                label={t('mapPlacedModel.group')}
                help={t('mapPlacedModel.groupHelp')}
                maxLength={256}
                value={model.group ?? ''}
                onCommit={group =>
                    edit(value => {
                        const name = mapObjectGroupName(group);
                        if (name) value.group = name;
                        else delete value.group;
                    })
                }
            />
            <CheckField
                label={t('mapInspector.placedModel.interactionKey')}
                help={t('mapInspector.placedModel.interactionKeyHelp')}
                checked={!!modelInteractionPoint(project, modelId)}
                onCommit={enabled =>
                    store.change(next => {
                        const target = next.placedModels?.find(row => row.id === modelId);
                        if (!target) return;
                        if (enabled)
                            enableModelInteraction(
                                next,
                                target,
                                t('map.interactionPointLabel', {n: (next.interactionPoints ?? []).length + 1}),
                                defaultInteractionPrompt()
                            );
                        else if (!disableModelInteraction(next, modelId)) throw Error(t('mapInspector.placedModel.interactionKeyHasBehaviors'));
                    })
                }
            />
            {model.model ? (
                <ChoiceField
                    label={t('mapInspector.placedModel.model')}
                    value={prototype?.id ?? ''}
                    choices={placedModelPrototypes.map(row => ({value: row.id, label: t('mapInspector.placedModel.prototype.' + row.id)}))}
                    onCommit={id =>
                        edit(value => {
                            const source = placedModelPrototypes.find(row => row.id === id);
                            if (source) {
                                delete value.source;
                                delete value.appearance;
                                delete value.image;
                                value.model = {sourcePrefab: source.sourcePrefab, sourcePath: source.sourcePath};
                            }
                        })
                    }
                />
            ) : model.source ? (
                <p className="m-0 py-1 text-ui-sm text-fg-2">{modelAttachmentSourceName(model.source)}</p>
            ) : null}
            {!model.sign && !model.image ? (
                <>
                    <Button size="sm" variant="outline" onClick={() => setPicking(true)}>
                        {t('mapInspector.placedModel.chooseSource')}
                    </Button>
                    <ModelSourcePicker
                        open={picking}
                        onOpenChange={setPicking}
                        title={t('mapInspector.placedModel.chooseSource')}
                        onChoose={source =>
                            edit(value => {
                                delete value.model;
                                delete value.image;
                                delete value.sign;
                                value.source = structuredClone(source);
                            })
                        }
                    />
                </>
            ) : null}
            {model.source ? (
                <>
                    <MapFieldHeading title={t('modelWorkshop.look')} />
                    <ModelLookFields
                        look={model.appearance}
                        onChange={appearance =>
                            edit(value => {
                                if (!value.source) return;
                                if (appearance) value.appearance = appearance;
                                else delete value.appearance;
                            })
                        }
                        restoreLabel={field => t('modelWorkshop.restoreLook', {field})}
                    />
                </>
            ) : null}
            {!model.sign ? (
                <>
                    <MapFieldHeading title={t('customImage.boardPicture')} />
                    {chosen ? (
                        <figure className="m-0 grid gap-1 py-1">
                            <img src={imageDataUrl(chosen)} alt={chosen.name} style={{imageOrientation: 'none'}} className="max-h-40 w-full object-contain" />
                            <figcaption className="text-ui-sm text-fg-2">
                                {chosen.name} · {chosen.width} × {chosen.height}
                            </figcaption>
                        </figure>
                    ) : null}
                    {previewPicture ? (
                        <figure className="m-0 grid gap-1 py-1" data-board-preview-picture="">
                            <img src={previewImageSource(previewPicture)} alt={model.name} className="max-h-40 w-full object-contain" />
                            <figcaption className="text-ui-sm text-fg-2">
                                {model.name} · {previewPicture.width} × {previewPicture.height}
                            </figcaption>
                        </figure>
                    ) : null}
                    {model.image && !previewPicture && !chosen ? (
                        <InlineNotice tone="danger" title={t('customImage.problem.image_missing', {name: model.name})} />
                    ) : null}
                    <Button size="sm" variant="outline" onClick={() => void chooseImage()}>
                        {t(model.image ? 'customImage.changeImage' : 'customImage.chooseOnBoard')}
                    </Button>
                    {imageFailure ? <InlineNotice tone="danger" title={t('customImage.failed')} /> : null}
                </>
            ) : null}
            {size ? (
                <>
                    <NumberInput
                        label={t('mapMedia.width')}
                        value={size[0]}
                        min={smallestPositiveFloat}
                        max={placedModelTextSizeMaximum}
                        onCommit={value => resizeBoard(0, value)}
                    />
                    <NumberInput
                        label={t('mapMedia.height')}
                        value={size[1]}
                        min={smallestPositiveFloat}
                        max={placedModelTextSizeMaximum}
                        onCommit={value => resizeBoard(1, value)}
                    />
                    <ChoiceField
                        label={t('mapMedia.surface')}
                        value={surface}
                        choices={['wall', 'floor', ...(surface === 'custom' ? ['custom'] : [])].map(value => ({value, label: t('mapMedia.' + value)}))}
                        onCommit={orientation =>
                            edit(value => {
                                value.rotation = placedModelFacingRotation(orientation === 'floor' ? 'floor' : 'wall');
                            })
                        }
                    />
                </>
            ) : null}
            <ChoiceField
                searchable
                label={t('mapInspector.placedModel.room')}
                value={model.roomId}
                choices={project.rooms.map(room => ({value: room.id, label: roomTitle(project, room, store.doc.nativeTemplates)}))}
                onCommit={roomId =>
                    edit(value => {
                        value.roomId = roomId;
                    })
                }
            />
            <MapFieldHeading title={t(model.sign || model.image ? 'mapMedia.text' : 'mapInspector.placedModel.text')} />
            {!model.sign ? (
                <CheckField
                    label={t(model.image ? 'mapMedia.showText' : 'mapInspector.placedModel.showText')}
                    checked={model.text !== undefined}
                    onCommit={enabled =>
                        edit(value => {
                            if (enabled) value.text = singleTextResource('', textLanguageOf(getLanguage()));
                            else delete value.text;
                        })
                    }
                />
            ) : null}
            {model.text ? (
                <>
                    <TextResourceField
                        label={t(model.sign || model.image ? 'mapMedia.text' : 'mapInspector.placedModel.text')}
                        value={model.text}
                        onChange={text =>
                            edit(value => {
                                value.text = text;
                            })
                        }
                    />
                    {model.text ? (
                        <Suspense fallback={null}>
                            <MissingGlyphsNotice text={Object.values(model.text.texts).join('\n')} />
                        </Suspense>
                    ) : null}
                    <FogColorField label={t('mapInspector.placedModel.textColor')} value={style.color} onCommit={color => editStyle({color})} />
                    <NumberInput
                        label={t('mapInspector.placedModel.textSize')}
                        help={t(model.sign ? 'mapMedia.textSizeHelp' : 'mapInspector.placedModel.textSizeHelp')}
                        value={style.fontSize}
                        min={0}
                        max={placedModelTextSizeMaximum}
                        onCommit={fontSize => editStyle({fontSize})}
                    />
                    <NumberInput
                        label={t('mapInspector.placedModel.lineWidth')}
                        help={t('mapInspector.placedModel.lineWidthHelp')}
                        value={placedModelTextLineWidth(model, chosen)}
                        min={smallestPositiveFloat}
                        max={placedModelTextSizeMaximum}
                        onCommit={lineWidth => editStyle({lineWidth})}
                    />
                </>
            ) : null}
            {model.text || model.image ? (
                <>
                    <FogColorField
                        label={t('mapInspector.placedModel.backgroundColor')}
                        value={style.backgroundColor}
                        onCommit={backgroundColor => editStyle({backgroundColor})}
                    />
                    <NumberInput
                        label={t('mapInspector.placedModel.backgroundOpacity')}
                        value={style.backgroundOpacity}
                        min={0}
                        max={1}
                        onCommit={backgroundOpacity => editStyle({backgroundOpacity})}
                    />
                    {model.text && !model.image ? (
                        <NumberInput
                            label={t('mapInspector.placedModel.backgroundPadding')}
                            value={style.backgroundPadding ?? defaultPlacedModelBackgroundPadding}
                            min={0}
                            max={placedModelTextSizeMaximum}
                            onCommit={backgroundPadding => editStyle({backgroundPadding})}
                        />
                    ) : null}
                </>
            ) : null}
            <MapFieldHeading title={t('mapInspector.placedModel.transform')} />
            <VectorField
                label={t('mapShell.vector.position')}
                value={model.position}
                onCommit={position =>
                    edit(value => {
                        value.position = position as [number, number, number];
                    })
                }
            />
            <VectorField
                label={t('mapShell.vector.rotation')}
                degrees
                value={model.rotation}
                onCommit={rotation =>
                    edit(value => {
                        value.rotation = rotation as [number, number, number];
                    })
                }
            />
            {front ? (
                <Button size="sm" variant="outline" data-placed-model-flip="" onClick={() => edit(value => flipPlacedModel(value, front))}>
                    <FlipHorizontal2 />
                    {t('mapInspector.placedModel.flip')}
                </Button>
            ) : null}
            <VectorField
                label={t('mapInspector.placedModel.scale')}
                value={model.scale}
                onCommit={scale =>
                    edit(value => {
                        value.scale = scale as [number, number, number];
                    })
                }
            />
            <MapFieldHeading title={t('mapInspector.placedModel.collider')} />
            <VectorField
                label={t('mapInspector.placedModel.colliderCenter')}
                value={model.collider.center}
                onCommit={center =>
                    edit(value => {
                        value.collider.center = center as [number, number, number];
                    })
                }
            />
            <VectorField
                label={t('mapInspector.placedModel.colliderSize')}
                value={model.collider.size}
                onCommit={size =>
                    edit(value => {
                        value.collider.size = size as [number, number, number];
                    })
                }
            />
            <MapFieldHeading title={t('mapInspector.placedModel.shotCollider')} />
            <CheckField
                label={t('mapInspector.placedModel.shotColliderEnabled')}
                help={t(shotBehavior && !shotCollider.enabled ? 'mapInspector.placedModel.shotColliderOffHelp' : 'mapInspector.placedModel.shotColliderHelp')}
                checked={shotCollider.enabled}
                onCommit={enabled =>
                    editShotCollider(value => {
                        value.enabled = enabled;
                        value.manual = true;
                    })
                }
            />
            {shotCollider.enabled ? (
                <>
                    <VectorField
                        label={t('mapInspector.placedModel.shotColliderCenter')}
                        value={shotCollider.center}
                        onCommit={center =>
                            editShotCollider(value => {
                                value.center = center as [number, number, number];
                            })
                        }
                    />
                    <VectorField
                        label={t('mapInspector.placedModel.shotColliderSize')}
                        value={shotCollider.size}
                        onCommit={size =>
                            editShotCollider(value => {
                                value.size = size as [number, number, number];
                            })
                        }
                    />
                </>
            ) : null}
        </fieldset>
    );
}
