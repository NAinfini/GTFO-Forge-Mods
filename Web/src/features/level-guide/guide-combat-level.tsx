import {lazy, Suspense, useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {Backpack, XIcon} from 'lucide-react';
import {t} from '../../shared/i18n/i18n.ts';
import {localText} from '../../shared/i18n/local-text.ts';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger} from '../../shared/ui/dialog.tsx';
import {LoadingRows} from '../../shared/ui/loading-state.tsx';
import {guideLevelQuery} from '../../shared/level-guide/guide-data.ts';
import {guideCombatAlternativeNote, guideCombatPlansQuery} from './guide-combat-loadouts.ts';

// 配装弹窗的内容连着装备数值目录（武器计算与模型），读者打开弹窗时才加载。
const GuideLevelLoadouts = lazy(() => import('./guide-combat.tsx').then(module => ({default: module.GuideLevelLoadouts})));

/** 关卡页里的完整配装：概览里一个按钮，点开是弹窗。 */
export function GuideLevelCombatReference({level}: {level: string}) {
    const [open, setOpen] = useState(false);
    const plans = useQuery(guideCombatPlansQuery).data;
    // 关卡攻略本身已经取过（同一个缓存），配装按概览里的队伍排位。
    const guide = useQuery({...guideLevelQuery(level), enabled: !!plans?.levels[level]?.length}).data;
    if (!plans?.levels[level]?.length || !guide) return null;
    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger render={<Button variant="secondary" className="mt-1 gap-2" />}>
                <Backpack aria-hidden="true" className="size-4" />
                {t('levelGuide.reference.teamLoadouts')}
            </DialogTrigger>
            <DialogContent size="xl" showCloseButton={false} className="flex flex-col gap-0 overflow-hidden p-0">
                <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
                    <DialogTitle className="m-0 flex items-center gap-2 text-section font-semibold text-fg-1">
                        <Backpack aria-hidden="true" className="size-4 text-fg-3" />
                        {t('levelGuide.reference.teamLoadouts')}
                    </DialogTitle>
                    <DialogClose render={<IconButton size="icon-sm" label={t('common.action.close')} icon={<XIcon />} />} />
                </div>
                <div className="min-h-0 overflow-y-auto p-4">
                    <p className="mb-4 mt-0 text-ui-sm leading-[1.65] text-fg-2">{localText(guideCombatAlternativeNote)}</p>
                    {open && (
                        <Suspense fallback={<LoadingRows label={t('levelGuide.loading')} />}>
                            <GuideLevelLoadouts level={level} guide={guide} plans={plans} />
                        </Suspense>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}
