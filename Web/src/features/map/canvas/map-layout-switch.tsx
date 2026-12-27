import {t} from '../../../shared/i18n/i18n.ts';
import {ToggleGroup, ToggleGroupItem} from '../../../shared/ui/toggle-group.tsx';
import {useMapStore, type MapLayout, type MapState} from '../state/map-state.ts';

const layouts: readonly MapLayout[] = ['2d', '3d', 'split'];
const layoutText: Record<MapLayout, string> = {'2d': '2D', '3d': '3D', split: '2D+3D'};

/** 版式切换：只看结构图 / 只看 3D / 并排。整页只有一份：挨着 3D 工具条的移动/旋转，只看结构图时挂在结构图工具条上；窄屏没有并排。 */
export function MapLayoutSwitch({store}: {store: MapState}) {
    useMapStore(store, s => [s.view.layout, s.view.narrow] as const);
    const shown = store.view.shown;
    return (
        <ToggleGroup
            size="sm"
            aria-label={t('mapCanvas.layout.label')}
            value={[shown]}
            onValueChange={next => {
                const value = next[0];
                if (value && value !== shown) store.setLayout(value as MapLayout);
            }}
        >
            {layouts
                .filter(layout => !store.view.narrow || layout !== 'split')
                .map(layout => (
                    <ToggleGroupItem key={layout} id={'view-' + layout} value={layout} data-layout={layout}>
                        {layoutText[layout]}
                    </ToggleGroupItem>
                ))}
        </ToggleGroup>
    );
}
