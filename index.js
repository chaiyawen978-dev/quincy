// 世界书跟随 · SillyTavern / TauriTavern 前端扩展
// 1) 每个角色记住自己开启的全局世界书，进入角色自动切换；2) 一键跳回任意开场白。
const MODULE = 'wbfollow';
const VERSION = '1.0.0';
const NAME = '世界书跟随';
const CHANGELOG = [
    '全新扩展「世界书跟随」上线',
    '世界书跟着角色走：在某个角色里开好的全局世界书会自动记住，下次一点进这个角色就自动换好，不用再手动开关',
    '第一次进入的角色不会改动你的世界书，直接把当前开启的记为它的绑定',
    '扩展设置里可以看当前角色绑定了哪些世界书，「保存当前为此角色绑定」「清除绑定」，也能一键关掉总开关',
    '一键返回开场白：第一条消息旁的「开场白」按钮 / 魔杖菜单，列出全部开场白和预览，点哪个直接跳过去，不用一个个滑',
    '「回到第一个开场白」一键回到最初那条',
];

/* ---------------- 基础 ---------------- */
const ctx = () => SillyTavern.getContext();
function S() {
    const all = ctx().extensionSettings;
    if (!all[MODULE] || typeof all[MODULE] !== 'object') all[MODULE] = {};
    const s = all[MODULE];
    if (s.enabled === undefined) s.enabled = true;
    if (s.toast === undefined) s.toast = true;
    if (s.mesBtn === undefined) s.mesBtn = true;
    if (!s.map || typeof s.map !== 'object') s.map = {};
    return s;
}
const save = () => { try { ctx().saveSettingsDebounced(); } catch (e) { /* ignore */ } };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function el(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }
function toast(msg, kind = 'info') {
    try { if (window.toastr) { window.toastr[kind](msg, '', { timeOut: 2200, preventDuplicates: true }); return; } } catch (e) { /* ignore */ }
    const t = el(`<div class="wf-root wf-toast">${esc(msg)}</div>`);
    document.body.appendChild(t);
    requestAnimationFrame(() => t.classList.add('show'));
    setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 2200);
}
const ICON = {
    book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5"/><path d="M9 8h7"/></svg>',
    link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 14a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1 1"/><path d="M14 10a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1-1"/></svg>',
    hello: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 21l1.9-5.4A8 8 0 1 1 21 12z"/><path d="M8.5 11h7M8.5 14h4"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
};

/* ---------------- 世界书模块 ---------------- */
let wiMod = null;
async function loadWI() {
    if (wiMod !== null) return wiMod;
    wiMod = false;
    try {
        const loaded = new Set(performance.getEntriesByType('resource').map(e => e.name.split('?')[0]));
        const cands = [new URL('../../../world-info.js', import.meta.url).href, new URL('scripts/world-info.js', document.baseURI).href];
        for (const u of cands) {
            if (!loaded.has(u)) continue;
            const m = await import(u);
            if ('selected_world_info' in m) { wiMod = m; break; }
        }
    } catch (e) { console.warn('[世界书跟随] world-info 模块不可用，改用界面选择框', e); }
    return wiMod;
}
const sel = () => document.getElementById('world_info');
function worldNames() {
    if (wiMod && Array.isArray(wiMod.world_names)) return wiMod.world_names.slice();
    const s = sel(); if (s) return [...s.options].map(o => o.textContent.trim());
    try { return ctx().getWorldInfoNames?.() || []; } catch (e) { return []; }
}
function currentGlobal() {
    if (wiMod && Array.isArray(wiMod.selected_world_info)) return wiMod.selected_world_info.slice();
    const s = sel(); if (s) return [...s.selectedOptions].map(o => o.textContent.trim());
    return [];
}
let applying = false;
async function applyGlobal(books) {
    const names = worldNames();
    const want = books.filter(b => names.includes(b));
    const s = sel();
    applying = true;
    try {
        if (s) {
            const idx = [];
            [...s.options].forEach(o => { const on = want.includes(o.textContent.trim()); o.selected = on; if (on) idx.push(o.value); });
            if (window.jQuery) window.jQuery(s).val(idx).trigger('change');
            else s.dispatchEvent(new Event('change', { bubbles: true }));
        } else if (wiMod && Array.isArray(wiMod.selected_world_info)) {
            wiMod.selected_world_info.splice(0, wiMod.selected_world_info.length, ...want);
            save();
        }
    } finally { setTimeout(() => { applying = false; }, 300); }
    return want;
}
const same = (a, b) => a.length === b.length && [...a].sort().join('\u0001') === [...b].sort().join('\u0001');

/* ---------------- 角色键 ---------------- */
function charInfo() {
    const c = ctx();
    if (c.groupId) {
        const g = (c.groups || []).find(x => String(x.id) === String(c.groupId));
        return { key: 'group:' + c.groupId, name: g?.name || '群聊', own: [] };
    }
    const id = c.characterId;
    if (id === undefined || id === null || id === '' || Number.isNaN(Number(id))) return null;
    const ch = (c.characters || [])[Number(id)];
    if (!ch || !ch.avatar) return null;
    const own = String(ch.data?.extensions?.world || '').trim();
    return { key: ch.avatar, name: ch.name || ch.data?.name || ch.avatar, own: own ? [own] : [], ch };
}

/* ---------------- 跟随逻辑 ---------------- */
let appliedKey = null;
async function onChatChanged() {
    await loadWI();
    const s = S();
    const info = charInfo();
    appliedKey = null;
    renderPanel();
    if (!info) return;
    if (!s.enabled) { appliedKey = info.key; return; }
    const rec = s.map[info.key];
    if (!rec) {
        s.map[info.key] = { name: info.name, books: currentGlobal(), t: Date.now() };
        save();
    } else {
        rec.name = info.name;
        const cur = currentGlobal();
        if (!same(cur, rec.books)) {
            const done = await applyGlobal(rec.books);
            if (s.toast) toast(done.length ? `已切换世界书：${done.join('、')}` : '已切换世界书：此角色未开启全局世界书');
        }
    }
    appliedKey = info.key;
    renderPanel();
    decorateGreeting();
}
function captureIfChanged() {
    if (applying) return;
    const s = S();
    if (!s.enabled) return;
    const info = charInfo();
    if (!info || info.key !== appliedKey) return;
    const cur = currentGlobal();
    const rec = s.map[info.key];
    if (rec && same(rec.books, cur)) return;
    s.map[info.key] = { name: info.name, books: cur, t: Date.now() };
    save();
    renderPanel();
}

/* ---------------- 开场白 ---------------- */
function greetings() {
    const c = ctx();
    const m0 = c.chat?.[0];
    const info = charInfo();
    if (!m0 || m0.is_user || !document.querySelector('#chat .mes[mesid="0"]') && document.querySelector('#chat .mes')) return null;
    if (Array.isArray(m0.swipes) && m0.swipes.length) return { m0, list: m0.swipes.slice(), cur: Number(m0.swipe_id) || 0 };
    const ch = info?.ch;
    const raw = ch ? [ch.first_mes ?? ch.data?.first_mes, ...((ch.data?.alternate_greetings) || [])].filter(x => x != null && String(x).trim()) : [];
    const sub = t => { try { return c.substituteParams ? c.substituteParams(t) : t; } catch (e) { return t; } };
    const list = raw.length ? raw.map(sub) : [m0.mes];
    return { m0, list, cur: Math.max(0, list.indexOf(m0.mes)) };
}
async function jumpGreeting(i) {
    const c = ctx();
    const g = greetings();
    if (!g) { toast('请先上滑加载到第一条消息', 'warning'); return false; }
    const { m0, list } = g;
    if (!Array.isArray(m0.swipes) || !m0.swipes.length) { m0.swipes = list.slice(); m0.swipe_info = list.map(() => ({ send_date: m0.send_date, gen_started: null, gen_finished: null, extra: {} })); }
    if (i < 0 || i >= m0.swipes.length) return false;
    m0.swipe_id = i;
    m0.mes = m0.swipes[i];
    const si = m0.swipe_info?.[i];
    if (si) {
        if (si.send_date) m0.send_date = si.send_date;
        if (si.extra) m0.extra = structuredClone(si.extra);
        if ('gen_started' in si) m0.gen_started = si.gen_started;
        if ('gen_finished' in si) m0.gen_finished = si.gen_finished;
    }
    const block = document.querySelector('#chat .mes[mesid="0"]');
    try {
        if (typeof c.updateMessageBlock === 'function') c.updateMessageBlock(0, m0);
        else if (block) {
            const txt = block.querySelector('.mes_text');
            if (txt) txt.innerHTML = typeof c.messageFormatting === 'function' ? c.messageFormatting(m0.mes, m0.name, !!m0.is_system, !!m0.is_user, 0) : esc(m0.mes).replace(/\n/g, '<br>');
        }
    } catch (e) { console.warn('[世界书跟随] 刷新消息失败', e); }
    if (block) {
        block.querySelectorAll('.swipes-counter').forEach(n => { n.textContent = `${i + 1}\u200b/\u200b${m0.swipes.length}`; });
        block.setAttribute('swipeid', String(i));
    }
    try { await c.eventSource?.emit?.(c.eventTypes?.MESSAGE_SWIPED || 'message_swiped', 0); } catch (e) { /* ignore */ }
    try { if (typeof c.saveChat === 'function') await c.saveChat(); else await c.saveChatConditional?.(); } catch (e) { console.warn('[世界书跟随] 保存聊天失败', e); }
    decorateGreeting();
    return true;
}
function openGreetings() {
    const g = greetings();
    if (!g) { toast(ctx().chat?.length ? '请先上滑加载到第一条消息' : '先打开一个角色聊天', 'warning'); return; }
    closeSheet();
    const info = charInfo();
    const late = (ctx().chat?.length || 0) > 1;
    const ov = el(`
<div id="wf-overlay" class="wf-root">
  <div class="wf-sheet" role="dialog">
    <div class="wf-grab"></div>
    <div class="wf-head">
      <div class="wf-title"><span class="wf-logo">${ICON.hello}</span><div><b>开场白</b><small>${esc(info?.name || '')} · 共 ${g.list.length} 个</small></div></div>
      <button class="wf-icon-btn wf-close" type="button" aria-label="关闭">${ICON.x}</button>
    </div>
    <button class="wf-first" type="button" ${g.cur === 0 ? 'disabled' : ''}>${ICON.back}<span>${g.cur === 0 ? '已在第一个开场白' : '回到第一个开场白'}</span></button>
    ${late ? '<div class="wf-note">聊天已经往下进行了，切换只会替换第一条消息</div>' : ''}
    <div class="wf-glist">${g.list.map((t, i) => `
      <div class="wf-gitem ${i === g.cur ? 'cur' : ''}" data-i="${i}" tabindex="0">
        <div class="wf-gnum">${i + 1}</div>
        <div class="wf-gmain"><div class="wf-gtop"><b>${i === 0 ? '主开场白' : '备选开场白 ' + i}</b>${i === g.cur ? `<em class="wf-cur">${ICON.check}当前</em>` : ''}</div>
        <p>${esc(String(t).replace(/\s+/g, ' ').trim().slice(0, 140)) || '（空）'}</p></div>
      </div>`).join('')}</div>
  </div>
</div>`);
    document.body.appendChild(ov);
    requestAnimationFrame(() => ov.classList.add('open'));
    ov.addEventListener('click', async e => {
        if (e.target === ov || e.target.closest('.wf-close')) return closeSheet();
        if (e.target.closest('.wf-first')) { if (await jumpGreeting(0)) { closeSheet(); toast('已回到第一个开场白', 'success'); } return; }
        const it = e.target.closest('.wf-gitem');
        if (it) { const i = Number(it.dataset.i); if (await jumpGreeting(i)) { closeSheet(); toast(`已切换到${i === 0 ? '主开场白' : '备选开场白 ' + i}`, 'success'); } }
    });
}
function closeSheet() {
    const ov = document.getElementById('wf-overlay'); if (!ov) return;
    ov.classList.remove('open'); setTimeout(() => ov.remove(), 260);
}
function decorateGreeting() {
    document.querySelectorAll('.wf-mes-btn').forEach(b => { if (!b.closest('.mes[mesid="0"]') || !S().mesBtn) b.remove(); });
    if (!S().mesBtn) return;
    const block = document.querySelector('#chat .mes[mesid="0"]');
    if (!block || block.getAttribute('is_user') === 'true') return;
    const g = greetings();
    if (!g || g.list.length < 2) { block.querySelectorAll('.wf-mes-btn').forEach(b => b.remove()); return; }
    let b = block.querySelector('.wf-mes-btn');
    if (!b) {
        b = el(`<button class="wf-root wf-mes-btn" type="button">${ICON.hello}<span></span></button>`);
        b.addEventListener('click', e => { e.stopPropagation(); openGreetings(); });
        const host = block.querySelector('.mes_block') || block;
        host.appendChild(b);
    }
    b.querySelector('span').textContent = `开场白 ${g.cur + 1}/${g.list.length}`;
}

/* ---------------- 设置面板 ---------------- */
function addSettingsPanel() {
    if (document.getElementById('wf-settings')) return;
    const host = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
    if (!host) return;
    const html = el(`
<div id="wf-settings">
  <div class="inline-drawer">
    <div class="inline-drawer-toggle inline-drawer-header"><b>${NAME}</b><div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div></div>
    <div class="inline-drawer-content"><div class="wf-root wf-panel"></div></div>
  </div>
</div>`);
    host.appendChild(html);
    html.querySelector('.wf-panel').addEventListener('click', async e => {
        const s = S(); const info = charInfo();
        const t = e.target.closest('[data-act]'); if (!t) return;
        const act = t.dataset.act;
        if (act === 'enabled' || act === 'toast' || act === 'mesBtn') {
            s[act] = !s[act]; save();
            if (act === 'enabled' && s.enabled) { appliedKey = null; onChatChanged(); }
            if (act === 'mesBtn') decorateGreeting();
            renderPanel(); return;
        }
        if (act === 'greet') return openGreetings();
        if (!info) return toast('先打开一个角色聊天', 'warning');
        if (act === 'save') { await loadWI(); s.map[info.key] = { name: info.name, books: currentGlobal(), t: Date.now() }; appliedKey = info.key; save(); toast('已保存为此角色的世界书绑定', 'success'); }
        if (act === 'clear') { delete s.map[info.key]; appliedKey = null; save(); toast('已清除绑定，下次进入会重新记住', 'info'); }
        renderPanel();
    });
    renderPanel();
}
const sw = (act, on, label, sub) => `<div class="wf-row" data-act="${act}"><div><b>${label}</b>${sub ? `<small>${sub}</small>` : ''}</div><span class="wf-sw ${on ? 'on' : ''}"><i></i></span></div>`;
function renderPanel() {
    const p = document.querySelector('#wf-settings .wf-panel'); if (!p) return;
    const s = S(); const info = charInfo();
    const rec = info ? s.map[info.key] : null;
    const chips = arr => arr.map(b => `<span class="wf-chip">${ICON.book}${esc(b)}</span>`).join('');
    const count = Object.keys(s.map).length;
    p.innerHTML = `
      ${sw('enabled', s.enabled, '世界书跟随角色', '进入角色时自动换成它的全局世界书')}
      <div class="wf-card">
        <div class="wf-card-h"><span class="wf-logo sm">${ICON.link}</span><div><b>${info ? esc(info.name) : '未打开角色'}</b><small>${info ? (rec ? '已绑定 · 在这里改世界书会自动保存' : '还没有绑定') : '打开一个角色聊天后显示'}</small></div></div>
        ${info ? `
        <div class="wf-lab">全局世界书</div>
        <div class="wf-chips">${rec ? (rec.books.length ? chips(rec.books) : '<span class="wf-empty">不开启任何全局世界书</span>') : '<span class="wf-empty">—</span>'}</div>
        ${info.own.length ? `<div class="wf-lab">角色自带（始终生效）</div><div class="wf-chips">${chips(info.own)}</div>` : ''}
        <div class="wf-btns"><button type="button" class="wf-btn dark" data-act="save">保存当前为此角色绑定</button><button type="button" class="wf-btn" data-act="clear" ${rec ? '' : 'disabled'}>清除绑定</button></div>` : ''}
      </div>
      ${sw('toast', s.toast, '切换时提示', '右上角小提示「已切换世界书：…」')}
      ${sw('mesBtn', s.mesBtn, '第一条消息显示「开场白」按钮', '有多个开场白时显示')}
      <button type="button" class="wf-btn wide" data-act="greet">${ICON.hello}<span>选择开场白</span></button>
      <div class="wf-foot">已记住 ${count} 个角色 · v${VERSION}</div>`;
}
function addWandItem() {
    if (document.getElementById('wf-wand')) return;
    const menu = document.getElementById('extensionsMenu'); if (!menu) return;
    const it = el(`<div id="wf-wand" class="list-group-item flex-container flexGap5 interactable" tabindex="0" title="开场白"><div class="fa-solid fa-comment-dots extensionsMenuExtensionButton"></div><span>开场白</span></div>`);
    it.addEventListener('click', () => { openGreetings(); try { menu.style.display = 'none'; } catch (e) { /* ignore */ } });
    menu.appendChild(it);
}

/* ---------------- 更新弹窗 ---------------- */
function showChangelog() {
    const s = S();
    if (s.lastSeenVersion === VERSION) return;
    const b = el(`
<div class="wf-root wf-cl-overlay">
  <div class="wf-cl">
    <div class="wf-cl-top"><span class="wf-logo">${ICON.link}</span><span class="wf-cl-badge">v${VERSION}</span></div>
    <h3>${NAME} · 更新内容</h3>
    <ul>${CHANGELOG.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
    <p class="wf-cl-tip">设置：扩展设置里的「${NAME}」 · 开场白：第一条消息上的按钮或魔杖菜单</p>
    <button class="wf-btn dark wide" type="button">知道了</button>
  </div>
</div>`);
    const close = () => { b.classList.remove('open'); setTimeout(() => b.remove(), 220); s.lastSeenVersion = VERSION; save(); };
    b.querySelector('button').addEventListener('click', close);
    b.addEventListener('click', e => { if (e.target === b) close(); });
    document.body.appendChild(b);
    requestAnimationFrame(() => b.classList.add('open'));
}

/* ---------------- 启动 ---------------- */
async function init() {
    S();
    await loadWI();
    const ui = () => { addSettingsPanel(); addWandItem(); };
    ui();
    try {
        const { eventSource, eventTypes: E } = ctx();
        const on = (t, f) => { if (eventSource && t) eventSource.on(t, f); };
        on(E?.APP_READY, ui);
        on(E?.CHAT_CHANGED || 'chat_id_changed', onChatChanged);
        on(E?.WORLDINFO_SETTINGS_UPDATED, () => setTimeout(captureIfChanged, 50));
        ['MESSAGE_SWIPED', 'CHARACTER_MESSAGE_RENDERED', 'MORE_MESSAGES_LOADED', 'MESSAGE_DELETED'].forEach(k => on(E?.[k], () => setTimeout(decorateGreeting, 60)));
    } catch (e) { /* ignore */ }
    document.addEventListener('change', e => { if (e.target && e.target.id === 'world_info') setTimeout(captureIfChanged, 80); }, true);
    if (window.jQuery) window.jQuery(document).on('change', '#world_info', () => setTimeout(captureIfChanged, 80));
    setInterval(captureIfChanged, 2500);
    let tries = 0;
    const t = setInterval(() => { ui(); if ((document.getElementById('wf-settings') && document.getElementById('wf-wand')) || ++tries > 30) clearInterval(t); }, 1000);
    if (charInfo()) onChatChanged();
    setTimeout(showChangelog, 1500);
    window.WorldbookFollow = { version: VERSION, openGreetings, jumpGreeting };
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
