// 角色世界书 · SillyTavern / TauriTavern 前端扩展
// 每个角色（群聊按群）严格拥有自己的一套全局世界书；切换角色时整套替换，不在这套里的全部关闭。
const MODULE = 'wbfollow';
const VERSION = '1.5.0';
const NAME = '角色世界书';
const CHANGELOG = [
    '每个条目右边加了「看」，点开直接看这条的关键词和完整内容，再点收起',
    '点条目不会再跳回顶上，原地勾选',
    '魔法棒里的「角色世界书」变成悬浮窗：按住顶栏拖动，右下角拖着调大小，「放大」一键全屏',
    '每本世界书可以展开「条目」，按角色单独勾选哪些条目开、哪些关；切换角色时自动跟着换',
    '一个角色可以同时勾选多本世界书（角色卡自带的那本也能选条目）',
    '魔法棒菜单里加了「角色世界书」，每个角色（包括老角色）都能直接点开勾选它的世界书',
    '全自动：点开角色就自动换成它的世界书，不用再手动开关',
    '新角色第一次打开时，自动找名字和角色对得上的世界书并开启（比如角色卡导入时带的世界书）',
    '设置面板里可以直接勾选「这个角色用哪些世界书」，勾完立刻生效并记住',
    '「世界书跟随」改名为「角色世界书」，开场白功能拆成了单独的扩展「开场白切换」',
    '每个角色一套自己的全局世界书，严格分开，不会再串到别的角色',
    '切换角色时整套替换：只开这个角色的世界书，其它的全部关掉',
    '新角色第一次进入时没有任何世界书（全部关闭），在它的聊天里开的世界书只记给它',
    '群聊按群单独记一套',
    '面板清楚显示当前角色名和它的世界书，可清空或一键重新保存',
    '旧版的绑定已清空重来，避免之前串掉的设置继续生效',
];

/* ---------------- 基础 ---------------- */
const ctx = () => SillyTavern.getContext();
function S() {
    const all = ctx().extensionSettings;
    if (!all[MODULE] || typeof all[MODULE] !== 'object') all[MODULE] = {};
    const s = all[MODULE];
    if (s.enabled === undefined) s.enabled = true;
    if (s.toast === undefined) s.toast = true;
    if (!s.map || typeof s.map !== 'object') s.map = {};
    if (!s.v2) { // 1.0.0 起严格分开：旧版「首次进入沿用当前」的绑定全部作废
        s.map = {}; s.v2 = true;
    }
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
    user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>',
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
    } catch (e) { console.warn('[角色世界书] world-info 模块不可用，改用界面选择框', e); }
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

/* ---------------- 自动匹配 ---------------- */
const norm = x => String(x || '').replace(/\.(json|png)$/i, '').replace(/[\s_\-·・.。,，、()（）\[\]【】「」《》<>'"“”‘’!！?？~～|/\\:：;；]+/g, '').toLowerCase();
function autoBooks(info) {
    if (!info || info.key.startsWith('group:')) return [];
    const names = worldNames();
    const keys = new Set();
    [info.name, info.ch?.data?.name, String(info.key || '').replace(/\.png$/i, '')].forEach(n => { const k = norm(n); if (k.length >= 2) keys.add(k); });
    const own = new Set(info.own);
    let extra = [];
    try { const cl = (wiMod && wiMod.world_info && wiMod.world_info.charLore) || []; const f = String(info.key || '').replace(/\.[^.]+$/, ''); const hit = cl.find(x => x && x.name === f); if (hit && Array.isArray(hit.extraBooks)) extra = hit.extraBooks; } catch (e) { /* ignore */ }
    const out = names.filter(b => {
        if (own.has(b) || extra.includes(b)) return false; // 角色卡自带/附加的本来就生效
        const nb = norm(b); if (nb.length < 2) return false;
        for (const k of keys) { if (nb === k || nb.includes(k) || (nb.length >= 2 && k.includes(nb) && nb.length >= Math.min(4, k.length))) return true; }
        return false;
    });
    return out;
}

/* ---------------- 条目（按角色开关） ---------------- */
const loadBook = async n => { try { const c = ctx(); if (c.loadWorldInfo) return await c.loadWorldInfo(n); if (wiMod?.loadWorldInfo) return await wiMod.loadWorldInfo(n); } catch (e) { console.warn('[角色世界书] 读取失败', n, e); } return null; };
const saveBook = async (n, d) => { try { const c = ctx(); if (c.saveWorldInfo) return await c.saveWorldInfo(n, d, true); if (wiMod?.saveWorldInfo) return await wiMod.saveWorldInfo(n, d, true); } catch (e) { console.warn('[角色世界书] 保存失败', n, e); } };
const offOf = (rec, book) => (rec && rec.off && Array.isArray(rec.off[book])) ? rec.off[book] : [];
let hasEntryEvent = false;
function filterEntries(ev) {
    try {
        const s = S(); if (!s.enabled) return;
        const info = charInfo(); if (!info) return;
        const rec = s.map[info.key]; if (!rec || !rec.off) return;
        ['globalLore', 'characterLore', 'chatLore', 'personaLore'].forEach(k => {
            const arr = ev && ev[k]; if (!Array.isArray(arr)) return;
            for (let i = arr.length - 1; i >= 0; i--) { const e = arr[i]; if (e && offOf(rec, e.world).includes(String(e.uid))) arr.splice(i, 1); }
        });
    } catch (e) { console.warn('[角色世界书] 条目过滤出错', e); }
}
// 旧版酒馆没有条目事件时：直接改世界书里条目的开关（只动本扩展关过的条目）
async function applyEntriesToFiles(info, rec) {
    if (hasEntryEvent || !info) return;
    const s = S(); if (!s.touched) s.touched = {};
    const books = [...new Set([...(rec?.books || []), ...info.own])];
    const all = new Set([...books, ...Object.keys(s.touched)]);
    for (const b of all) {
        const off = books.includes(b) ? offOf(rec, b) : [];
        const tch = new Set(s.touched[b] || []);
        if (!off.length && !tch.size) continue;
        const d = await loadBook(b); if (!d || !d.entries) continue;
        let changed = false;
        Object.values(d.entries).forEach(e => {
            const u = String(e.uid);
            if (off.includes(u)) { if (!e.disable) { e.disable = true; changed = true; } tch.add(u); }
            else if (tch.has(u)) { if (e.disable) { e.disable = false; changed = true; } tch.delete(u); }
        });
        s.touched[b] = [...tch];
        if (changed) await saveBook(b, d);
    }
    save();
}
const openBooks = new Set();

/* ---------------- 跟随逻辑 ---------------- */
let appliedKey = null;
let seq = 0;
async function onChatChanged() {
    const my = ++seq;
    await loadWI();
    const s = S();
    const info = charInfo();
    appliedKey = null;
    renderPanel();
    if (!info) return;
    if (!s.enabled) { appliedKey = info.key; renderPanel(); return; }
    let rec = s.map[info.key];
    // 没设置过（或旧版自动建的空记录）：自动找名字对得上的世界书
    if (!rec || (!rec.user && !rec.books.length)) {
        const auto = autoBooks(info);
        rec = s.map[info.key] = { name: info.name, books: auto, auto: true, t: Date.now() };
    }
    const isNew = !rec.user && !rec.books.length;
    rec.name = info.name;
    save();
    const target = rec.books.filter(b => worldNames().includes(b));
    if (!same(currentGlobal(), target)) {
        await applyGlobal(target);
        if (!same(currentGlobal(), target)) await applyGlobal(target); // 再确认一次
        if (s.toast) toast(target.length ? `${rec.auto && !rec.user ? '已自动匹配' : ''}「${info.name}」的世界书：${target.join('、')}` : (isNew ? `「${info.name}」还没有自己的世界书，已全部关闭；现在开启的会只记给它` : `「${info.name}」不开启全局世界书，已全部关闭`));
    }
    if (my !== seq || charInfo()?.key !== info.key) return; // 切换途中又换了角色
    await applyEntriesToFiles(info, rec);
    appliedKey = info.key;
    renderPanel();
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
    s.map[info.key] = { name: info.name, books: cur, off: rec?.off || {}, user: true, t: Date.now() };
    save();
    renderPanel();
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
    html.querySelector('.wf-panel').addEventListener('click', panelClick);
    renderPanel();
}
async function panelClick(e) {
        const s = S(); const info = charInfo();
        const t = e.target.closest('[data-act]'); if (!t) return;
        const act = t.dataset.act;
        if (act === 'enabled' || act === 'toast') {
            s[act] = !s[act]; save();
            if (act === 'enabled' && s.enabled) { appliedKey = null; onChatChanged(); }
            renderPanel(); return;
        }
        if (!info) return toast('先打开一个角色聊天', 'warning');
        await loadWI();
        if (act === 'pick') {
            const b = t.dataset.book; const rec = s.map[info.key] || { name: info.name, books: [] };
            const books = rec.books.includes(b) ? rec.books.filter(x => x !== b) : rec.books.concat([b]);
            s.map[info.key] = { name: info.name, books, off: rec.off || {}, user: true, t: Date.now() }; save();
            if (s.enabled) { await applyGlobal(books); appliedKey = info.key; }
            renderPanel(); return;
        }
        if (act === 'expand') {
            const b = t.dataset.book; const k = info.key + '\u0001' + b;
            if (openBooks.has(k)) openBooks.delete(k); else { openBooks.add(k); entryCache.delete(b); }
            renderPanel(); return;
        }
        if (act === 'peek') {
            const b = t.dataset.book, u = String(t.dataset.uid), k = b + '\u0001' + u;
            const open = !peekOpen.has(k); if (open) peekOpen.add(k); else peekOpen.delete(k);
            document.querySelectorAll('.wf-peek').forEach(x => { if (x.dataset.book === b && String(x.dataset.uid) === u) x.hidden = !open; });
            document.querySelectorAll('.wf-peek-b').forEach(x => { if (x.dataset.book === b && String(x.dataset.uid) === u) x.textContent = open ? '收起' : '看'; });
            return;
        }
        if (act === 'entry') {
            const b = t.dataset.book, u = String(t.dataset.uid);
            const rec = s.map[info.key] || (s.map[info.key] = { name: info.name, books: [], user: true, t: Date.now() });
            rec.off = rec.off || {}; const off = new Set(offOf(rec, b));
            if (off.has(u)) off.delete(u); else off.add(u);
            rec.off[b] = [...off]; rec.user = true; save();
            document.querySelectorAll('.wf-ent').forEach(x => { if (x.dataset.book === b && String(x.dataset.uid) === u) x.classList.toggle('on', !off.has(u)); });
            document.querySelectorAll('.wf-eb[data-act="expand"]').forEach(x => { if (x.dataset.book === b) { const n = off.size; x.textContent = `条目${n ? ` · 关${n}` : ''} ▴`; } });
            if (s.enabled) await applyEntriesToFiles(info, rec);
            return;
        }
        if (act === 'eall' || act === 'enone') {
            const b = t.dataset.book; const list = entryCache.get(b) || [];
            const rec = s.map[info.key] || (s.map[info.key] = { name: info.name, books: [], user: true, t: Date.now() });
            rec.off = rec.off || {}; rec.off[b] = act === 'eall' ? [] : list.map(e => e.uid); rec.user = true; save();
            if (s.enabled) await applyEntriesToFiles(info, rec);
            renderPanel(); return;
        }
        if (act === 'auto') {
            const books = autoBooks(info);
            s.map[info.key] = { name: info.name, books, off: s.map[info.key]?.off || {}, user: true, t: Date.now() }; save();
            if (s.enabled) { await applyGlobal(books); appliedKey = info.key; }
            toast(books.length ? `已匹配：${books.join('、')}` : '没有找到名字对得上的世界书，请在下面勾选', books.length ? 'success' : 'warning');
            renderPanel(); return;
        }
        if (act === 'save') { s.map[info.key] = { name: info.name, books: currentGlobal(), user: true, t: Date.now() }; appliedKey = info.key; save(); toast(`已保存为「${info.name}」的世界书`, 'success'); }
        if (act === 'clear') { s.map[info.key] = { name: info.name, books: [], user: true, t: Date.now() }; save(); await applyGlobal([]); appliedKey = info.key; toast(`「${info.name}」的世界书已清空并全部关闭`, 'info'); }
        renderPanel();
}

/* ---------------- 魔法棒菜单入口 ---------------- */
function addWandButton() {
    if (document.getElementById('wf-wand')) return;
    const menu = document.getElementById('extensionsMenu'); if (!menu) return;
    const b = el(`<div id="wf-wand" class="list-group-item flex-container flexGap5 interactable" tabindex="0" title="${NAME}"><div class="fa-fw fa-solid fa-book-bookmark extensionsMenuExtensionButton"></div><span>${NAME}</span></div>`);
    b.addEventListener('click', openPopup);
    menu.appendChild(b);
}
function openPopup() {
    try { document.getElementById('extensionsMenu')?.style && (document.getElementById('extensionsMenu').style.display = 'none'); } catch (e) { /* ignore */ }
    document.querySelector('.wf-pop-overlay')?.remove();
    const st = S();
    const vw = window.innerWidth, vh = window.innerHeight;
    const g = Object.assign({ w: Math.min(380, vw - 24), h: Math.min(560, vh - 120) }, st.win || {});
    g.w = Math.max(240, Math.min(g.w, vw)); g.h = Math.max(220, Math.min(g.h, vh));
    if (g.x == null || g.y == null) { g.x = (vw - g.w) / 2; g.y = Math.max(40, (vh - g.h) / 2); }
    g.x = Math.max(0, Math.min(g.x, vw - 60)); g.y = Math.max(0, Math.min(g.y, vh - 50));
    const o = el(`
<div class="wf-root wf-pop-overlay">
  <div class="wf-win">
    <div class="wf-win-h"><span class="wf-win-grip"></span><b>${NAME}</b><button type="button" class="wf-eb wf-win-max">放大</button><button type="button" class="wf-eb wf-win-x">关闭</button></div>
    <div class="wf-pop-body"><div class="wf-panel wf-pop-panel"></div></div>
    <div class="wf-win-rs" title="拖动调整大小"></div>
  </div>
</div>`);
    const w = o.querySelector('.wf-win');
    const place = () => { if (g.max) { w.style.cssText = 'left:0;top:0;width:100vw;height:100dvh;border-radius:0'; } else { w.style.cssText = `left:${g.x}px;top:${g.y}px;width:${g.w}px;height:${g.h}px`; } o.querySelector('.wf-win-max').textContent = g.max ? '还原' : '放大'; };
    const keep = () => { st.win = { x: g.x, y: g.y, w: g.w, h: g.h, max: !!g.max }; save(); };
    place();
    const drag = (handle, fn) => handle.addEventListener('pointerdown', e => {
        if (e.target.closest('button')) return;
        e.preventDefault(); const sx = e.clientX, sy = e.clientY, g0 = { ...g };
        try { handle.setPointerCapture(e.pointerId); } catch (er) { /* ignore */ }
        const mv = ev => { fn(ev.clientX - sx, ev.clientY - sy, g0); place(); };
        const up = () => { handle.removeEventListener('pointermove', mv); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up); keep(); };
        handle.addEventListener('pointermove', mv); handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up);
    });
    drag(o.querySelector('.wf-win-h'), (dx, dy, g0) => { if (g.max) return; g.x = Math.max(-g.w + 80, Math.min(g0.x + dx, window.innerWidth - 80)); g.y = Math.max(0, Math.min(g0.y + dy, window.innerHeight - 44)); });
    drag(o.querySelector('.wf-win-rs'), (dx, dy, g0) => { if (g.max) return; g.w = Math.max(240, Math.min(g0.w + dx, window.innerWidth - g.x)); g.h = Math.max(200, Math.min(g0.h + dy, window.innerHeight - g.y)); });
    o.querySelector('.wf-win-max').addEventListener('click', () => { g.max = !g.max; place(); keep(); });
    o.querySelector('.wf-win-x').addEventListener('click', () => o.remove());
    o.querySelector('.wf-pop-panel').addEventListener('click', panelClick);
    document.body.appendChild(o);
    loadWI().then(renderPanel);
}
const entryCache = new Map();
const peekOpen = new Set();
function entryBtn(info, rec, b) {
    const open = openBooks.has(info.key + '\u0001' + b); const n = offOf(rec, b).length;
    return `<button type="button" class="wf-eb" data-act="expand" data-book="${esc(b)}">条目${n ? ` · 关${n}` : ''} ${open ? '▴' : '▾'}</button>`;
}
function entryList(info, rec, b) {
    if (!openBooks.has(info.key + '\u0001' + b)) return '';
    const list = entryCache.get(b);
    if (!list) {
        loadBook(b).then(d => {
            const arr = d && d.entries ? Object.values(d.entries).map(e => ({ uid: String(e.uid), name: String(e.comment || (Array.isArray(e.key) ? e.key.join('、') : '') || ('条目 ' + e.uid)).slice(0, 60), keys: Array.isArray(e.key) ? e.key.join('、') : String(e.key || ''), body: String(e.content || ''), always: !!e.constant, dis: !!e.disable, order: Number(e.displayIndex ?? e.order ?? 0) })) : [];
            arr.sort((x, y) => x.order - y.order);
            entryCache.set(b, arr); renderPanel();
        });
        return '<div class="wf-ents"><span class="wf-empty">读取条目中…</span></div>';
    }
    const off = offOf(rec, b);
    return `<div class="wf-ents"><div class="wf-ebar"><button type="button" class="wf-eb" data-act="eall" data-book="${esc(b)}">全开</button><button type="button" class="wf-eb" data-act="enone" data-book="${esc(b)}">全关</button></div>${list.length ? list.map(e => { const pk = peekOpen.has(b + '\u0001' + e.uid); return `<div class="wf-ent ${off.includes(e.uid) ? '' : 'on'}" data-act="entry" data-book="${esc(b)}" data-uid="${esc(e.uid)}"><span class="wf-ck"></span><span class="wf-pn">${esc(e.name)}</span><button type="button" class="wf-eb wf-peek-b" data-act="peek" data-book="${esc(b)}" data-uid="${esc(e.uid)}">${pk ? '收起' : '看'}</button></div><div class="wf-peek" data-book="${esc(b)}" data-uid="${esc(e.uid)}" ${pk ? '' : 'hidden'}><div class="wf-peek-k">${e.always ? '常驻（蓝灯）' : '关键词：' + esc(e.keys || '无')}${e.dis ? ' · 世界书里本身是关闭的' : ''}</div><div class="wf-peek-c">${esc(e.body) || '<span class="wf-empty">（没有内容）</span>'}</div></div>`; }).join('') : '<span class="wf-empty">这本没有条目</span>'}</div>`;
}
const sw = (act, on, label, sub) => `<div class="wf-row" data-act="${act}"><div><b>${label}</b>${sub ? `<small>${sub}</small>` : ''}</div><span class="wf-sw ${on ? 'on' : ''}"><i></i></span></div>`;
function renderPanel() {
    document.querySelectorAll('#wf-settings .wf-panel, .wf-pop-panel').forEach(p => {
        const outer = [p.closest('.wf-pop-body'), p.closest('.inline-drawer-content'), document.getElementById('extensions_settings2')?.closest('.drawer-content'), document.scrollingElement].filter(Boolean);
        const saved = outer.map(x => x.scrollTop);
        const inner = [...p.querySelectorAll('.wf-picks')].map(x => x.scrollTop);
        renderInto(p);
        outer.forEach((x, i) => { x.scrollTop = saved[i]; });
        p.querySelectorAll('.wf-picks').forEach((x, i) => { if (inner[i] != null) x.scrollTop = inner[i]; });
    });
}
function renderInto(p) {
    const s = S(); const info = charInfo();
    const rec = info ? s.map[info.key] : null;
    const chips = arr => arr.map(b => `<span class="wf-chip">${ICON.book}${esc(b)}</span>`).join('');
    const count = Object.keys(s.map).length;
    const isGroup = info && info.key.startsWith('group:');
    p.innerHTML = `
      ${sw('enabled', s.enabled, '每个角色单独的世界书', '切换角色时只开它自己的，其它全部关闭')}
      <div class="wf-card">
        <div class="wf-card-h"><span class="wf-logo sm">${ICON.user}</span><div><small>${info ? (isGroup ? '当前群聊' : '当前角色') : ''}</small><b>${info ? esc(info.name) : '未打开角色'}</b></div></div>
        ${info ? `
        <div class="wf-lab">它的全局世界书 · ${rec ? rec.books.length : 0} 本</div>
        <div class="wf-chips">${rec && rec.books.length ? chips(rec.books) : '<span class="wf-empty">没有（全部关闭）</span>'}</div>
        ${info.own.length ? `<div class="wf-lab">角色卡自带（始终生效，不受影响）</div><div class="wf-chips">${chips(info.own)}</div>` : ''}
        <div class="wf-lab">勾选它要用的世界书（点一下就生效，以后点开它会自动切换）</div>
        <div class="wf-picks">${worldNames().filter(b => !info.own.includes(b)).map(b => { const on = rec && rec.books.includes(b); return `<div class="wf-pick ${on ? 'on' : ''}" data-act="pick" data-book="${esc(b)}"><span class="wf-ck"></span><span class="wf-pn">${esc(b)}</span>${on ? entryBtn(info, rec, b) : ''}</div>${on ? entryList(info, rec, b) : ''}`; }).join('') || '<span class="wf-empty">还没有任何世界书</span>'}</div>
        ${info.own.length ? `<div class="wf-lab">角色卡自带的世界书 · 条目</div><div class="wf-picks">${info.own.map(b => `<div class="wf-pick on wf-own"><span class="wf-pn">${esc(b)}</span>${entryBtn(info, rec, b)}</div>${entryList(info, rec, b)}`).join('')}</div>` : ''}
        <div class="wf-tip">在这个角色的聊天里开/关全局世界书，也会自动只记给「${esc(info.name)}」</div>
        ${isGroup ? '' : '<div class="wf-btns"><button type="button" class="wf-btn" data-act="auto">按名字自动匹配</button></div>'}
        <div class="wf-btns"><button type="button" class="wf-btn dark" data-act="save">把当前开启的存给它</button><button type="button" class="wf-btn" data-act="clear" ${rec && rec.books.length ? '' : 'disabled'}>清空</button></div>` : '<div class="wf-tip">打开一个角色聊天后显示它的世界书</div>'}
      </div>
      ${sw('toast', s.toast, '切换时提示', '小提示「某某的世界书：…」')}
      <div class="wf-foot">已分开记录 ${count} 个角色 · v${VERSION}</div>`;
}

/* ---------------- 更新弹窗 ---------------- */
function showChangelog() {
    const s = S();
    if (s.lastSeenVersion2 === VERSION) return;
    const b = el(`
<div class="wf-root wf-cl-overlay">
  <div class="wf-cl">
    <div class="wf-cl-top"><span class="wf-logo">${ICON.book}</span><span class="wf-cl-badge">v${VERSION}</span></div>
    <h3>${NAME} · 更新内容</h3>
    <ul>${CHANGELOG.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
    <p class="wf-cl-tip">设置在：扩展 → 「${NAME}」</p>
    <button class="wf-btn dark wide" type="button">知道了</button>
  </div>
</div>`);
    const close = () => { b.classList.remove('open'); setTimeout(() => b.remove(), 220); s.lastSeenVersion2 = VERSION; save(); };
    b.querySelector('button').addEventListener('click', close);
    b.addEventListener('click', e => { if (e.target === b) close(); });
    document.body.appendChild(b);
    requestAnimationFrame(() => b.classList.add('open'));
}

/* ---------------- 启动 ---------------- */
async function init() {
    S();
    await loadWI();
    addSettingsPanel();
    addWandButton();
    try {
        const { eventSource, eventTypes: E } = ctx();
        const on = (t, f) => { if (eventSource && t) eventSource.on(t, f); };
        on(E?.APP_READY, addSettingsPanel);
        on(E?.CHAT_CHANGED || 'chat_id_changed', onChatChanged);
        on(E?.WORLDINFO_SETTINGS_UPDATED, () => setTimeout(captureIfChanged, 50));
        if (E?.WORLDINFO_ENTRIES_LOADED) { hasEntryEvent = true; on(E.WORLDINFO_ENTRIES_LOADED, filterEntries); }
    } catch (e) { /* ignore */ }
    document.addEventListener('change', e => { if (e.target && e.target.id === 'world_info') setTimeout(captureIfChanged, 80); }, true);
    if (window.jQuery) window.jQuery(document).on('change', '#world_info', () => setTimeout(captureIfChanged, 80));
    setInterval(captureIfChanged, 2500);
    let tries = 0;
    const t = setInterval(() => { addSettingsPanel(); addWandButton(); if ((document.getElementById('wf-settings') && document.getElementById('wf-wand')) || ++tries > 60) clearInterval(t); }, 1000);
    if (charInfo()) onChatChanged();
    setTimeout(showChangelog, 1500);
    window.CharWorldbook = { version: VERSION, refresh: onChatChanged, open: openPopup };
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
