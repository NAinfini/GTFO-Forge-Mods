import * as React from 'react';
import {Copy} from 'lucide-react';
import {t} from '../i18n/i18n.ts';
import {cn} from '../lib/utils.ts';
import {Button} from './button.tsx';
import {notify} from './toast.tsx';
import {statusKinds, type StatusPageKind} from './status-kinds.ts';
import './status-page.css';

declare const __FORGE_VERSION__: string;

/** 没打开的那个地址：标在状态码上方的尺寸线上。 */
function currentAddress() {
    if (typeof window === 'undefined') return '';
    try {
        return decodeURI(window.location.pathname);
    } catch {
        return window.location.pathname;
    }
}

/** 状态码画成图纸主体：横向尺寸线标地址，纵向尺寸线标高度。读屏器只读文字栏里那行「HTTP 404」。 */
function StatusFigure({code}: {code: string}) {
    return (
        <div data-slot="status-page-figure" className="status-figure" aria-hidden="true">
            <span className="status-dim-x">
                <span className="status-address">{currentAddress()}</span>
            </span>
            <span className="status-dim-y" />
            <span className="status-code">{code}</span>
        </div>
    );
}

type StatusPageProps = {
    kind: StatusPageKind;
    /** page：一整个路由（顶栏下方整块）；area：一个工坊或一块工作区读不出来，填满它所在的容器。 */
    size?: 'page' | 'area';
    /** 短机读码（≤5 位，如 404）：画成图纸主体；没有码时画一格虚线空位。 */
    code?: string;
    title: string;
    /** 一句话：发生了什么或现在能做什么。 */
    body?: React.ReactNode;
    /** 按钮：重试、返回、回首页。 */
    actions?: React.ReactNode;
    /** 给作者看的原始错误信息：收进「详情」，详情条右端一个「复制错误信息」。 */
    detail?: string;
    className?: string;
};

/** 复制给作者的那段文字：标题、原始信息、地址、版本与时间，粘进反馈就能对上号。 */
function copyReport(title: string, detail: string) {
    const report = [title, detail, location.href, 'GTFO Forge v' + __FORGE_VERSION__, new Date().toISOString()].join('\n');
    navigator.clipboard.writeText(report).then(
        () => notify(t('status.copied'), {type: 'success', id: 'status-copy'}),
        () => notify(t('status.copyFailed'), {id: 'status-copy'})
    );
}

/** 全站唯一的故障与状态页：服务器故障、没有权限、未登录、页面不存在、维护、页面崩溃、一块工作区读不出来。
 *  每一句话都由调用方给（FORGE-FRAMEWORK §3.6）。Tools/Web/build-pages.ts 的静态文档画同一份标记。 */
function StatusPage({kind, size = 'page', code, title, body, actions, detail, className}: StatusPageProps) {
    const {icon: Icon, tone} = statusKinds[kind];
    return (
        <div data-slot="status-page" data-kind={kind} data-size={size} data-tone={tone} className={cn('status-stage status-tone', className)}>
            <section
                data-slot="status-page-sheet"
                className="status-sheet"
                data-figure={code ? 'code' : 'bay'}
                role={kind === 'failed' || kind === '500' ? 'alert' : undefined}
            >
                {code && <StatusFigure code={code} />}
                <div className="status-text">
                    {code ? (
                        <p data-slot="status-page-code" className="status-ref">
                            HTTP {code}
                        </p>
                    ) : (
                        <span data-slot="status-page-glyph" className="status-glyph" aria-hidden="true">
                            <Icon />
                        </span>
                    )}
                    <h2 data-slot="status-page-title" className="status-title">
                        {title}
                    </h2>
                    {body && (
                        <p data-slot="status-page-body" className="status-body">
                            {body}
                        </p>
                    )}
                    {actions && (
                        <div data-slot="status-page-actions" className="status-actions">
                            {actions}
                        </div>
                    )}
                </div>
                {detail && (
                    <div data-slot="status-page-detail" className="status-detail">
                        <details>
                            <summary>{t('status.detail')}</summary>
                            <pre>{detail}</pre>
                        </details>
                        <Button variant="ghost" size="sm" className="status-detail-copy" onClick={() => copyReport(title, detail)}>
                            <Copy />
                            {t('status.copy')}
                        </Button>
                    </div>
                )}
            </section>
        </div>
    );
}

export {StatusPage};
