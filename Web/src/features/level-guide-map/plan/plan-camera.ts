import {MOTION, easeStandard} from './plan-motion.ts';
import type {PlanView, PlanViewSource} from './plan-types.ts';

/** 镜头：视图中心（米）与缩放（像素 / 米）。程序设置用缓动补间，滚轮缩放与拖动平移直接跟手。 */
export class PlanCamera {
    x = 0;
    z = 0;
    zoom = 4;
    width = 1;
    height = 1;
    min = 0.05;
    max = 80;
    private from = {x: 0, z: 0, zoom: 1};
    private to = {x: 0, z: 0, zoom: 1};
    private start = 0;
    private duration = 0;
    private animating = false;
    source: PlanViewSource = 'program';

    get moving() {
        return this.animating;
    }
    set(view: PlanView, source: PlanViewSource) {
        this.animating = false;
        this.source = source;
        this.x = view.x;
        this.z = view.z;
        this.zoom = this.clampZoom(view.zoom);
    }
    animate(view: PlanView, now: number, duration: number = MOTION.camera) {
        if (duration <= 0) {
            this.set(view, 'program');
            return;
        }
        this.from.x = this.x;
        this.from.z = this.z;
        this.from.zoom = this.zoom;
        this.to.x = view.x;
        this.to.z = view.z;
        this.to.zoom = this.clampZoom(view.zoom);
        this.start = now;
        this.duration = duration;
        this.animating = true;
        this.source = 'program';
    }
    /** 推进补间；返回本帧镜头是否变了。缩放按对数插值，放大缩小的速度感一致。 */
    step(now: number): boolean {
        if (!this.animating) return false;
        const t = Math.min(1, (now - this.start) / this.duration),
            e = easeStandard(t);
        const logA = Math.log(this.from.zoom),
            logB = Math.log(this.to.zoom);
        this.zoom = Math.exp(logA + (logB - logA) * e);
        this.x = this.from.x + (this.to.x - this.from.x) * e;
        this.z = this.from.z + (this.to.z - this.from.z) * e;
        if (t >= 1) this.animating = false;
        return true;
    }
    stop() {
        this.animating = false;
    }
    clampZoom(zoom: number) {
        return Math.min(this.max, Math.max(this.min, zoom));
    }
    /** 让矩形（米）以给定边距比例装进画面。 */
    viewFor(x0: number, z0: number, x1: number, z1: number, padding = 0.1): PlanView {
        const w = Math.max(1, x1 - x0),
            h = Math.max(1, z1 - z0);
        const zoom = Math.min(this.width / (w * (1 + padding * 2)), this.height / (h * (1 + padding * 2)));
        return {x: (x0 + x1) / 2, z: (z0 + z1) / 2, zoom: this.clampZoom(zoom)};
    }
    screenX(x: number) {
        return (x - this.x) * this.zoom + this.width / 2;
    }
    screenY(z: number) {
        return (this.z - z) * this.zoom + this.height / 2;
    }
    worldX(sx: number) {
        return (sx - this.width / 2) / this.zoom + this.x;
    }
    worldZ(sy: number) {
        return this.z - (sy - this.height / 2) / this.zoom;
    }
    /** 以屏幕点为中心缩放：指针下的那一点保持不动。 */
    zoomAt(sx: number, sy: number, factor: number) {
        const wx = this.worldX(sx),
            wz = this.worldZ(sy);
        this.animating = false;
        this.zoom = this.clampZoom(this.zoom * factor);
        this.x = wx - (sx - this.width / 2) / this.zoom;
        this.z = wz + (sy - this.height / 2) / this.zoom;
        this.source = 'user';
    }
    panBy(dx: number, dy: number) {
        this.animating = false;
        this.x -= dx / this.zoom;
        this.z += dy / this.zoom;
        this.source = 'user';
    }
}
