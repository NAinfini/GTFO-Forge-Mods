import {useRef, useState} from 'react';
import {FileUp} from 'lucide-react';
import {DialogShellBody, openDialogShell, type DialogAction} from '../../shared/editor/dialog-shell.tsx';
import {t} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {saveToAnimationLibrary} from '../../shared/storage/animation-library.ts';
import {Button} from '../../shared/ui/button.tsx';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {Input} from '../../shared/ui/input.tsx';
import {SelectField} from '../../shared/ui/select.tsx';
import {CustomAnimationError, createCustomAnimation, type CustomAnimation} from '../../forge/custom-animation.ts';
import {StepBar} from '../audio/sound-upload-dialog.tsx';
import {AnimationSourceError, convertAnimation, readAnimationSource, type AnimationSource} from './animation-source.ts';

const text = (key: string, params?: Record<string, unknown>) => t('enemy.actionUpload.' + key, params);
const steps = ['stepFile', 'stepName'] as const;
function refusal(error: unknown): string {
    if (error instanceof AnimationSourceError) return text('error.' + error.code, {missing: error.missing.join(', ')});
    if (error instanceof CustomAnimationError) return text('error.' + error.code);
    return text('error.unreadable');
}

/** 上传一段第三方人形动作到这台电脑：选文件（FBX、GLB、BVH，浏览器内转成规范人形），起名字。来源只在公开到社区时说明。原文件不留。 */
export function showAnimationUploadDialog(signal: AbortSignal): Promise<CustomAnimation | null> {
    return openDialogShell<CustomAnimation>(signal, finish => <AnimationUpload finish={finish} />, {size: 'md'});
}

function AnimationUpload({finish}: {finish: (animation: CustomAnimation | null) => void}) {
    useLanguage();
    const [step, setStep] = useState(0),
        [failure, setFailure] = useState<string | null>(null),
        [busy, setBusy] = useState(false);
    const [file, setFile] = useState<{fileName: string; source: AnimationSource} | null>(null),
        [clip, setClip] = useState(0);
    const [name, setName] = useState('');
    const input = useRef<HTMLInputElement>(null);
    async function read(picked: File) {
        setBusy(true);
        setFailure(null);
        try {
            const source = await readAnimationSource(picked.name, await picked.arrayBuffer());
            setFile({fileName: picked.name, source});
            setClip(0);
            setName(
                picked.name
                    .replace(/\.[^.]+$/, '')
                    .trim()
                    .slice(0, 80)
            );
        } catch (error) {
            setFile(null);
            setFailure(refusal(error));
        } finally {
            setBusy(false);
        }
    }
    const trimmed = name.trim(),
        nameOk = trimmed.length >= 1 && trimmed.length <= 80;
    async function save() {
        if (!file || !nameOk || busy) return;
        setBusy(true);
        setFailure(null);
        try {
            const made = await createCustomAnimation({name: trimmed, clip: convertAnimation(file.source, file.source.clips[clip]!)});
            await saveToAnimationLibrary(made);
            finish(made);
        } catch (error) {
            setFailure(refusal(error));
        } finally {
            setBusy(false);
        }
    }
    const chosen = file?.source.clips[clip];
    const primary: DialogAction =
        step === 1
            ? {
                  label: busy ? text('reading') : text('finish'),
                  disabled: !nameOk || busy,
                  disabledReason: text('nameFirst'),
                  onClick: () => void save(),
                  data: {'data-action-upload-finish': ''}
              }
            : {
                  label: text('next'),
                  disabled: !file || busy,
                  disabledReason: text('fileFirst'),
                  onClick: () => {
                      setStep(1);
                      setFailure(null);
                  },
                  data: {'data-action-upload-next': ''}
              };
    return (
        <DialogShellBody
            title={text('title')}
            primary={primary}
            back={
                step > 0
                    ? () => {
                          setStep(step - 1);
                          setFailure(null);
                      }
                    : undefined
            }
            note={file && step > 0 ? <span className="truncate">{file.fileName}</span> : undefined}
            bodyClassName="grid content-start gap-4"
        >
            <StepBar step={step} labels={steps.map(key => text(key))} label={text('stepsLabel')} />
            {step === 0 && (
                <div className="grid gap-3" data-action-upload-panel="file">
                    <div>
                        <Button data-action-upload-pick variant={file ? 'outline' : 'secondary'} disabled={busy} onClick={() => input.current?.click()}>
                            <FileUp />
                            {busy ? text('reading') : file ? text('chooseAnother') : text('selectFile')}
                        </Button>
                    </div>
                    <p className="m-0 text-ui-sm text-fg-3">{text('fileHelp')}</p>
                    <input
                        ref={input}
                        type="file"
                        accept=".fbx,.glb,.gltf,.bvh"
                        data-action-upload-file
                        hidden
                        onChange={event => {
                            const picked = event.target.files?.[0];
                            event.target.value = '';
                            if (picked) void read(picked);
                        }}
                    />
                    {file && (
                        <div className="grid gap-2 rounded-control border border-line bg-raised px-3 py-2" data-action-upload-preview="">
                            <strong className="truncate text-ui-sm text-fg-1">{file.fileName}</strong>
                            {file.source.clips.length > 1 && (
                                <SelectField
                                    label={text('clip')}
                                    value={String(clip)}
                                    items={file.source.clips.map((row, index) => ({value: String(index), label: row.name || String(index + 1)}))}
                                    onValueChange={value => setClip(Number(value))}
                                />
                            )}
                            {chosen && <small className="text-ui-sm text-fg-3">{t('enemy.actions.seconds', {seconds: chosen.duration.toFixed(1)})}</small>}
                        </div>
                    )}
                </div>
            )}
            {step === 1 && (
                <label className="grid gap-1 text-ui-sm text-fg-2" data-action-upload-panel="name">
                    {text('nameLabel')}
                    <Input data-action-upload-name value={name} maxLength={80} autoFocus onChange={event => setName(event.currentTarget.value)} />
                </label>
            )}
            {failure && <InlineNotice tone="danger" title={text('failed')} description={failure} />}
        </DialogShellBody>
    );
}
