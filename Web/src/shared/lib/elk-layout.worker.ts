/** 结构图布局的后台线程：elkjs 自带的 worker 脚本在 worker 环境里自己接管 self.onmessage，主线程经 elk-api 发布局请求。 */
import 'elkjs/lib/elk-worker.min.js';
