/** 关卡变量的选择器：几份行为靠同一条关卡变量配合（例如「错误警报门」存下警报、「终端指令解除警报」找回它）。
 *  共享只认登记（关卡变量上记着哪份行为的哪张声明卡），同名不算，所以这里不让手写名字：从本关已有的同种变量里选一条，
 *  或敲一个名字新建一条。登记写在哪由提供 `LevelVariableBinderContext` 的地方决定（地图的挂载行写进工程）。 */
import {createContext, useContext, useEffect, useMemo, useState} from 'react';
import type {GraphDocument} from '../../forge/graph-document.ts';
import {levelDeclaration, levelVariableOf, levelVariablesFor, type LevelVariableChoice} from '../../forge/map/map-variables.ts';
import type {MapProject} from '../../forge/map/map-types.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {Combobox, type ComboboxOption} from '../../shared/ui/combobox.tsx';

export interface LevelVariableBinder {
    project: MapProject;
    bind: (document: GraphDocument, node: string, choice: LevelVariableChoice) => void;
}
export const LevelVariableBinderContext = createContext<LevelVariableBinder | null>(null);

/** 这张卡能不能用选择器：是一张「本关卡」声明卡，类型能做变量，且这里有地方写登记。 */
export function useLevelVariableBinder(document: GraphDocument | undefined, node: string | undefined): LevelVariableBinder | null {
    const binder = useContext(LevelVariableBinderContext);
    return binder && document && node && levelDeclaration(document, node)?.type ? binder : null;
}

const created = 'new:';
export function LevelVariableField({
    binder,
    document,
    node,
    label,
    disabled
}: {
    binder: LevelVariableBinder;
    document: GraphDocument;
    node: string;
    label: string;
    disabled: boolean;
}) {
    const type = levelDeclaration(document, node)?.type ?? null;
    const rows = useMemo(() => (type ? levelVariablesFor(binder.project, type) : []), [binder.project, type]);
    const current = levelVariableOf(binder.project, {behavior: document.id, node});
    const [typed, setTyped] = useState(current?.name ?? '');
    useEffect(() => setTyped(current?.name ?? ''), [current?.id, current?.name]);
    const fresh = typed.trim();
    const items: ComboboxOption[] = [
        ...rows.map(row => ({value: row.id, label: row.name})),
        ...(fresh && !rows.some(row => row.name === fresh)
            ? [{value: created + fresh, label: fresh, displayLabel: t('logic.variablePicker.create', {name: fresh})}]
            : [])
    ];
    return (
        <Combobox
            items={items}
            value={current?.id ?? null}
            label={label}
            hideLabel
            clearable={false}
            className="w-full"
            disabled={disabled || !type}
            placeholder={t('logic.variablePicker.placeholder')}
            emptyText={t('logic.variablePicker.empty')}
            clearLabel={t('logic.structuredField.clear')}
            openLabel={t('logic.variablePicker.open')}
            inputValue={typed}
            onInputValueChange={setTyped}
            onValueChange={next => {
                if (next) binder.bind(document, node, next.startsWith(created) ? {name: next.slice(created.length)} : {id: next});
            }}
        />
    );
}
