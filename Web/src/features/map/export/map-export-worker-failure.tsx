import {t} from '../../../shared/i18n/i18n.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {DialogClose} from '../../../shared/ui/dialog.tsx';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import type {PackageMapValidationError} from '../map-package-errors.ts';

/** 打包器拒绝时：写出是哪一关、什么问题，并给一个打开那一关的按钮。内部坐标和原始数据不显示（只进浏览器控制台）。 */
export function MapExportWorkerFailureDetails({
    error,
    rundown,
    onLevel
}: {
    error: PackageMapValidationError;
    rundown: MapRundown;
    onLevel: (id: string) => void;
}) {
    return (
        <section className="grid gap-2" aria-label={t('editorShell.exportFailed')}>
            {error.issues
                .filter(issue => issue.messages.length)
                .map((issue, index) => {
                    const level = rundown.expeditions.find(entry => entry.id === issue.id);
                    return (
                        <div key={index} className="grid gap-1 rounded-control border border-line p-3">
                            {level && <p className="m-0 font-medium">{level.project.name}</p>}
                            {issue.messages.map((message, row) => (
                                <p key={row} className="m-0 text-ui-sm text-danger-ink">
                                    {message}
                                </p>
                            ))}
                            {level && (
                                <DialogClose render={<Button size="sm" variant="secondary" className="justify-self-start" />} onClick={() => onLevel(level.id)}>
                                    {t('mapExport.openConflictLevel')}
                                </DialogClose>
                            )}
                        </div>
                    );
                })}
        </section>
    );
}
