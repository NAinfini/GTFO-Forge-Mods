import {DialogDescription, DialogTitle} from '../../shared/ui/dialog.tsx';

/** 地图对话框的标题块：Base UI 的标题（h2）与说明（p）直接就是可见的那一份，弹出层用它们的 id
 *  做 aria-labelledby / aria-describedby；说明的外观由 `map-workbench.css` 的
 *  `.map-dialog-sub` 决定。 */
export function DialogHeading({title, description}: {title: string; description?: string}) {
    return (
        <div className="map-dialog-titles">
            <DialogTitle>{title}</DialogTitle>
            {description && <DialogDescription className="map-dialog-sub">{description}</DialogDescription>}
        </div>
    );
}
