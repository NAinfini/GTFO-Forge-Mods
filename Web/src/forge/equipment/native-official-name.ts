import {nativeNameKey} from './native-name-key.ts';
import officialNames from './native-name-zh.json' with {type: 'json'};

/** 游戏自带的简体中文名（`native-name-zh.json`，由 `Tools/Forge/build-native-name-zh.ts` 从游戏文本表生成）。
 *  游戏没有中文的名字返回 undefined，调用处继续显示英文。单独成文件：只要物品名的代码（地图命令的导入链）不会因此读到这份资源生成的 JSON。 */
export const officialZhName = (english: string): string | undefined => (officialNames as Record<string, string>)[nativeNameKey(english)];
