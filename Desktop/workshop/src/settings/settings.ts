// The workshop's settings window: the game profile with the start-up check and its one-click repair, live reload, the account and the
// online site, the data folder and the download cache, the version. Plain DOM: one small page needs no framework.
import type { WorkshopHost } from '../preload/preload';
import { canRepair, missingDependencies, packageState, profileReady, type Edition, type PackageState, type ProfileInfo } from '../profile-state';
import editorShell from '../../../../Web/locales/zh/editorShell.json';
import './settings.css';

const refusalReasons: Record<string, string | undefined> = editorShell;

const host = (window as unknown as { forgeHost: WorkshopHost }).forgeHost;
type View = Awaited<ReturnType<WorkshopHost['settings']>>;
type LastReload = NonNullable<Awaited<ReturnType<WorkshopHost['lastReload']>>>;
type Tone = 'ok' | 'warn' | 'danger' | 'idle';

// Tabler outline icons (MIT), on their 24 x 24 grid.
const ICONS = {
  info: 'M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0M12 9h.01M11 12h1v4h1',
  folder: 'M5 4h4l3 3h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2',
  selector: 'M8 9l4-4l4 4M16 15l-4 4l-4-4',
  check: 'M5 12l5 5L20 7',
  plus: 'M12 5v14M5 12h14',
  user: 'M8 7a4 4 0 1 0 8 0a4 4 0 0 0-8 0M6 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2',
};
const icon = (name: keyof typeof ICONS) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('icon');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
};

const root = document.getElementById('settings')!;
const el = <T extends HTMLElement = HTMLElement>(tag: string, props: Record<string, unknown> = {}, ...children: (Node | string | null | false)[]): T => {
  const node = Object.assign(document.createElement(tag), props) as T;
  node.append(...children.filter((c): c is Node | string => c !== null && c !== false));
  return node;
};
const message = (e: unknown) => (e as { message?: string })?.message ?? String(e);
async function run(job: () => unknown) {
  try {
    await job();
  } catch (e) {
    toast(message(e), 'danger');
    host.appLog('settings', message(e));
  }
}
const size = (bytes: number) => (bytes >= 1 << 30 ? (bytes / (1 << 30)).toFixed(2) + ' GB' : (bytes / (1 << 20)).toFixed(1) + ' MB');

// ---- small controls ----

/** kind: 'primary' for the one main action of a card, 'ghost' for a quiet one; an icon-only button names itself in `label`. */
function button(text: string | null, onclick: () => unknown, opts: { kind?: 'primary' | 'ghost'; icon?: keyof typeof ICONS; label?: string; disabled?: boolean; busy?: string } = {}) {
  const b = el<HTMLButtonElement>('button', { type: 'button', className: `btn ${opts.kind ?? ''} ${text ? '' : 'icon-only'}`, disabled: !!opts.disabled }, opts.icon ? icon(opts.icon) : null, text);
  if (!text && opts.label) (b.setAttribute('aria-label', opts.label), (b.dataset.tip = opts.label));
  b.onclick = async () => {
    b.disabled = true;
    if (opts.busy) b.textContent = opts.busy;
    await run(onclick);
    if (!b.isConnected) return;
    b.disabled = !!opts.disabled;
    if (opts.busy) b.textContent = text;
  };
  return b;
}
const badge = (text: string, tone: Tone) => el('span', { className: `badge ${tone}` }, el('i', { className: 'lamp' }), text);
const info = (text: string) => {
  const i = el('span', { className: 'info', tabIndex: 0 }, icon('info'));
  i.dataset.tip = text;
  i.setAttribute('aria-label', text);
  return i;
};
/** A path shown by its end (the folder's own name); the whole path is in its hover tip. */
const pathText = (path: string, className = 'sub') => {
  const p = el('div', { className: `${className} path` }, el('span', { dir: 'ltr', textContent: path }));
  p.dataset.tip = path;
  return p;
};
const row = (label: Node | string, sub: Node | string | null, ...end: (Node | null | false)[]) =>
  el(
    'div',
    { className: 'row' },
    el(
      'div',
      { className: 'text' },
      typeof label === 'string' ? el('div', { className: 'label', textContent: label }) : label,
      typeof sub === 'string' ? el('div', { className: 'sub', textContent: sub }) : sub,
    ),
    el('div', { className: 'end' }, ...end),
  );
const labelWithTip = (text: string, tip: string) => el('div', { className: 'label' }, text, info(tip));
/** A titled group: the title (with its tip and status) above a card of rows. */
const card = (title: string, titleTip: string | null, headEnd: Node | null, ...body: (Node | null | false)[]) =>
  el(
    'section',
    { className: 'group' },
    el('header', {}, el('h2', { textContent: title }), titleTip ? info(titleTip) : null, el('div', { className: 'end' }, headEnd)),
    el('div', { className: 'card' }, ...body),
  );

// ---- tooltip and toast: one of each for the page ----

const tipBox = el('div', { className: 'tip', role: 'tooltip' });
let tipTimer = 0;
function showTip(target: HTMLElement) {
  tipBox.textContent = target.dataset.tip ?? '';
  document.body.append(tipBox);
  const r = target.getBoundingClientRect();
  const w = tipBox.offsetWidth;
  const h = tipBox.offsetHeight;
  const x = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8);
  const below = r.top - h - 8 < 48; // the title bar takes the top of the window
  tipBox.style.left = `${x}px`;
  tipBox.style.top = `${below ? r.bottom + 6 : r.top - h - 6}px`;
}
const hideTip = () => (clearTimeout(tipTimer), tipBox.remove());
const tipTarget = (e: Event) => (e.target as Element | null)?.closest?.('[data-tip]') as HTMLElement | null;
document.addEventListener('mouseover', (e) => {
  const t = tipTarget(e);
  hideTip();
  if (t) tipTimer = window.setTimeout(() => showTip(t), 350);
});
document.addEventListener('focusin', (e) => {
  const t = tipTarget(e);
  hideTip();
  if (t?.matches(':focus-visible')) showTip(t);
});
document.addEventListener('focusout', hideTip);
document.addEventListener('scroll', hideTip, true);

const toasts = el('div', { className: 'toasts', role: 'status' });
document.body.append(toasts);
function toast(text: string, tone: Tone = 'ok') {
  const t = el('div', { className: `toast ${tone}` }, el('i', { className: 'lamp' }), el('span', { textContent: text }));
  toasts.append(t);
  setTimeout(() => t.remove(), tone === 'danger' ? 7000 : 3500);
}

// ---- profile picker: a button that opens the list of profiles, with adding a folder at its end ----

function profilePicker(view: View, profiles: ProfileInfo[], info: ProfileInfo | null) {
  const chosen = profiles.find((p) => p.path === view.profile) ?? info;
  const face = el<HTMLButtonElement>(
    'button',
    { type: 'button', className: `picker ${view.profile ? '' : 'empty'}` },
    el('div', { className: 'text' }, el('div', { className: 'label', textContent: view.profile ? (chosen?.name ?? view.profile) : '选择游戏档案' }), view.profile ? pathText(view.profile) : null),
    icon('selector'),
  );
  const menu = el('div', { className: 'menu', role: 'listbox' });
  const close = () => {
    menu.remove();
    face.setAttribute('aria-expanded', 'false');
    openMenu = null;
  };
  const choose = (path: string) => () => (close(), run(async () => (await host.setSettings({ profile: path }), render())));
  for (const p of profiles) {
    const item = el<HTMLButtonElement>(
      'button',
      { type: 'button', className: 'item', role: 'option', onclick: choose(p.path) },
      el('div', { className: 'text' }, el('div', { className: 'label', textContent: p.name }), pathText(p.path)),
    );
    if (p.path === view.profile) (item.append(icon('check')), item.setAttribute('aria-selected', 'true'));
    menu.append(item);
  }
  if (profiles.length) menu.append(el('hr'));
  menu.append(
    el<HTMLButtonElement>(
      'button',
      {
        type: 'button',
        className: 'item add',
        onclick: () => {
          close();
          void run(async () => {
            const [dir] = await host.openDialog('folder', undefined, 'profile');
            if (!dir) return;
            await host.call('profiles.add', { path: dir });
            await host.setSettings({ profile: dir });
            await render();
          });
        },
      },
      icon('plus'),
      '添加档案文件夹…',
    ),
  );
  face.setAttribute('aria-haspopup', 'listbox');
  face.onclick = () => {
    if (menu.isConnected) return close();
    face.after(menu);
    face.setAttribute('aria-expanded', 'true');
    openMenu = { menu, face, close };
    (menu.querySelector<HTMLElement>('[aria-selected]') ?? menu.querySelector('button'))?.focus();
  };
  return el('div', { className: 'picker-wrap' }, face);
}
let openMenu: { menu: HTMLElement; face: HTMLElement; close: () => void } | null = null;
document.addEventListener('mousedown', (e) => openMenu && !openMenu.menu.contains(e.target as Node) && !openMenu.face.contains(e.target as Node) && openMenu.close());
document.addEventListener('keydown', (e) => {
  if (!openMenu) return;
  const items = [...openMenu.menu.querySelectorAll<HTMLElement>('button')];
  const at = items.indexOf(document.activeElement as HTMLElement);
  if (e.key === 'Escape') {
    const face = openMenu.face;
    openMenu.close();
    face.focus();
  } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
  }
});

// ---- the cards ----

const STATE: Record<PackageState, { text: string; tone: Tone }> = {
  current: { text: '一致', tone: 'ok' },
  own: { text: '用档案里的', tone: 'idle' },
  differs: { text: '和工坊带的不一致', tone: 'warn' },
  missing: { text: '没装', tone: 'warn' },
};

function profileCard(view: View, profiles: ProfileInfo[], info: ProfileInfo | null) {
  const edition = view.edition as Edition;
  const lines = el('div', { className: 'checks' });
  const line = (name: string, version: string | null, state: string, tone: Tone, tip?: string) => {
    const s = el('span', { className: `state ${tone}`, textContent: state });
    if (tip) s.dataset.tip = tip;
    lines.append(
      el(
        'div',
        { className: `check ${tone}` },
        el('i', { className: 'lamp' }),
        el('span', { className: 'name', textContent: name }),
        el('span', { className: 'version num', textContent: version ?? '' }),
        s,
      ),
    );
  };
  let head: Node = badge('未选择', 'warn');
  let foot: Node | null = null;
  if (view.profile && info) {
    line('BepInEx', null, info.hasBepInEx ? '已装' : '没装', info.hasBepInEx ? 'ok' : 'danger', info.hasBepInEx ? undefined : (info.reason ?? '先用模组管理器给这个档案装上 BepInEx'));
    const hasEngine = !!info.pluginVersion;
    for (const p of hasEngine ? (info.packages ?? []) : []) {
      const state = packageState(p, edition);
      const { text, tone } = state === 'missing' && !p.shipped ? { text: '没装，开发版带不了', tone: 'danger' as Tone } : STATE[state];
      const tip = state === 'own' || !p.shipped ? '开发版没带内置包，用档案里现有的' : state === 'current' ? undefined : `工坊带的是 ${p.shipped}`;
      line(p.name, p.version ?? '—', text, tone, tip);
    }
    const missing = missingDependencies(info);
    for (const d of info.dependencies ?? []) {
      if (d.optional && !d.version) continue;
      line(
        d.name,
        d.packageVersion ?? d.version ?? '—',
        d.ok ? '已装' : d.version ? '版本太低，要更新' : '没装，要用模组管理器装',
        d.ok ? 'ok' : 'danger',
        d.ok ? undefined : `在 r2modman 里选这个档案，安装${d.version ? '最新版的 ' : ' '}${d.package}`,
      );
    }
    const pending = (info.packages ?? []).filter((p) => p.shipped && !p.current).length;
    const ready = profileReady(info, edition);
    // What blocks the profile that the repair cannot fix: BepInEx, a dependency, a package a development run has no copy of.
    const blocker = !info.hasBepInEx ? 'BepInEx' : (missing[0]?.name ?? (info.packages ?? []).find((p) => !p.shipped && !p.version)?.name);
    const readyLabel = !hasEngine ? 'MTFO 就绪' : edition === 'dev' && (info.packages ?? []).some((p) => !p.shipped) ? '就绪 · 开发版' : '就绪';
    head = ready ? badge(readyLabel, 'ok') : blocker ? badge(`缺 ${blocker}`, 'danger') : badge('需要修复', 'warn');
    const repair = () =>
      button(
        hasEngine ? '一键修复' : '安装 Forge',
        async () => {
          await host.call('plugin.install', { profile: view.profile });
          toast('已装好');
          await render();
        },
        { kind: 'primary', busy: '正在安装…' },
      );
    // The repair installs only the Forge packages; BepInEx and the mods the Forge packages need come from the mod manager.
    const help = !info.hasBepInEx
      ? 'BepInEx 没装：在 r2modman 里选这个档案，安装 BepInExPack_GTFO，装好后回来重新检查。'
      : missing.length
        ? `请在 r2modman 安装或更新 ${missing.map((d) => d.package).join('、')}。`
        : null;
    if (help)
      foot = el(
        'footer',
        {},
        el('span', { className: 'sub wrap', textContent: help }),
        button('重新检查', () => render()),
        hasEngine && canRepair(info) ? repair() : null,
      );
    else if (canRepair(info)) foot = el('footer', {}, el('span', { className: 'sub', textContent: hasEngine ? `${pending} 个 Forge 包需要更新` : '使用扩展功能时才需要 Forge' }), repair());
  } else if (view.profile) head = badge('读不到', 'danger');
  return card('游戏档案', null, head, el('div', { className: 'body' }, profilePicker(view, profiles, info), view.profile && info ? lines : null), foot);
}

function reloadCard(last: LastReload | null) {
  return card(
    '游戏内换代',
    '游戏是 Authoring 模式、本机当主机且没有别的玩家时，选「直接热加载」导出后不用重启就换上新内容；在关卡里会先自动退回大厅，换完再进同一关落在出生点；在大厅或 Rundown 选择界面里只换内容，不自动进关。',
    null,
    row('上次换代', last ? el('div', { className: 'sub', textContent: last.written ? new Date(last.written).toLocaleString() : '' }) : null, ...lastReload(last)),
  );
}

function lastReload(last: LastReload | null): Node[] {
  if (!last) return [el('span', { className: 'muted', textContent: '还没有' })];
  if (last.status === 'leaving') return [el('span', { className: 'sub', textContent: '正在退回大厅，换完再进同一关' })];
  if (last.status !== 'committed') {
    // The site's own player text for each refusal code (Web/locales/zh/editorShell.json); a code without one shows the generic line.
    const reason = refusalReasons[`reload.code.${last.code}`];
    const lobby = last.code === 'reload-lobby-not-clean' ? refusalReasons[`reload.lobby.${last.detail}`] : undefined;
    const text = el('span', { className: 'sub', textContent: reason ? (lobby ? `${reason} ${lobby}` : reason) : '被游戏拒绝' });
    text.dataset.tip = last.detail ? `${last.code}: ${last.detail}` : last.code;
    return reason ? [text, badge('被游戏拒绝', 'danger')] : [text];
  }
  const r = last.rejoin;
  const generation = badge(`第 ${last.generation} 代`, 'ok');
  if (r.state === 'in-level') return [el('span', { className: 'sub', textContent: `已重进 ${r.level}` }), generation];
  if (r.state === 'started') return [el('span', { className: 'sub', textContent: '正在重进' }), generation];
  if (r.state !== 'failed') return [generation];
  const failed = badge('重进没成功', 'warn');
  if (r.detail) failed.dataset.tip = r.detail;
  return [failed, generation];
}

function accountCard(view: View) {
  const a = view.account;
  const avatar = el('span', { className: `avatar ${a ? 'on' : ''}` }, a ? a.name.slice(0, 1).toUpperCase() : icon('user'));
  // The workshop's sign-in is the page's (the avatar at the top right of the main window); this card only shows it.
  const who = a
    ? row(
        el('div', { className: 'who' }, avatar, el('div', {}, el('div', { className: 'label', textContent: a.name }), el('div', { className: 'sub', textContent: '在工坊页面右上角的头像里退出' }))),
        null,
        null,
      )
    : row(el('div', { className: 'who' }, avatar, labelWithTip('未登录', '上传和下载社区内容时才需要登录。')), null, el('span', { className: 'sub', textContent: '在工坊页面右上角的头像里登录' }));
  return card('账号', null, null, who);
}

/** Where the workshop's pages take their data, models and account from. */
function connectionCard(view: View) {
  const site = el<HTMLInputElement>('input', { className: 'field', value: view.site, spellcheck: false, placeholder: 'https://gtfo-forge.ca' });
  site.setAttribute('aria-label', '网站地址');
  const save = () =>
    void run(async () => {
      const value = site.value.trim().replace(/\/+$/, '') || 'https://gtfo-forge.ca';
      if (value === view.site) return;
      try {
        await host.setSettings({ site: value });
        site.classList.remove('invalid');
        view.site = value;
        site.value = value;
        toast('网站地址已保存');
      } catch {
        site.classList.add('invalid');
        throw new Error('网站地址要写成 https://域名 的样子');
      }
    });
  site.onchange = save;
  site.onkeydown = (e) => e.key === 'Enter' && site.blur();
  return card('连接', null, null, row(labelWithTip('网站地址', '工坊里的页面从这个网站取数据、模型和账号。'), null, site));
}

function aiCard(view: View) {
  const on = el<HTMLInputElement>('input', { type: 'checkbox', className: 'switch', checked: view.aiControl });
  on.setAttribute('aria-label', '允许本机 AI 控制');
  on.onchange = () => void run(async () => (await host.setSettings({ aiControl: on.checked }), render()));
  const address = `http://127.0.0.1:${view.aiPort}`;
  const head = view.aiRunning ? badge(`已开启 · 端口 ${view.aiPort}`, 'ok') : view.aiControl ? badge('重启后开启', 'warn') : badge('已关闭', 'idle');
  const pending = view.aiControl !== view.aiRunning && view.edition !== 'dev';
  const connect =
    (view.aiControl || view.aiRunning) &&
    el(
      'div',
      { className: 'row stack' },
      el(
        'ol',
        { className: 'steps' },
        el('li', { textContent: `用能连 Chrome DevTools 协议的工具（比如 Claude Code 配 Playwright 或 chrome-devtools）连接 ${address}。` }),
        el('li', { textContent: '在页面列表里选地址以 forge-app://site/ 开头的那个，在页面里执行 window.forge.help()，读返回里的 guide：做关卡的流程和每类需求该用的工具。' }),
        el('li', { textContent: '之后用 window.forge.run(命令, 参数) 或 window.forge.batch 改图；导出、直接热加载也有同名命令。' }),
        el('li', {
          textContent: view.aiRunning ? '这个端口只开在本机，但本机上任何程序都能借它操控工坊窗口，用完请关掉开关。' : '开关在下次启动时生效；也可以用启动参数 --ai-control 临时打开，不动设置。',
        }),
      ),
      el(
        'div',
        { className: 'end' },
        button('复制地址', async () => (await navigator.clipboard.writeText(address), toast('已复制')), { kind: 'ghost' }),
        pending ? button('现在重新启动', () => host.relaunch(), { kind: 'primary' }) : null,
      ),
    );
  return card(
    '本机 AI 控制',
    null,
    head,
    row(labelWithTip('允许本机 AI 控制', '默认关。打开后，本机上的 AI 程序可以通过一个只在本机的端口直接操作工坊里的编辑器，不用点界面。'), '让本机的 AI 直接帮你做图', on),
    connect,
  );
}

// ---- update: checked quietly (here and once at start by the program); downloading and installing are two clicks of the user ----

type UpdateState =
  | { phase: 'idle' | 'checking' | 'latest' | 'error' | 'dev' }
  | { phase: 'available' | 'portable'; version: string; notice?: { message: string; detail?: string } }
  | { phase: 'ready'; version: string }
  | { phase: 'downloading'; version: string; received: number; total: number };
let update: UpdateState = { phase: 'idle' };
let updateHolder: HTMLElement | null = null;
let updateView: { view: View; version: string } | null = null;

function refreshUpdate() {
  if (updateHolder?.isConnected && updateView) updateHolder.replaceChildren(updateCard(updateView.view, updateView.version));
}
function setUpdate(next: UpdateState) {
  update = next;
  refreshUpdate();
}
async function checkUpdate() {
  setUpdate({ phase: 'checking' });
  const r = await host.checkUpdate();
  if (r.state === 'staged') setUpdate({ phase: 'ready', version: r.version });
  else if (r.state === 'available' || r.state === 'portable') setUpdate({ phase: r.state, version: r.version, notice: r.notice });
  else setUpdate({ phase: r.state });
}
function startUpdate(version: string) {
  setUpdate({ phase: 'downloading', version, received: 0, total: 0 });
  return host.downloadUpdate();
}
host.onUpdateProgress((received, total) => {
  const version = 'version' in update ? update.version : '';
  if (received < 0) void checkUpdate();
  else if (update.phase === 'downloading' || update.phase === 'available') setUpdate({ phase: 'downloading', version, received, total });
});
host.onUpdateReady((version) => setUpdate({ phase: 'ready', version }));
// Only the install (Squirrel reading the staged update) raises these; the downloaded update stays staged.
host.onUpdateNone(() => update.phase === 'ready' && toast('没有可安装的新版本', 'danger'));
host.onUpdateFailed(() => update.phase === 'ready' && toast('安装更新失败，详情在日志里', 'danger'));

function updateCard(view: View, version: string) {
  const edition = { dev: '开发版', installed: '安装版', portable: '便携版' }[view.edition];
  const u = update;
  const head = u.phase === 'available' || u.phase === 'portable' ? badge(`有新版本 ${u.version}`, 'warn') : u.phase === 'ready' ? badge('待安装', 'ok') : null;
  const sub = (text: string) => el('div', { className: 'sub', textContent: text });
  let state: Node | null = null;
  let end: Node;
  const recheck = (label = '检查更新') => button(label, () => checkUpdate(), { kind: 'ghost' });
  const notice = (n: { message: string; detail?: string }) => el('div', {}, sub(n.message), ...(n.detail ? [sub(n.detail)] : []));
  if (u.phase === 'available') {
    state = u.notice ? notice(u.notice) : sub(`新版本 ${u.version} 可以下载，要下载吗？下完后会再问你要不要安装。`);
    end = button('下载', () => startUpdate(u.version), { kind: 'primary' });
  } else if (u.phase === 'portable') {
    state = u.notice ? el('div', {}, notice(u.notice), sub('便携版不能自己更新，请下载新版的压缩包。')) : sub('便携版不能自己更新，请下载新版的压缩包。');
    end = recheck();
  } else if (u.phase === 'downloading') {
    state = sub(u.total > 0 ? `正在下载 ${u.version}：${Math.min(100, Math.floor((u.received / u.total) * 100))}%` : `正在下载 ${u.version}…`);
    end = button('下载中…', () => undefined, { disabled: true });
  } else if (u.phase === 'ready') {
    state = sub(`新版本 ${u.version} 已下载好，要安装吗？安装会重启工坊；没保存的作品会照常提示。`);
    end = button('安装', () => host.restartToUpdate(), { kind: 'primary' });
  } else {
    state =
      u.phase === 'latest'
        ? sub('已是最新版本')
        : u.phase === 'dev'
          ? sub('开发版不检查更新')
          : u.phase === 'error'
            ? sub('检查更新失败，详情在日志里')
            : u.phase === 'checking'
              ? sub('正在检查…')
              : null;
    end = u.phase === 'dev' ? el('span') : button(u.phase === 'checking' ? '检查中…' : '检查更新', () => checkUpdate(), { disabled: u.phase === 'checking' });
  }
  return card('更新', null, head, row(el('div', { className: 'label', textContent: `Forge 地图工坊 ${version} · ${edition}` }), state, end));
}

// ---- the first-run guide: three steps in this window, then the normal settings ----

let guideStep = 0;
const GUIDE_STEPS = 3;

function guideText(...paragraphs: (string | Node)[]) {
  return el('div', { className: 'guide-text' }, ...paragraphs.map((p) => (typeof p === 'string' ? el('p', { textContent: p }) : p)));
}

function guide(view: View, profiles: ProfileInfo[], info: ProfileInfo | null) {
  const steps: (() => Node)[] = [
    // 1: the game profile
    () =>
      el(
        'div',
        { className: 'guide-body' },
        card(
          '先要有一个游戏档案',
          null,
          null,
          el(
            'div',
            { className: 'body' },
            guideText(
              '工坊把做好的关卡装进 r2modman（模组管理器）里的一个 GTFO 档案。还没有的话先这样准备：',
              el(
                'ol',
                { className: 'steps' },
                el('li', { textContent: '安装 r2modman，选游戏 GTFO，新建一个档案。' }),
                el('li', { textContent: '在这个档案里安装 BepInExPack_GTFO、GTFO_API 和 MTFO。' }),
                el('li', { textContent: '回到工坊选中档案。带解锁条件的作品可能还需要 LocalProgression。' }),
              ),
            ),
          ),
        ),
        profileCard(view, profiles, info),
      ),
    // 2: sign in, optional
    () =>
      el(
        'div',
        { className: 'guide-body' },
        card(
          '登录（可以跳过）',
          null,
          null,
          el('div', { className: 'body' }, guideText('做图、导出、热加载都不用登录，作品只存在这台电脑上。只有上传或下载社区里的内容时才需要登录：在工坊页面右上角的头像里登录，用到时再登也行。')),
        ),
        accountCard(view),
      ),
    // 3: reload
    () =>
      el(
        'div',
        { className: 'guide-body' },
        card(
          '导出时直接热加载',
          null,
          null,
          el(
            'div',
            { className: 'body' },
            guideText(
              '导出窗口里排第一的「直接热加载」会把关卡装进你选的档案。游戏开着（Authoring 模式，本机当主机、没有别的玩家）时不用重启，直接换上新内容；在关卡里会先退回大厅，换完再进同一关，在大厅里只换内容。',
              '游戏没开，内容也照样装好，下次进游戏就是新的。游戏开着时 Forge 的模组文件装不进去，要先关游戏再点一键修复，关卡内容不受影响。',
              '想让本机的 AI 直接帮你做图，到设置里打开「本机 AI 控制」。',
            ),
          ),
        ),
      ),
  ];
  const last = guideStep === GUIDE_STEPS - 1;
  const next = view.profile || guideStep !== 0 ? '下一步' : '先跳过，稍后再选';
  const finish = () =>
    run(async () => {
      await host.setSettings({ onboarded: true });
      window.close();
    });
  return el(
    'div',
    { className: 'guide' },
    el('header', { className: 'guide-head' }, el('h1', { textContent: '欢迎使用 Forge 地图工坊' }), el('span', { className: 'sub', textContent: `第 ${guideStep + 1} 步，共 ${GUIDE_STEPS} 步` })),
    steps[guideStep](),
    el(
      'div',
      { className: 'guide-nav' },
      guideStep > 0 ? button('上一步', async () => ((guideStep -= 1), render()), { kind: 'ghost' }) : null,
      el('span', { className: 'spacer' }),
      last ? button('开始使用', finish, { kind: 'primary' }) : button(next, async () => ((guideStep += 1), render()), { kind: 'primary' }),
    ),
  );
}

function storageCard(view: View, cache: { bytes: number; files: number }) {
  return card(
    '存储',
    null,
    null,
    row(
      labelWithTip('数据文件夹', '作品、导出包、下载缓存和日志都在这里。'),
      pathText(view.dataDir),
      button(null, () => host.openPath(view.dataDir), { icon: 'folder', label: '打开文件夹', kind: 'ghost' }),
      button('移动…', async () => {
        const [dir] = await host.openDialog('folder', undefined, 'data');
        if (!dir) return;
        const r = await host.moveDataDir(dir);
        if (!r.ok) return toast(`没有移动：${r.reason}${r.detail ? `（${r.detail}）` : ''}`, 'danger');
        toast('已移动');
        await render();
      }),
    ),
    row(
      labelWithTip('下载缓存', '模型、贴图和编辑器数据第一次用到时下载到这里，之后从这里读，网站更新过的才重新下载；不会自动删除，清空后用到时再下载。'),
      cache.files ? el('div', { className: 'sub' }, el('span', { className: 'num', textContent: size(cache.bytes) }), ` · ${cache.files} 个文件`) : el('div', { className: 'sub', textContent: '空' }),
      button(null, () => host.openPath(view.cacheDir), { icon: 'folder', label: '打开文件夹', kind: 'ghost' }),
      button('清空', async () => (await host.clearCache(), toast('缓存已清空'), render()), { disabled: !cache.files }),
    ),
  );
}

let firstRender = true;
async function render() {
  const view = await host.settings();
  document.documentElement.dataset.theme = view.theme;
  const profiles = ((await host.call('profiles.list').catch(() => [])) as ProfileInfo[]) ?? [];
  const info = view.profile ? ((await host.call('profiles.get', { path: view.profile }).catch((e) => (toast(message(e), 'danger'), null))) as ProfileInfo | null) : null;
  hideTip();
  if (!view.onboarded) return void root.replaceChildren(guide(view, profiles, info));
  const [cache, last, version] = await Promise.all([host.cacheSize(), host.lastReload().catch(() => null), host.version()]);
  updateView = { view, version };
  updateHolder = el('div');
  root.replaceChildren(profileCard(view, profiles, info), reloadCard(last), accountCard(view), connectionCard(view), aiCard(view), storageCard(view, cache), updateHolder);
  refreshUpdate();
  // The program checks once at start too; opening this window asks again once, so a new version shows here without a click.
  if (firstRender) {
    firstRender = false;
    void run(checkUpdate);
  }
}

host.onAccount(() => void run(render));
void run(render);
