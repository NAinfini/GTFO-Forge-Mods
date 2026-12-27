/** 摘要行（共享的 `SummaryRow`）的弹窗自己管开关（不受控）。「整关」页和检查器里的摘要行按页面上的标记打开、关掉它：
 *  打开是点那一行，关掉是点弹窗标题栏的 ✕，都走弹窗自己的路径（焦点回到原来那一行）。 */

interface SummaryDialogs {
    /** 页面上那一行的属性（包在 `SummaryRow` 外面）。 */
    row: (id: string) => Record<string, string>;
    /** 弹窗正文最外层的属性：关弹窗、找字段时按它找到这一层。 */
    dialog: (id: string) => Record<string, string>;
    /** 点开一行；找不到（页还没挂上）或这一行不能点时返回 false，弹窗已经开着时直接返回 true。 */
    open: (id: string) => boolean;
    /** 弹窗里的那一个字段：`data-editor-field` 的值，或一个选择器。 */
    field: (id: string, field: string) => HTMLElement | null;
}

const DIALOG_MARKS: string[] = [];

function summaryDialogs(rowMark: string, dialogMark: string): SummaryDialogs {
    DIALOG_MARKS.push(dialogMark);
    const body = (id: string) => document.querySelector<HTMLElement>(`[${dialogMark}="${CSS.escape(id)}"]`);
    return {
        row: id => ({[rowMark]: id}),
        dialog: id => ({[dialogMark]: id}),
        open: id => {
            const key = CSS.escape(id),
                button = document.querySelector<HTMLElement>(
                    `[${rowMark}="${key}"] [data-slot=summary-focus-row],[${rowMark}="${key}"][data-slot=summary-focus-row]`
                );
            if (!button || button.getAttribute('aria-disabled') === 'true') return false;
            if (!body(id)) button.click();
            return true;
        },
        field: (id, field) => {
            const root = body(id);
            if (!root) return null;
            if (root.getAttribute('data-editor-field') === field) return root;
            const exact = [...root.querySelectorAll<HTMLElement>('[data-editor-field]')].find(element => element.getAttribute('data-editor-field') === field);
            if (exact) return exact;
            try {
                return root.querySelector<HTMLElement>(field);
            } catch {
                return null;
            }
        }
    };
}

/** 左栏「整关」页的摘要行。 */
export const levelDialogs = summaryDialogs('data-level-row', 'data-level-dialog');
/** 检查器里对象的摘要行（门的编号五项、终端的密码 / 指令 / 日志、区域内容……）。 */
export const objectDialogs = summaryDialogs('data-object-row', 'data-object-dialog');

/** 关掉开着的摘要弹窗（定位到画布、打开添加对话框之前）。 */
export function closeSummaryDialogs(): void {
    for (const mark of DIALOG_MARKS)
        for (const body of document.querySelectorAll<HTMLElement>(`[${mark}]`))
            body.closest('[data-editor-dialog]')?.querySelector<HTMLElement>('[data-slot=dialog-close]')?.click();
}
