import {useLayoutEffect, useRef} from 'react';
import {SelectField, type SelectFieldProps} from '../../../shared/ui/select.tsx';

/** 地图中的单行选择框：共用站点控件，长选项扩大列表，极长的已选名称才显示完整名称提示。 */
export function MapSelectField(props: SelectFieldProps) {
    const host = useRef<HTMLDivElement>(null),
        label = props.items.find(item => item.value === props.value)?.label;
    useLayoutEffect(() => {
        const root = host.current;
        if (!root || typeof label !== 'string') return;
        const update = () => {
            const control = root.querySelector<HTMLElement>('[data-slot=select-trigger],input[role=combobox]');
            if (!control) return;
            const text = control.querySelector<HTMLElement>('[data-slot=select-value]>span') ?? control;
            let clipped = text.scrollWidth > text.clientWidth;
            if (control instanceof HTMLInputElement) {
                const style = getComputedStyle(control),
                    canvas = document.createElement('canvas'),
                    context = canvas.getContext('2d');
                if (context) {
                    context.font = style.font;
                    clipped = context.measureText(label).width > control.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
                }
            }
            control.title = clipped ? label : '';
        };
        update();
        const observer = new ResizeObserver(update);
        observer.observe(root.firstElementChild ?? root);
        return () => observer.disconnect();
    }, [props.value, label]);
    return (
        <div ref={host} className="map-select-field contents">
            <SelectField {...props} popupClassName={['map-choice-popup', props.popupClassName].filter(Boolean).join(' ')} />
        </div>
    );
}
