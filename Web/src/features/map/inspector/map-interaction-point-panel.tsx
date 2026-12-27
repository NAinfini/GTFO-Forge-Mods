import {CheckField, MapField, TextField, VectorField} from './map-fields.tsx';
import {mapObjectGroupName} from '../../../forge/map/map-object-groups.ts';
/** 按住交互点的属性面板：名字、所在房间、提示文字、按住时长、房间局部位置与朝向（在 3D 中摆放、复制与删除在面板头「⋯」里）。
 *
 *  和触发区面板同一个做法：每次改动先在副本上过 `interactionPointProblems`，结构不合法就不提交，问题照原样列出；
 *  提交路径由调用方（地图编辑器的 `change()`）负责。房间「在游戏里定位不到」只是导出前的提醒（工程校验里也只是
 *  警告），不挡住编辑。按住时长在文档里是 tick，作者读写的是秒，换算只走 `forge/tick-time.ts` 那一个常量。
 */
import {useEffect, useState} from 'react';
import {t} from '../../../shared/i18n/i18n.ts';
import {
    bindInteractionPointToPlacedModel,
    interactionPointIssues,
    interactionPointProblemAdvisory,
    interactionPointProblemText,
    interactionPointProblems
} from '../../../forge/map/map-interaction-point.ts';
import type {InteractionPointProblem, MapInteractionPoint} from '../../../forge/map/map-interaction-point.ts';
import {placedModelPrototypes, type MapPlacedModel} from '../../../forge/map/map-placed-model.ts';
import type {PlacementRoomFacts} from '../../../forge/map/map-room-locators.ts';
import {placementRoomFacts} from '../../../forge/map/map-validation-placement.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import {secondsFromTicks, ticksFromSeconds} from '../../../forge/tick-time.ts';
import {PanelWarning} from '../../../shared/ui/panel-section.tsx';
import {TextResourceField} from './text-resource-field.tsx';
import {Combobox, type ComboboxOption} from '../../../shared/ui/combobox.tsx';
import {PreviewThumbnail} from '../../../shared/ui/preview-thumbnail.tsx';
import {SimpleTooltip} from '../../../shared/ui/tooltip.tsx';
import {canonicalResourceJson} from '../../../forge/json.ts';
import {loadNativeModelParts, type ModelLibraryPart} from '../../../forge/model-parts-library.ts';
import {MapItemIcon} from '../map-object-icons.tsx';

const thumbnailMap = (parts: readonly ModelLibraryPart[]) =>
    new Map(parts.map(part => [canonicalResourceJson(part.source), '/' + part.preview.thumbnail.replace(/^\//, '')]));
const modelThumbnail = (model: MapPlacedModel, thumbnails: ReadonlyMap<string, string>): string | null =>
    model.source?.kind === 'native' ? (thumbnails.get(canonicalResourceJson(model.source)) ?? null) : null;

/** 工程级校验里属于这一个交互点的问题（重复 id、房间定位不到……），路径去掉它在列表里的前缀。 */
export function interactionPointIssuesOf(project: MapProject, id: string): InteractionPointProblem[] {
    const index = (project.interactionPoints ?? []).findIndex(point => point.id === id);
    if (index < 0) return [];
    const prefix = `interactionPoints[${index}]`;
    return interactionPointIssues({rooms: placementRoomFacts(project), interactionPoints: project.interactionPoints, placedModels: project.placedModels})
        .filter(problem => problem.path === prefix || problem.path.startsWith(prefix + '.'))
        .map(problem => ({...problem, path: problem.path.slice(prefix.length).replace(/^\./, '')}));
}

export interface InteractionPointPanelProps {
    point: MapInteractionPoint;
    rooms: readonly (PlacementRoomFacts & {name: string})[];
    placedModels: readonly MapPlacedModel[];
    /** 工程里这一个点当前的问题（`interactionPointIssuesOf`）：没有被拒的改动时列出它们。 */
    issues: readonly InteractionPointProblem[];
    onChange: (point: MapInteractionPoint) => boolean | void;
}

export function InteractionPointPanel({point, rooms, placedModels, issues, onChange}: InteractionPointPanelProps) {
    // 面板记住最后一次被接受的点：连续改两个字段时第二次不能从旧值上改；工程给来新的点（撤销、3D 里拖动）就从 prop 重新开始。
    const [state, setState] = useState({source: point, current: point});
    if (state.source !== point) setState({source: point, current: point});
    const current = state.current;
    const [rejected, setRejected] = useState<readonly InteractionPointProblem[]>([]);
    const [modelThumbnails, setModelThumbnails] = useState<ReadonlyMap<string, string>>(() => new Map());
    const hasNativeThumbnailSource = placedModels.some(model => model.source?.kind === 'native');
    useEffect(() => {
        if (!hasNativeThumbnailSource || modelThumbnails.size) return;
        const controller = new AbortController();
        void loadNativeModelParts(controller.signal)
            .then(parts => setModelThumbnails(thumbnailMap(parts)))
            .catch(error => {
                if (!controller.signal.aborted) console.warn('Visible device thumbnails are unavailable.', error);
            });
        return () => controller.abort();
    }, [hasNativeThumbnailSource, modelThumbnails.size]);
    const roomFacts = new Map(rooms.map(room => [room.id, room]));
    const modelsById = new Map(placedModels.map(model => [model.id, model]));
    const placedModelIds = new Set(modelsById.keys());
    const edit = (apply: (next: MapInteractionPoint) => void): boolean => {
        const next = structuredClone(current),
            appearance = current.appearance ? modelsById.get(current.appearance.placedModelId) : undefined;
        if (appearance) {
            next.roomId = appearance.roomId;
            next.position = [...appearance.position];
            next.rotation = [...appearance.rotation];
        }
        apply(next);
        const problems = interactionPointProblems(next, roomFacts, placedModelIds),
            blocking = problems.filter(problem => !interactionPointProblemAdvisory(problem));
        setRejected(blocking);
        if (blocking.length) return false;
        const accepted = onChange(next) !== false;
        if (accepted) setState({source: point, current: next});
        return accepted;
    };
    const boundId = current.appearance?.placedModelId,
        boundModel = boundId ? modelsById.get(boundId) : undefined;
    const shown = rejected.length
        ? rejected
        : [...issues.filter(problem => problem.code === 'duplicate_id'), ...interactionPointProblems(current, roomFacts, placedModelIds)];
    const modelOptions: ComboboxOption[] = [
        ...placedModels.map(model => {
            const thumbnail = modelThumbnail(model, modelThumbnails),
                label = model.name,
                room = roomFacts.get(model.roomId)?.name;
            const prototype = model.model
                ? placedModelPrototypes.find(row => row.sourcePrefab === model.model!.sourcePrefab && row.sourcePath === model.model!.sourcePath)
                : undefined;
            return {
                value: model.id,
                label,
                secondary: room,
                displayLabel: (
                    <span className="flex min-w-0 items-center gap-2">
                        {prototype ? (
                            <MapItemIcon kind={prototype.id} />
                        ) : (
                            <PreviewThumbnail
                                src={thumbnail}
                                label={label}
                                icon="box"
                                ratio="square"
                                hoverPreview={!!thumbnail}
                                className="size-7 shrink-0 rounded-key"
                            />
                        )}
                        <SimpleTooltip label={label}>
                            <span className="truncate">{label}</span>
                        </SimpleTooltip>
                    </span>
                )
            };
        }),
        ...(boundId && !boundModel ? [{value: boundId, label: t('mapInteractionPoint.appearanceUnavailable'), disabled: true}] : [])
    ];
    const roomId = boundModel?.roomId ?? current.roomId,
        position = boundModel?.position ?? current.position,
        rotation = boundModel?.rotation ?? current.rotation;
    return (
        <fieldset data-interaction-point-panel={point.id} className="m-0 grid min-w-0 gap-0.5 border-0 p-0">
            <legend className="sr-only">{t('mapInteractionPoint.panelTitle')}</legend>
            <MapField
                control="map-interaction-point-panel.name"
                value={current.name}
                onCommit={name =>
                    edit(next => {
                        next.name = name;
                    })
                }
            />
            <Combobox
                label={t('mapInteractionPoint.appearance')}
                placeholder={t('mapInteractionPoint.appearancePlaceholder')}
                emptyText={t('mapInteractionPoint.appearanceEmpty')}
                clearLabel={t('mapInteractionPoint.appearanceClear')}
                openLabel={t('mapInteractionPoint.appearanceOpen')}
                items={modelOptions}
                value={boundId ?? null}
                onValueChange={placedModelId =>
                    edit(next => {
                        if (placedModelId === null) {
                            delete next.appearance;
                            return;
                        }
                        const model = modelsById.get(placedModelId);
                        if (model) bindInteractionPointToPlacedModel(next, model);
                    })
                }
            />
            <p className="map-help">{t('mapInteractionPoint.appearanceHelp')}</p>
            <MapField
                control="map-interaction-point-panel.room"
                value={roomId}
                choices={rooms.map(room => ({value: room.id, label: room.name || room.id}))}
                onCommit={nextRoomId =>
                    edit(next => {
                        next.roomId = nextRoomId;
                    })
                }
            />
            <TextResourceField
                label={t('mapInteractionPoint.prompt')}
                value={current.prompt}
                onChange={prompt =>
                    edit(next => {
                        next.prompt = prompt;
                    })
                }
            />
            <MapField
                control="map-interaction-point-panel.duration"
                value={secondsFromTicks(current.duration)}
                onCommit={seconds =>
                    edit(next => {
                        next.duration = ticksFromSeconds(seconds);
                    })
                }
            />
            <CheckField
                label={t('mapInteractionPoint.enabled')}
                help={t('mapInteractionPoint.enabledHelp')}
                checked={current.enabled !== false}
                onCommit={enabled =>
                    edit(next => {
                        if (enabled) delete next.enabled;
                        else next.enabled = false;
                    })
                }
            />
            <TextField
                label={t('mapInteractionPoint.group')}
                help={t('mapInteractionPoint.groupHelp')}
                maxLength={256}
                value={current.group ?? ''}
                onCommit={group =>
                    edit(next => {
                        const name = mapObjectGroupName(group);
                        if (name) next.group = name;
                        else delete next.group;
                    })
                }
            />
            <fieldset className="contents">
                <legend className="sr-only">{t('mapInteractionPoint.location')}</legend>
                <VectorField
                    label={t('mapShell.vector.position')}
                    help={t('mapInteractionPoint.frameHint')}
                    value={position}
                    onCommit={value =>
                        edit(next => {
                            value.forEach((entry, index) => {
                                next.position[index] = entry;
                            });
                        })
                    }
                />
                <VectorField
                    label={t('mapShell.vector.rotation')}
                    degrees
                    value={rotation}
                    onCommit={value =>
                        edit(next => {
                            value.forEach((entry, index) => {
                                next.rotation[index] = entry;
                            });
                        })
                    }
                />
            </fieldset>
            {shown.length ? (
                <div data-interaction-point-problems="">
                    {shown.map((problem, index) => (
                        <PanelWarning key={problem.path + ':' + problem.code + ':' + index} tone={interactionPointProblemAdvisory(problem) ? 'warn' : 'danger'}>
                            {interactionPointProblemText(problem)}
                        </PanelWarning>
                    ))}
                </div>
            ) : null}
        </fieldset>
    );
}
