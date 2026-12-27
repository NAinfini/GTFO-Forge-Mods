import {Check, ShieldCheck, ShieldQuestion, TriangleAlert} from 'lucide-react';
import {Popover, PopoverContent, PopoverTitle, PopoverTrigger} from './popover.tsx';
import {hasMessage, t} from '../i18n/i18n.ts';
import {cn} from '../lib/utils.ts';
import {assertForgeJson, isRecord} from '../../forge/json.ts';

/** 报告里的项目码来自服务器：本页没有这一条的文字时给通用的一句，不把码露给玩家。 */
const reportText = (key: string, fallback: string) => (hasMessage('publication.' + key) ? t('publication.' + key) : t(fallback));

export interface PublicationReportData {
    checks: string[];
    warnings: string[];
}
const stringList = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === 'string');
const parsePublicationReport = (report: unknown): PublicationReportData | null => {
    let value = report;
    if (typeof value === 'string') {
        try {
            value = JSON.parse(value);
        } catch {
            return null;
        }
    }
    try {
        assertForgeJson(value, 'publication report');
    } catch {
        return null;
    }
    if (!isRecord(value) || !stringList(value.checks) || (value.warnings !== undefined && !stringList(value.warnings))) return null;
    return {checks: [...value.checks], warnings: [...(value.warnings ?? [])]};
};

/** The server's publication receipt as one compact status badge: green when every check passed, amber with a count
 *  when there are notes. The badge opens a small panel listing what was checked and each note. The React form of
 *  shared/ui/publication-checks.ts, which the DOM-owned map publisher still uses. */
export function PublicationReport({report, className}: {report: unknown; className?: string}) {
    const value = parsePublicationReport(report);
    const warnings = value?.warnings.length ?? 0,
        tone = !value ? 'text-fg-3 border-line' : warnings ? 'text-warn border-warn/50' : 'text-ok-ink border-ok/40';
    return (
        <Popover>
            <PopoverTrigger
                data-publication-report=""
                className={cn(
                    'inline-flex h-6 w-fit shrink-0 cursor-pointer items-center gap-1 rounded-key border bg-transparent px-1.5 text-label font-medium transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent',
                    tone,
                    className
                )}
            >
                {!value ? (
                    <ShieldQuestion aria-hidden="true" className="size-3.5" />
                ) : warnings ? (
                    <TriangleAlert aria-hidden="true" className="size-3.5" />
                ) : (
                    <ShieldCheck aria-hidden="true" className="size-3.5" />
                )}
                {!value ? t('publication.title') : warnings ? t('publication.warningCount', {count: warnings}) : t('publication.passed')}
            </PopoverTrigger>
            <PopoverContent align="start" className="w-80 gap-2">
                <PopoverTitle>{t('publication.title')}</PopoverTitle>
                {value ? (
                    <>
                        <ul className="m-0 grid list-none gap-1 p-0 text-ui-sm text-fg-2">
                            {value.checks.map(key => (
                                <li key={key} className="flex items-start gap-1.5">
                                    <Check aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-ok-ink" />
                                    {reportText(key, 'publication.otherCheck')}
                                </li>
                            ))}
                        </ul>
                        {value.warnings.map(key => (
                            <p key={key} className="m-0 flex items-start gap-1.5 text-ui-sm text-warn">
                                <TriangleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                                {reportText(key, 'publication.otherWarning')}
                            </p>
                        ))}
                    </>
                ) : (
                    <p className="m-0 text-ui-sm text-fg-3">{t('publication.unavailable')}</p>
                )}
            </PopoverContent>
        </Popover>
    );
}
