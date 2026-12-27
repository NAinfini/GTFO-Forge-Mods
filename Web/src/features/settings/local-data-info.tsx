import {useQuery} from '@tanstack/react-query';
import {Link} from '@tanstack/react-router';
import {CalendarClock, Timer} from 'lucide-react';
import {siteConfigQuery} from '../../shared/api/queries.ts';
import type {SiteConfig} from '../../forge/api-contract.ts';
import {editorsHere} from '../../shared/desktop-host.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {Skeleton} from '../../shared/ui/skeleton.tsx';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {SettingsBlock} from './settings-section.tsx';
import {StatTile} from '../../shared/visual/pieces.tsx';
import {contentLooks, type Look} from '../../shared/visual/kinds.ts';
import {toneInk} from '../../shared/visual/tone.ts';
import {cn} from '../../shared/lib/utils.ts';
import {formatBytes} from '../../shared/i18n/format.ts';

// 三步是顺序，不是类别：卡片和序号都是中性的。只有每步的入口链接前有一个小图标，用它要去的那一页的含义色（模型库、装备工坊、社区）。
const steps: readonly {look: Look; title: string; guide: string; to: '/models' | '/workshop' | '/install' | '/community'; hash?: string; link: string}[] = [
    {
        look: contentLooks.model,
        title: 'settings.resource.previewTitle',
        guide: 'settings.resource.previewGuide',
        to: '/models',
        link: 'settings.resource.openLibrary'
    },
    {
        look: contentLooks.weapon,
        title: 'settings.resource.saveTitle',
        guide: 'settings.resource.saveGuide',
        to: editorsHere() ? '/workshop' : '/install',
        link: 'settings.resource.openWorkshop'
    },
    {
        look: contentLooks.community,
        title: 'settings.resource.shareTitle',
        guide: 'settings.resource.shareGuide',
        to: '/community',
        hash: 'browse',
        link: 'settings.resource.openCommunity'
    }
];

/** The server's download allowance, or null when the answer is missing or not a sane allowance. */
function downloadLimits(config: SiteConfig | undefined) {
    const limits = config?.downloadLimits;
    return limits &&
        Number.isSafeInteger(limits.perMinute) &&
        limits.perMinute >= 1 &&
        Number.isSafeInteger(limits.bytesPerDay) &&
        limits.bytesPerDay >= 1 &&
        limits.dayReset === 'UTC'
        ? limits
        : null;
}

const body = 'm-0 text-ui leading-relaxed text-fg-2';

/** Library help, download allowances and provenance within Local data. */
export function LocalDataInfo() {
    useLanguage();
    const config = useQuery(siteConfigQuery);
    const limits = downloadLimits(config.data);
    return (
        <>
            {/* 页名在站壳顶栏上；这一句免责声明本身是信息，作为一行小字留在最上面。 */}
            <p className="m-0 text-ui-sm text-fg-3">{t('settings.resource.purpose')}</p>
            <SettingsBlock title={t('settings.resource.guideTitle')}>
                {/* 三步：看、存、分享。中性卡片，序号是同一个中性圆标。 */}
                <ol className="m-0 grid list-none grid-cols-3 gap-3 p-0 max-[900px]:grid-cols-1">
                    {steps.map(({look, ...step}, index) => (
                        <li key={step.title} className="grid min-w-0 content-start gap-2 rounded-control border border-line bg-raised p-4">
                            <span className="flex items-center gap-2.5 text-ui font-semibold text-fg-1">
                                <span
                                    aria-hidden="true"
                                    className="flex size-6 shrink-0 items-center justify-center rounded-full border border-line-strong font-mono text-ui-sm text-fg-2 tabular-nums"
                                >
                                    {index + 1}
                                </span>
                                {t(step.title)}
                            </span>
                            <p className="m-0 text-ui-sm text-fg-2">{t(step.guide)}</p>
                            <Link
                                to={step.to}
                                hash={step.hash}
                                className="inline-flex min-h-8 w-fit items-center gap-1.5 text-ui text-accent-ink underline-offset-4 hover:decoration-2 pointer-coarse:min-h-11"
                            >
                                <look.icon aria-hidden="true" className={cn('size-4 shrink-0', toneInk[look.tone])} />
                                {t(step.link)}
                            </Link>
                        </li>
                    ))}
                </ol>
            </SettingsBlock>
            <SettingsBlock title={t('settings.resource.downloadTitle')}>
                <SettingsBlock>
                    {config.isPending ? (
                        <Skeleton className="h-16 w-full" />
                    ) : (
                        <>
                            {/* 两个真实上限各占一格；整句仍然写出来，读屏和复制都读它。 */}
                            {limits && (
                                <div className="grid grid-cols-2 gap-2 max-[600px]:grid-cols-1">
                                    <StatTile
                                        icon={Timer}
                                        tone="neutral"
                                        label={t('settings.resource.perMinute')}
                                        value={limits.perMinute}
                                        detail={t('settings.resource.downloads')}
                                    />
                                    <StatTile
                                        icon={CalendarClock}
                                        tone="neutral"
                                        label={t('settings.resource.perDay')}
                                        value={formatBytes(limits.bytesPerDay)}
                                    />
                                </div>
                            )}
                            <p
                                id="download-allowance"
                                role="status"
                                className={limits ? 'm-0 text-ui text-fg-2' : 'm-0 text-ui font-semibold text-warn'}
                                data-state={limits ? 'ready' : 'unavailable'}
                            >
                                {limits
                                    ? t('settings.resource.downloadAllowance', {minute: limits.perMinute, bytes: formatBytes(limits.bytesPerDay)})
                                    : t('settings.resource.limitsUnavailable')}
                            </p>
                        </>
                    )}
                </SettingsBlock>
                <SettingsBlock>
                    <p className={body}>{t('settings.resource.counting')}</p>
                    <p className={body}>{t('settings.resource.otherLimits')}</p>
                </SettingsBlock>
                <SettingsBlock title={t('settings.resource.limitHelpTitle')}>
                    <p className={body}>{t('settings.resource.limitHelp')}</p>
                </SettingsBlock>
            </SettingsBlock>
            <SettingsBlock title={t('settings.resource.rightsTitle')}>
                <SettingsBlock>
                    <p className={body}>{t('settings.resource.rights')}</p>
                    <InlineNotice tone="warn" title={t('settings.resource.respect')} />
                </SettingsBlock>
                <SettingsBlock title={t('settings.resource.trackingTitle')}>
                    <p className={body}>{t('settings.resource.audit')}</p>
                    <p className={body}>{t('settings.resource.localMods')}</p>
                </SettingsBlock>
            </SettingsBlock>
        </>
    );
}
