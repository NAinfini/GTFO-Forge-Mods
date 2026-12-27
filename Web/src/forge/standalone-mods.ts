import identity from '../../../Mods/Release/release.json' with {type: 'json'};

export const localOnlyPackage = (name: string) => identity.localOnly.some(row => row.packageName === name);

/** 独立模组（合同 §1.4）：不进基础包发行集，各自用自己的打包脚本出 Thunderstore 包；包名、版本与依赖直接取发行身份
 *  Mods/Release/release.json 的 standalone 行，安装页（只用包名）与包暂存（Tools/Deployment/stage-packages.ts）都从这里读，不另抄一份。
 *  它们与基础包走同一条下载路径：包部署放进同一个存档、同一个下载接口。`project` 是模组在 Mods/ 下的项目名，页面显示用它；
 *  包名只用于下载与存档匹配。 */
export interface StandaloneMod {
    packageName: string;
    name: string;
    version: string;
    project: string;
    /** 发行身份里的 dependencies，原样（`作者-包名-版本`）。 */
    dependencies: readonly string[];
}

export const standaloneMods: readonly StandaloneMod[] = identity.standalone.map(row => ({
    packageName: row.packageName,
    name: row.packageName.slice(row.packageName.indexOf('-') + 1),
    version: row.version,
    project: row.identity.csprojs[0].split('/')[0],
    dependencies: row.dependencies
}));
