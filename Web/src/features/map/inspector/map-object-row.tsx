/** 检查器里选中对象的一行摘要（门的编号五项、终端的密码 / 指令 / 日志、区域内容……）：点一行打开只编辑这一项的弹窗。 */
import type {ReactNode} from 'react';
import {SummaryRow, type SummaryRowProps} from '../../../shared/ui/summary-row.tsx';
import {objectDialogs} from '../map-summary-dialog.ts';

export type ObjectRowProps = Omit<SummaryRowProps, 'dialogTitle' | 'dialogSize' | 'children'> & {
    /** 页面上的标记：打开、关掉这一行的弹窗按它找。 */
    id: string;
    /** 弹窗标题前半句「对象 · 内容」里的对象名。 */
    object: string;
    size?: SummaryRowProps['dialogSize'];
    children: ReactNode;
};

export function ObjectRow({id, object, size = 'md', children, ...props}: ObjectRowProps) {
    return (
        <div {...objectDialogs.row(id)} className="min-w-0">
            <SummaryRow compact {...props} dialogTitle={object ? object + ' · ' + props.label : props.label} dialogSize={size}>
                {/* `flush`：正文是字段浏览这类自己排版、自己滚动的整块，不再套一层网格。 */}
                <div {...objectDialogs.dialog(id)} className={props.flush ? 'contents' : 'grid min-w-0 gap-3'}>
                    {children}
                </div>
            </SummaryRow>
        </div>
    );
}
