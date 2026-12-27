/** 原版敌群块（`EnemyGroup`）的可读名字：块名是设计师的英文内部名（「Hibernate Easy Small Mix A」），按词翻成
 *  玩家的叫法，词表在文案的 `groupWord.*`。名字只在界面上换，块编号与原版名不变，搜索两种名字都认。 */
import {nativeNameLabel} from './map-native-names.ts';

export const nativeEnemyGroupLabel = (name: string): string =>
    nativeNameLabel(name, {prefix: 'mapDoorInspector.groupWord.', split: /[\s_.\-]+/, drop: /^l\d$/i});
