import {createListeners} from '../../../forge/lib/listeners.ts';

/** 地图 state 三片（文档、选中、视图）共用的订阅底座：每片自己记版本号，`emit` 通知读它的组件。 */
export class MapSlice {
    private listeners = createListeners();
    private version = 0;
    subscribe = this.listeners.subscribe;
    getSnapshot = (): number => this.version;
    emit = (): void => {
        this.version++;
        this.listeners.emit();
    };
}
