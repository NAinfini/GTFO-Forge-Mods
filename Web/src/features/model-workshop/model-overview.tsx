import {MousePointerClick} from 'lucide-react';
import {flattenComposedModel, type ComposedModel} from '../../forge/composed-model.ts';
import type {ModelLibraryEntry} from '../../forge/model-parts-library.ts';
import {canonicalResourceJson} from '../../forge/json.ts';
import type {EditorContext} from '../../shared/editor/definition.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {Empty} from '../../shared/ui/empty.tsx';
import {PanelBody, PanelSection} from '../../shared/ui/panel-section.tsx';
import {Lamp} from '../../shared/ui/status-badge.tsx';
import {entriesBySource} from './model-workshop-library.ts';

/** 整件能否进游戏：每个原版零件都过了游戏内探针才算能进。零件表没读到时不下结论。 */
function gameReadiness(
    model: ComposedModel,
    library: readonly ModelLibraryEntry[],
    status: 'loading' | 'ready' | 'error'
): {total: number; pending: number} | null {
    if (status !== 'ready') return null;
    let leaves: ReturnType<typeof flattenComposedModel>['parts'];
    try {
        leaves = flattenComposedModel(model).parts;
    } catch {
        return null;
    }
    if (!leaves.length) return null;
    const entries = entriesBySource(library);
    return {
        total: leaves.length,
        pending: leaves.filter(leaf => entries.get(canonicalResourceJson({resource: leaf.resource, selection: leaf.selection}))?.availability !== 'game-ready')
            .length
    };
}

/** 没选零件时的右栏：一行写整件能否进游戏和零件数。 */
export function ModelOverview({
    context,
    library,
    libraryStatus
}: {
    context: EditorContext<ComposedModel>;
    library: readonly ModelLibraryEntry[];
    libraryStatus: 'loading' | 'ready' | 'error';
}) {
    const game = gameReadiness(context.document, library, libraryStatus);
    if (!game)
        return <Empty variant="inline" className="py-12" icon={<MousePointerClick className="size-5 text-fg-4" />} title={t('modelWorkshop.selectPartHint')} />;
    return (
        <PanelBody data-model-overview="">
            <PanelSection>
                <div data-model-game={game.pending ? 'pending' : 'ready'} className="flex min-h-row min-w-0 items-center gap-2 text-ui">
                    <Lamp tone={game.pending ? 'warn' : 'ok'} />
                    <span className={game.pending ? 'min-w-0 flex-1 truncate text-warn' : 'min-w-0 flex-1 truncate text-fg-1'}>
                        {t(game.pending ? 'modelWorkshop.runtimePending' : 'modelWorkshop.runtimeReady')}
                    </span>
                    <span className="shrink-0 tabular-nums text-ui-sm text-fg-3">{t('modelWorkshop.partCount', {count: game.total})}</span>
                </div>
            </PanelSection>
        </PanelBody>
    );
}
