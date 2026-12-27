import {NotebookText} from 'lucide-react';
import {t} from '../../../../shared/i18n/i18n.ts';
import {authoringFields, useMapStore, type MapState} from '../../state/map-state.ts';
import {NativeAuthoring} from '../../inspector/map-native-editor.tsx';
import {levelDialogs} from '../../map-summary-dialog.ts';
import {BriefingPanel, briefingProgress} from '../map-level-settings.tsx';
import {PanelCard, PanelStack} from './map-panel-card.tsx';

/** 「简报」：关卡名和玩家进关前读到的每一段简报，一张卡，卡头写写了几段。改动即时写进工程。 */
export function MapBriefingPanel({store, nested = false}: {store: MapState; nested?: boolean}) {
    useMapStore(store, authoringFields);
    const project = store.doc.project;
    if (!project) return null;
    const content = (
        <NativeAuthoring store={store}>
            {({game, data}) => {
                const progress = briefingProgress(project, game, data);
                return (
                    <PanelCard
                        {...levelDialogs.row('briefing')}
                        folded={nested}
                        icon={NotebookText}
                        tone="map"
                        title={t('mapShell.briefing.card')}
                        meta={<span className={progress.filled < progress.total ? 'text-warn' : undefined}>{t('mapShell.briefing.progress', progress)}</span>}
                    >
                        <div {...levelDialogs.dialog('briefing')} className="grid min-w-0 gap-1">
                            <BriefingPanel store={store} />
                        </div>
                    </PanelCard>
                );
            }}
        </NativeAuthoring>
    );
    return nested ? content : <PanelStack data-panel="briefing">{content}</PanelStack>;
}
