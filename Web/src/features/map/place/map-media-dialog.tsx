import {useState} from 'react';
import {DialogShellBody, openDialogShell} from '../../../shared/editor/dialog-shell.tsx';
import {Button} from '../../../shared/ui/button.tsx';
import {Tooltip, TooltipContent, TooltipTrigger} from '../../../shared/ui/tooltip.tsx';
import {Input, Textarea} from '../../../shared/ui/input.tsx';
import {getLanguage, t} from '../../../shared/i18n/i18n.ts';
import {useLanguage} from '../../../shared/i18n/use-language.ts';
import {singleTextResource, textLanguages, type TextResourceContract, type TextLanguage, textLanguageOf} from '../../../forge/text-resource.ts';
import {boardPictureName, boardPicturePixels, boardPictureSource, type BoardPicture} from '../../../forge/map/map-board-picture.ts';
import {placedModelTextSizeMaximum} from '../../../forge/map/map-placed-model.ts';
import {placedModelFacingRotation} from '../../../forge/map/map-placed-model-edit.ts';
import {BoardPicturePicker} from '../../images/custom-image-dialog.tsx';
import {ChoiceField} from '../inspector/map-fields.tsx';

export type MapMediaKind = 'text-sign' | 'image-board';
export type MapMediaDraft = {size: [number, number]; rotation: [number, number, number]} & (
    | {kind: 'text-sign'; text: TextResourceContract}
    | {kind: 'image-board'; picture: BoardPicture}
);
const tr = (key: string) => t('mapMedia.' + key);
const drawable = (value: number) => Number.isFinite(value) && Math.fround(value) > 0 && value <= placedModelTextSizeMaximum;

/** ADD, clicks and drops obtain content here; nothing enters the work until the placement commits. */
export function showMapMediaDialog(kind: MapMediaKind, signal: AbortSignal): Promise<MapMediaDraft | null> {
    return openDialogShell<MapMediaDraft>(signal, (finish, dialogSignal) => <MediaDraft kind={kind} signal={dialogSignal} finish={finish} />, {size: 'lg'});
}

function MediaDraft({kind, signal, finish}: {kind: MapMediaKind; signal: AbortSignal; finish: (draft: MapMediaDraft) => void}) {
    useLanguage();
    const [widthText, setWidth] = useState('2'),
        [heightText, setHeight] = useState('1'),
        [sized, setSized] = useState(false);
    const [surface, setSurface] = useState('wall'),
        [copy, setCopy] = useState('');
    const [language, setLanguage] = useState<TextLanguage>(textLanguageOf(getLanguage()));
    const [image, setImage] = useState<BoardPicture | null>(null);
    const width = Number(widthText),
        height = Number(heightText);
    const size: [number, number] = [width, height],
        rotation = placedModelFacingRotation(surface === 'floor' ? 'floor' : 'wall');
    const ready = drawable(width) && drawable(height) && (kind === 'text-sign' ? copy.trim().length > 0 : !!image);
    return (
        <DialogShellBody
            title={tr(kind === 'text-sign' ? 'addTextSign' : 'addImageBoard')}
            primary={{
                label: tr('place'),
                disabled: !ready,
                data: {'data-media-place': ''},
                onClick: () => {
                    if (!ready) return;
                    if (kind === 'text-sign') finish({kind, size, rotation, text: singleTextResource(copy, language)});
                    else if (image) finish({kind, size, rotation, picture: image});
                }
            }}
        >
            <div className="grid min-w-0 gap-3" data-map-media-draft={kind}>
                {kind === 'text-sign' ? (
                    <>
                        <ChoiceField
                            label={t('logic.textPrimary')}
                            value={language}
                            choices={textLanguages.map(value => ({value, label: t('logic.textLanguage.' + value)}))}
                            onCommit={value => setLanguage(value as TextLanguage)}
                        />
                        <label className="grid gap-1 text-ui-sm text-fg-2">
                            {tr('text')}
                            <Textarea aria-label={tr('text')} rows={3} value={copy} onChange={event => setCopy(event.target.value)} />
                        </label>
                    </>
                ) : null}
                <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="grid min-w-0 gap-1 text-ui-sm text-fg-2">
                        {tr('width')}
                        <Tooltip disabled={drawable(width)}>
                            <TooltipTrigger
                                render={
                                    <Input
                                        type="number"
                                        inputMode="decimal"
                                        step="any"
                                        aria-label={tr('width')}
                                        value={widthText}
                                        min={1.401298464324817e-45}
                                        max={placedModelTextSizeMaximum}
                                        aria-invalid={!drawable(width) || undefined}
                                        onChange={event => {
                                            setWidth(event.target.value);
                                            setSized(true);
                                        }}
                                    />
                                }
                            />
                            <TooltipContent>{tr('problem.sign_size')}</TooltipContent>
                        </Tooltip>
                    </label>
                    <label className="grid min-w-0 gap-1 text-ui-sm text-fg-2">
                        {tr('height')}
                        <Tooltip disabled={drawable(height)}>
                            <TooltipTrigger
                                render={
                                    <Input
                                        type="number"
                                        inputMode="decimal"
                                        step="any"
                                        aria-label={tr('height')}
                                        value={heightText}
                                        min={1.401298464324817e-45}
                                        max={placedModelTextSizeMaximum}
                                        aria-invalid={!drawable(height) || undefined}
                                        onChange={event => {
                                            setHeight(event.target.value);
                                            setSized(true);
                                        }}
                                    />
                                }
                            />
                            <TooltipContent>{tr('problem.sign_size')}</TooltipContent>
                        </Tooltip>
                    </label>
                </div>
                <ChoiceField
                    label={tr('surface')}
                    value={surface}
                    choices={['wall', 'floor'].map(value => ({value, label: tr(value)}))}
                    onCommit={setSurface}
                />
                {kind === 'image-board' ? (
                    image ? (
                        <div className="grid min-w-0 gap-2" data-map-media-image="">
                            <figure className="m-0 grid gap-1">
                                <img
                                    className="max-h-48 w-full object-contain"
                                    style={{imageOrientation: 'none'}}
                                    src={boardPictureSource(image)}
                                    alt={boardPictureName(image)}
                                />
                                <figcaption className="text-ui-sm text-fg-2">
                                    {boardPictureName(image)} · {boardPicturePixels(image).width} × {boardPicturePixels(image).height}
                                </figcaption>
                            </figure>
                            <Button variant="outline" onClick={() => setImage(null)}>
                                {t('customImage.changeImage')}
                            </Button>
                        </div>
                    ) : (
                        <BoardPicturePicker
                            signal={signal}
                            onChoose={value => {
                                setImage(value);
                                const pixels = boardPicturePixels(value);
                                if (!sized) setHeight(String((width * pixels.height) / pixels.width));
                            }}
                        />
                    )
                ) : null}
            </div>
        </DialogShellBody>
    );
}
