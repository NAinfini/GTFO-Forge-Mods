import {createContext, useContext, type ReactNode} from 'react';

// 只读的一块界面（例如手机上的工坊）：原生 fieldset 让里面的控件都点不动，按钮读同一个原因把自己画成停用并说明为什么，
// 免得看着能点、实际点不动。内容经 portal 渲染到别处时，用 ReadOnlyScope 包住内容本身（React 上下文跟着组件树走）。
const ReadOnlyReason = createContext<string | null>(null);

/** 所在的只读原因；不在只读块里为 null。 */
export const useReadOnlyReason = (): string | null => useContext(ReadOnlyReason);

/** 只给原因、不画 fieldset：内容经 portal 渲染进另一处 fieldset 时用。 */
export function ReadOnlyScope({reason, children}: {reason: string | null; children: ReactNode}) {
    return <ReadOnlyReason.Provider value={reason}>{children}</ReadOnlyReason.Provider>;
}

/** 有原因时整块只读：fieldset 停用里面的控件，按钮显示停用和原因；原因为 null 时照常可用。 */
export function ReadOnly({
    reason,
    className,
    children,
    ...data
}: {reason: string | null; className?: string; children: ReactNode} & {[key: `data-${string}`]: string | undefined}) {
    return (
        <ReadOnlyReason.Provider value={reason}>
            <fieldset disabled={!!reason} className={className} {...data}>
                {children}
            </fieldset>
        </ReadOnlyReason.Provider>
    );
}
