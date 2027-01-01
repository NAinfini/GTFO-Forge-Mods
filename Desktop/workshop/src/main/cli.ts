// How the workshop's command line (Desktop/shell/cli) names itself.
import type { CliProgram } from '../../../shell/cli/protocol';

export const WORKSHOP_CLI: CliProgram = {
  command: 'forge',
  title: '工坊',
  switchPath: '左侧「设置」→「本机 AI 控制」打开「允许本机 AI 控制」',
  usage: `用法: forge [--timeout 秒] [--out 文件或文件夹] <命令> [参数]
  help [工具名]                 全部工具与做图流程；带工具名看它的参数（用某个工具前先看）
  context                       当前页面、打开的作品和摘要
  read [路径] [depth=2 offset=0 limit=50]   按路径读打开的作品
  run <工具名> [参数]           运行一个工具（help 里列出的任一个）
  batch <JSON 数组|@文件|->     多步编辑合成一次撤销，全成功才生效
  check | undo | redo           检查问题 / 撤销 / 重做
  open workshop=map work=<id>   打开作品（或 open page=<页面>）
  create workshop=map [start=<起点> name=<名字>]   新建作品（不带 start 列出起点）
  export [文件]                 当前作品的 JSON 写成文件（导出安装包用 run export_package mode=package）
  screenshot [文件]             工坊画面存成 PNG
参数写法: key=文字   key:=JSON（数字、true、数组、对象）   key=@文件（读成文字）   key=@base64:文件
          也可以整体给一个 JSON 对象：'{"a":1}'、@文件 或 -（标准输入）。引号多时用 @文件 或 -。
输出是一行 JSON；图片写成文件，返回路径。退出码: 0 成功，1 被拒绝，2 连不上工坊。`,
};
