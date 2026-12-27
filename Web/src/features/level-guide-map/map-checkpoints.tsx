import {RotateCcw, SearchX} from 'lucide-react';
import type {ReactNode} from 'react';
import {t} from '../../shared/i18n/i18n.ts';
import {pick} from '../../shared/level-guide/guide-data.ts';
import {objectLabel} from '../../shared/level-guide/guide-parts.tsx';
import {GuideCommandList} from '../../shared/level-guide/guide-command.tsx';
import {checkpointAnswer, progressActions, type GuideProgress} from '../../shared/level-guide/guide-checkpoints.ts';
import type {PublicCheckpoint} from '../../forge/level-guide/guide-public.ts';
import './guide-items.css';

const tr = (key: string, values?: Record<string, string | number>) => t('levelGuide.levelGuideMap.checkpoint.' + key, values);

/** 检查点：照抄指令查随机物品在哪，然后点它所在的候选区；查过没有的区标「这里没有」，只剩一个时自动确定。
 *  选定后地图淡化其他候选，后面的步骤、路线与队员都按选定的区域走；可以改选或重置。 */
export function CheckpointPicker({
    checkpoint,
    progress,
    onProgress,
    onHoverZone,
    compact = false,
    renderRead
}: {
    checkpoint: PublicCheckpoint;
    progress: GuideProgress;
    onProgress: (next: GuideProgress) => void;
    onHoverZone?: (zone: string | undefined) => void;
    /** 不是当前步时只留候选区按钮，指令与读法收起。 */
    compact?: boolean;
    renderRead?: (text: string) => ReactNode;
}) {
    const answer = checkpointAnswer(checkpoint, progress),
        out = progress.ruledOut[checkpoint.id] ?? [];
    const touched = !!progress.picks[checkpoint.id] || out.length > 0,
        hud = checkpoint.subject.kind === 'terminal';
    return (
        <section
            className="gm-checkpoint"
            data-compact={compact || undefined}
            data-checkpoint={checkpoint.id}
            data-answered={answer ? '' : undefined}
            aria-label={tr('title', {name: checkpoint.name})}
        >
            {!compact && (
                <GuideCommandList
                    commands={checkpoint.commands.map(command => ({text: command.text, purpose: pick(command.purpose)}))}
                    renderPurpose={renderRead}
                />
            )}
            {!compact && <p className="gm-checkpoint-read">{renderRead ? renderRead(pick(checkpoint.read)) : pick(checkpoint.read)}</p>}
            <div className="gm-checkpoint-pick">
                {!hud && <span className="gm-checkpoint-label">{answer ? tr('found', {name: checkpoint.name}) : tr('pick', {name: checkpoint.name})}</span>}
                <ul>
                    {checkpoint.candidates.map(candidate => {
                        const zone = candidate.zone.address,
                            isOut = out.includes(zone),
                            chosen = answer === zone;
                        return (
                            <li
                                key={zone}
                                data-state={chosen ? 'chosen' : isOut || answer ? 'out' : 'open'}
                                onMouseEnter={() => onHoverZone?.(zone)}
                                onMouseLeave={() => onHoverZone?.(undefined)}
                            >
                                <button
                                    type="button"
                                    className="gm-candidate"
                                    aria-pressed={chosen}
                                    onClick={() => onProgress(progressActions.pick(progress, checkpoint.id, zone))}
                                    onFocus={() => onHoverZone?.(zone)}
                                    onBlur={() => onHoverZone?.(undefined)}
                                >
                                    <span>{t('levelGuide.guidePage.foundHere')}</span>
                                    <strong>{objectLabel(candidate.zone)}</strong>
                                </button>
                                {!hud && !chosen && (
                                    <button
                                        type="button"
                                        className="gm-candidate-out"
                                        aria-pressed={isOut}
                                        onClick={() => onProgress(progressActions.ruleOut(progress, checkpoint.id, zone))}
                                    >
                                        <SearchX aria-hidden="true" />
                                        {isOut ? tr('undoOut') : tr('notHere')}
                                    </button>
                                )}
                            </li>
                        );
                    })}
                </ul>
                {touched && (
                    <button type="button" className="gm-checkpoint-reset" onClick={() => onProgress(progressActions.reset(progress, checkpoint.id))}>
                        <RotateCcw aria-hidden="true" />
                        {tr('reset')}
                    </button>
                )}
            </div>
        </section>
    );
}
