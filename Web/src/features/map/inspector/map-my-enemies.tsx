import {MapField} from './map-fields.tsx';
import {useEffect, useRef, useState} from 'react';
import {prototypeById} from '../../../forge/enemy/enemy-editor-model.ts';
import {officialEnemyType, authoredEnemyReference} from '../../../forge/map/map-enemy-mounts.ts';
import {placeAuthoredEnemy, updateAuthoredEnemy} from '../../../forge/map/map-enemy-candidates.ts';
import type {MapEnemyBudget, MapZone} from '../../../forge/map/map-types.ts';
import {settled} from '../../../forge/storage/transaction-settle.ts';
import {communityEnemyWork, loadEnemyWorkVariant, useEnemyMapLibrary} from '../../enemy-editor/enemy-map-library.ts';
import {mapEnemyVersionFindings} from '../review/map-enemy-version.ts';
import type {MapState} from '../state/map-state.ts';
import {type Choice} from './map-fields.tsx';
import {Button} from '../../../shared/ui/button.tsx';
import {LoadingCard} from '../../../shared/ui/loading-state.tsx';
import {t} from '../../../shared/i18n/i18n.ts';
import {errorMessage} from '../../../forge/json.ts';

/** 「我的敌人」是作品库候选，选择时才安装；未安装的作品不会伪装成地图里的作者块。
 *  社区敌人先复制进作品库，再和本机作品走同一条安装路径，随地图包一起内嵌。 */
export function MyEnemyKindField({
    store,
    zone,
    budget,
    choices,
    onOfficial
}: {
    store: MapState;
    zone: MapZone;
    budget: MapEnemyBudget;
    choices: Choice[];
    onOfficial: (family: string) => void;
}) {
    const library = useEnemyMapLibrary(),
        [busy, setBusy] = useState(false),
        [error, setError] = useState('');
    const request = useRef<AbortController | null>(null);
    useEffect(() => () => request.current?.abort(), []);
    const works = library.library?.works ?? [],
        sourceId = authoredEnemyReference(budget.typeId)?.id;
    const selected = works.find(work => 'generated:Enemy:' + work.draft.id === sourceId);
    const finding = library.library ? mapEnemyVersionFindings(store.doc.project!, library.library).find(row => row.blockId === sourceId) : undefined,
        findingWork = finding && works.find(work => work.draft.id === finding.workId);
    const mine: Choice[] = works.map(work => {
        const prototype = prototypeById(library.library!.sources.profile, work.draft.prototypeId);
        const source = officialEnemyType(work.draft.sourceVariant?.enemyIdText ?? prototype?.native.primaryEnemyIdText);
        const available = !!source?.family && source.spawnable;
        return {
            value: 'work:' + work.key,
            label: work.draft.name + (available ? '' : ' · ' + t('enemy.mapPlacementUnavailable')),
            disabled: !available,
            group: t('enemy.library.mine')
        };
    });
    async function choose(key: string, updateOnly = false, controller = new AbortController()) {
        if (request.current !== controller) {
            request.current?.abort();
            request.current = controller;
        }
        const documentId = store.doc.documentId,
            expeditionId = store.doc.expeditionId;
        setBusy(true);
        setError('');
        try {
            const variant = await loadEnemyWorkVariant(await library.refresh(), key, controller.signal);
            if (controller.signal.aborted) return;
            if (documentId !== store.doc.documentId || expeditionId !== store.doc.expeditionId) throw Error(t('enemy.mapPlacementChanged'));
            store.change(project => {
                const current = project.zones.find(row => row.id === zone.id)?.enemies.find(row => row.id === budget.id);
                if (!current || JSON.stringify(current.typeId) !== JSON.stringify(budget.typeId) || current.enemyId !== budget.enemyId)
                    throw Error(t('enemy.mapPlacementChanged'));
                Object.assign(project, updateOnly ? updateAuthoredEnemy(project, variant) : placeAuthoredEnemy(project, zone.id, variant, budget.id).project);
            });
        } catch (reason) {
            if (!controller.signal.aborted) setError(errorMessage(reason));
        } finally {
            if (!controller.signal.aborted) setBusy(false);
        }
    }
    async function chooseCommunity() {
        if (busy) return;
        const controller = new AbortController();
        request.current?.abort();
        request.current = controller;
        setBusy(true);
        setError('');
        try {
            const {showPublishedProjectPicker} = await import('../../../shared/ui/published-project-picker.tsx');
            const picked = await showPublishedProjectPicker({
                kind: 'enemy',
                signal: controller.signal,
                preview: () => import('../../enemy-editor/enemy-project-preview.ts').then(module => module.mountEnemyProjectPreview)
            });
            if (!picked || controller.signal.aborted) {
                setBusy(false);
                return;
            }
            await choose(await communityEnemyWork(await library.refresh(), picked, controller.signal), false, controller);
        } catch (reason) {
            if (!controller.signal.aborted) {
                setError(errorMessage(reason));
                setBusy(false);
            }
        }
    }
    return (
        <div className="grid min-w-0 gap-2" data-map-my-enemies>
            <MapField
                control="map-my-enemies.enemyKind"
                value={selected ? 'work:' + selected.key : String(budget.enemyId)}
                choices={[...choices, ...mine]}
                disabled={busy}
                onCommit={value => {
                    if (value.startsWith('work:')) {
                        if (!busy) void choose(value.slice(5));
                    } else onOfficial(value);
                }}
            />
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void chooseCommunity()} data-map-enemy-community>
                {t('enemy.mapFromCommunity')}
            </Button>
            {library.loading && <LoadingCard label={t('enemy.mapLibraryLoading')} className="min-h-0 py-2" />}
            {(library.error || error) && (
                <p role="alert" className="m-0 text-ui-sm text-danger-ink">
                    {error || t('enemy.mapLibraryUnavailable')}
                </p>
            )}
            {!!library.library?.problems.length && (
                <p role="status" className="m-0 text-ui-sm text-warn">
                    {t('enemy.mapLibraryUnreadable')}
                </p>
            )}
            {finding && (
                <div className="grid gap-2 text-ui-sm" data-enemy-version={finding.status}>
                    <p className="m-0 text-warn">{t('enemy.mapVersion.' + finding.status, {name: finding.name})}</p>
                    {(finding.status === 'stale' || finding.status === 'unversioned') && findingWork && (
                        <Button size="sm" variant="secondary" disabled={busy || library.loading} onClick={() => void choose(findingWork.key, true)}>
                            {t('enemy.mapUpdateLatest')}
                        </Button>
                    )}
                </div>
            )}
            {!!library.error && (
                <Button
                    size="sm"
                    variant="secondary"
                    disabled={library.loading}
                    onClick={() => void settled(library.refresh()) /* 失败同时写入 library.error，界面已呈现 */}
                >
                    {t('enemy.mapRefreshLibrary')}
                </Button>
            )}
        </div>
    );
}
