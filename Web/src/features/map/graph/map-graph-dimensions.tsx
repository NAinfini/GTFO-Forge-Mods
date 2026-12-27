/** 画布切换和管理已有维度；新增入口与建房、建区域放在一起。 */
import {useState} from 'react';
import {Copy, Ellipsis, Trash2} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {Input} from '../../../shared/ui/input.tsx';
import {Popover, PopoverContent, PopoverTitle, PopoverTrigger} from '../../../shared/ui/popover.tsx';
import {MapDimensionSelect} from '../map-dimension-select.tsx';
import {dimensionName, removeDimension, renameDimension} from '../../../forge/map/map-dimensions.ts';
import {validateNativeAuthoring} from '../../../forge/map/map-native-authoring.ts';
import {nativeNumber} from '../../../forge/map/map-native-values.ts';
import {ownDimensionSettings} from '../../../forge/map/map-dimension-environment.ts';
import {vanillaDimensionChoices, vanillaDimensionSummary} from '../../../forge/map/map-vanilla-dimensions.ts';
import {DimensionJourneys} from '../level/map-dimension-journey.tsx';
import {useMapSpawnData} from '../state/map-panel-data.ts';
import type {MapState} from '../state/map-state.ts';

export function GraphDimensions({store, editable}: {store: MapState; editable: boolean}) {
    const {data} = useMapSpawnData(store);
    const project = store.doc.project;
    const [name, setName] = useState<string | null>(null);
    if (!project?.native?.dimensions.length) return null;
    const current = store.dimensionId,
        dimensions = project.native.dimensions;
    const label = current ? dimensionName(project, current) : t('mapShell.realityDimension');
    const vanilla = nativeNumber(dimensions.find(row => row.id === current)?.fields.DimensionData),
        vanillaRow = data && vanilla !== undefined ? vanillaDimensionChoices(data).find(row => row.id === vanilla) : undefined;
    const remove = () => {
        if (!current) return;
        if (
            store.undoableDelete(t('map.deletedNamed', {name: label}), () =>
                store.change(next => {
                    validateNativeAuthoring(next);
                    removeDimension(next, current);
                })
            )
        )
            void store.selectDimension(null);
    };
    const rename = (value: string) => {
        const next = value.trim();
        if (current && next && next !== label) store.change(project => renameDimension(project, current, next));
        setName(null);
    };
    return (
        <div className="map-graph-dimensions" data-graph-dimensions="">
            <MapDimensionSelect store={store} />
            {current && editable ? (
                <Popover onOpenChange={open => setName(open ? label : null)}>
                    <PopoverTrigger
                        render={
                            <IconButton
                                size="icon-sm"
                                variant="ghost"
                                label={t('mapOutline.dimensionRename')}
                                icon={<Ellipsis />}
                                data-graph-dimension-menu=""
                            />
                        }
                    />
                    <PopoverContent align="start" className="grid max-h-[min(36rem,var(--available-height))] w-96 gap-2 overflow-auto p-3">
                        <PopoverTitle className="text-ui font-semibold">{label}</PopoverTitle>
                        {vanilla !== undefined ? (
                            // 引用原版的维度没有自己的数据：只读写明出处，改名和改内容都先复制一份。
                            <div className="grid gap-2" data-graph-dimension-vanilla={vanilla}>
                                {vanillaRow ? <p className="m-0 text-ui-sm text-fg-2">{vanillaDimensionSummary(vanillaRow)}</p> : null}
                                <p className="m-0 text-ui-sm text-fg-3">{t('mapShell.environment.vanillaDimension')}</p>
                                <Button
                                    size="sm"
                                    variant="secondary"
                                    className="justify-self-start"
                                    data-dimension-own=""
                                    disabled={!data}
                                    onClick={() => {
                                        if (data) store.change(next => ownDimensionSettings(next, current, data));
                                    }}
                                >
                                    <Copy />
                                    {t('mapShell.environment.ownDimension')}
                                </Button>
                            </div>
                        ) : (
                            <Input
                                value={name ?? label}
                                aria-label={t('mapOutline.dimensionRename')}
                                onChange={event => setName(event.target.value)}
                                onKeyDown={event => {
                                    if (event.key === 'Enter') rename(event.currentTarget.value);
                                }}
                                onBlur={event => rename(event.currentTarget.value)}
                            />
                        )}
                        <DimensionJourneys store={store} data={data} />
                        <Button size="sm" variant="secondary" className="justify-self-start text-danger-ink" onClick={remove}>
                            <Trash2 />
                            {t('mapOutline.deleteDimension')}
                        </Button>
                    </PopoverContent>
                </Popover>
            ) : null}
        </div>
    );
}
