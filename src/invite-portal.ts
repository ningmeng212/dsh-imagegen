/**
 * Self-contained guest portal for invited remote viewers.
 *
 * The host serves this page anonymously (after its own Host/Origin checks).
 * All dynamic content is inserted with textContent or property assignment, so
 * gallery titles and upstream errors cannot break out into HTML.
 */

import { REMOTE_INVITE_API } from './protocol.ts'

const PORTAL_PATHS = {
  redeem: REMOTE_INVITE_API.redeem,
  session: REMOTE_INVITE_API.session,
  generate: REMOTE_INVITE_API.generate,
  galleryZip: REMOTE_INVITE_API.galleryZip,
  manage: REMOTE_INVITE_API.manage,
  manageCreate: REMOTE_INVITE_API.manageCreate,
  manageRevoke: REMOTE_INVITE_API.manageRevoke,
  manageDevice: REMOTE_INVITE_API.manageDevice,
  signout: REMOTE_INVITE_API.signout,
}

export function invitePortalHtml(): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>DSH 生图 · 邀请访问</title>
<style>
:root { color-scheme: dark; --bg:#0d1117; --panel:#161b22; --line:#30363d; --text:#e6edf3; --muted:#8b949e; --accent:#4c8dff; --danger:#ff6b6b; --ok:#3fb950; }
* { box-sizing: border-box; }
body { margin:0; background:var(--bg); color:var(--text); font:14px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif; }
main { max-width:1040px; margin:0 auto; padding:22px 14px 60px; }
h1 { font-size:20px; margin:0 0 4px; }
h2 { font-size:15px; margin:0 0 10px; }
p { margin:0 0 10px; }
.muted { color:var(--muted); }
.card { background:var(--panel); border:1px solid var(--line); border-radius:12px; padding:16px; margin:14px 0; }
.row { display:flex; gap:10px; flex-wrap:wrap; align-items:end; }
.field { display:flex; flex-direction:column; gap:5px; flex:1; min-width:140px; }
label { color:var(--muted); font-size:12px; }
input, select, textarea { width:100%; background:#0d1117; color:var(--text); border:1px solid var(--line); border-radius:8px; padding:9px 10px; font:inherit; }
textarea { min-height:92px; resize:vertical; }
.ref { display:flex; gap:10px; align-items:center; margin-top:8px; }
.ref img { width:72px; height:72px; object-fit:cover; border-radius:8px; border:1px solid var(--line); background:#010409; }
.ref .meta { display:flex; flex-direction:column; gap:6px; align-items:flex-start; color:var(--muted); font-size:12px; }
button { background:var(--accent); color:#fff; border:0; border-radius:8px; padding:9px 14px; font:inherit; font-weight:600; cursor:pointer; }
button.secondary { background:#21262d; border:1px solid var(--line); }
button:disabled { opacity:.55; cursor:default; }
.error { color:var(--danger); white-space:pre-wrap; }
.notice { color:var(--muted); font-size:12px; }
.top { display:flex; justify-content:space-between; gap:12px; align-items:center; flex-wrap:wrap; }
.badge { display:inline-block; padding:2px 8px; border-radius:999px; border:1px solid var(--line); color:var(--muted); font-size:12px; }
.gallery { display:grid; grid-template-columns:repeat(auto-fill,minmax(160px,1fr)); gap:12px; }
.item { background:#0d1117; border:1px solid var(--line); border-radius:10px; overflow:hidden; }
.item img { display:block; width:100%; aspect-ratio:1/1; object-fit:cover; background:#010409; }
.item .meta { padding:8px; }
.item .title { font-size:12px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.item .sub { color:var(--muted); font-size:11px; margin-top:2px; }
.item a { color:var(--accent); font-size:12px; text-decoration:none; }
.results { display:grid; grid-template-columns:repeat(auto-fill,minmax(180px,1fr)); gap:12px; margin-top:12px; }
.list { display:flex; flex-direction:column; gap:8px; margin-top:10px; }
.list-item { display:flex; gap:10px; justify-content:space-between; align-items:center; border:1px solid var(--line); border-radius:8px; padding:8px 10px; }
.list-item .meta { color:var(--muted); font-size:12px; }
.list-item button { padding:5px 9px; font-size:12px; }
.audit { margin:10px 0 0; padding:10px; border:1px solid var(--line); border-radius:8px; background:#0d1117; color:var(--muted); font-size:12px; max-height:150px; overflow:auto; white-space:pre-wrap; }
.gallery-tools { display:flex; gap:8px; flex-wrap:wrap; align-items:center; }
#gallery-search { max-width:220px; }
.item .pick { display:flex; align-items:center; gap:6px; color:var(--muted); font-size:12px; margin-top:4px; }
.item .pick input { width:auto; }
.lightbox { position:fixed; inset:0; background:#000c; display:flex; align-items:center; justify-content:center; z-index:20; padding:16px; }
.lightbox img { max-width:100%; max-height:90vh; border-radius:8px; }
.lightbox button { position:absolute; top:14px; right:14px; }
.code { font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:16px; letter-spacing:1px; color:var(--ok); user-select:all; }
.hidden { display:none !important; }
.spinner { display:inline-block; width:14px; height:14px; border:2px solid #ffffff55; border-top-color:#fff; border-radius:50%; animation:spin .8s linear infinite; vertical-align:-2px; }
@keyframes spin { to { transform:rotate(360deg); } }
</style>
</head>
<body>
<main>
  <div class="top">
    <div>
      <h1>DSH 生图 · 邀请访问</h1>
      <p class="muted">通过邀请码访问画廊；所有内容仅保存在本机宿主。</p>
    </div>
    <button id="signout" class="secondary hidden" type="button">退出</button>
  </div>

  <section id="login" class="card hidden">
    <h2>输入邀请码</h2>
    <form id="redeem-form">
      <div class="row">
        <div class="field"><label for="code">邀请码</label><input id="code" autocomplete="off" placeholder="XXXX-XXXX-XXXX-XXXX"></div>
        <div class="field"><label for="device-name">设备名称（可选）</label><input id="device-name" maxlength="40" placeholder="例如：客厅平板"></div>
        <button id="redeem-button" type="submit">进入</button>
      </div>
    </form>
    <p id="login-error" class="error"></p>
    <p class="notice">邀请码由管理员生成，有有效期和使用次数限制。浏览器会保存一个仅用于本入口的 HttpOnly 设备凭据。</p>
  </section>

  <section id="session" class="hidden">
    <div class="card">
      <div class="top">
        <div>
          <h2 id="device-title" style="margin-bottom:4px"></h2>
          <p class="muted" id="device-meta" style="margin:0"></p>
        </div>
        <span class="badge" id="scope-badge"></span>
      </div>
    </div>

    <section id="generate-card" class="card hidden">
      <h2>生成图片</h2>
      <form id="generate-form">
        <div class="row">
          <div class="field"><label for="model">模型</label><select id="model"></select></div>
          <div class="field"><label for="size">画幅</label><select id="size"></select></div>
          <div class="field"><label for="quality">清晰度</label><select id="quality"></select></div>
          <div class="field" style="max-width:120px"><label for="count">数量</label><select id="count"><option>1</option><option>2</option><option>3</option><option>4</option></select></div>
        </div>
        <div class="field" style="margin-top:10px"><label for="prompt">提示词</label><textarea id="prompt" maxlength="4000" placeholder="描述你想生成的画面…"></textarea></div>
        <div class="field" style="margin-top:10px"><label for="reference">参考图（可选，选择后进行图生图）</label><input id="reference" type="file" accept="image/*"></div>
        <div class="field" style="margin-top:10px"><label for="gallery-ref">或从画廊选择参考图</label><select id="gallery-ref"><option value="">不使用画廊图片</option></select></div>
        <div id="reference-row" class="ref hidden">
          <img id="reference-preview" alt="参考图预览">
          <div class="meta">
            <span id="reference-name"></span>
            <button id="reference-clear" class="secondary" type="button">移除参考图</button>
          </div>
        </div>
        <p id="reference-hint" class="notice hidden" style="margin-top:8px"></p>
        <div class="row" style="margin-top:10px">
          <button id="generate-button" type="submit">开始生成</button>
          <span id="generate-status" class="muted"></span>
        </div>
      </form>
      <p id="generate-error" class="error"></p>
      <div id="results" class="results"></div>
    </section>

    <section class="card">
      <div class="top">
        <h2>画廊</h2>
        <div class="gallery-tools">
          <input id="gallery-search" type="search" placeholder="搜索标题、模型、画幅">
          <a id="zip-selected" class="hidden" href="${REMOTE_INVITE_API.galleryZip}" download>下载所选（ZIP）</a>
          <a id="zip-link" class="hidden" href="${REMOTE_INVITE_API.galleryZip}" download>下载全部（ZIP）</a>
        </div>
      </div>
      <div id="gallery" class="gallery"></div>
      <p id="gallery-empty" class="muted hidden">画廊里还没有图片。</p>
    </section>

    <section id="manage-card" class="card hidden">
      <h2>邀请管理</h2>
      <p class="notice">管理权限可创建、撤销邀请与设备。请勿把管理邀请码转发给他人。</p>
      <form id="manage-create-form">
        <div class="row">
          <div class="field"><label for="manage-name">备注</label><input id="manage-name" maxlength="40" placeholder="例如：设计组"></div>
          <div class="field"><label for="manage-scope">权限</label><select id="manage-scope">
            <option value="read-only">只读浏览</option>
            <option value="generate">浏览与生成</option>
            <option value="manage">管理邀请</option>
          </select></div>
          <div class="field" style="max-width:120px"><label for="manage-ttl">有效小时</label><input id="manage-ttl" type="number" min="1" max="720" value="24"></div>
          <div class="field" style="max-width:120px"><label for="manage-uses">可用次数</label><input id="manage-uses" type="number" min="1" max="20" value="1"></div>
          <div class="field" style="max-width:150px"><label for="manage-quota">每日生成上限</label><input id="manage-quota" type="number" min="0" max="1000" value="0" title="0 表示不限；按 UTC 日重置"></div>
          <div class="field" style="max-width:150px"><label for="manage-total-quota">总生成上限</label><input id="manage-total-quota" type="number" min="0" max="10000" value="0" title="0 表示不限；不随日期重置"></div>
          <div class="field"><label for="manage-sizes">允许的画幅</label><input id="manage-sizes" maxlength="200" placeholder="留空=全部；如 1:1,16:9"></div>
          <div class="field"><label for="manage-models">允许的模型</label><input id="manage-models" maxlength="500" placeholder="留空=全部；逗号分隔"></div>
          <button id="manage-create-button" type="submit">生成邀请码</button>
        </div>
      </form>
      <p id="manage-error" class="error"></p>
      <p class="notice">新邀请码：<span id="manage-code" class="code"></span></p>
      <p class="notice hidden" id="manage-link-row">邀请链接：<span id="manage-link" class="code" style="font-size:12px; letter-spacing:0"></span> <button id="manage-copy-link" class="secondary" type="button">复制链接</button></p>
      <h2 style="margin-top:14px">邀请码</h2>
      <div id="manage-invites" class="list"></div>
      <h2 style="margin-top:14px">设备</h2>
      <div id="manage-devices" class="list"></div>
      <h2 style="margin-top:14px">最近会话审计</h2>
      <pre id="manage-audit" class="audit"></pre>
    </section>
  </section>
</main>
<div id="lightbox" class="lightbox hidden" role="dialog" aria-modal="true">
  <button id="lightbox-close" class="secondary" type="button">关闭</button>
  <img id="lightbox-img" alt="图片预览">
</div>
<script>
(function () {
  var API = ${JSON.stringify(PORTAL_PATHS)};
  var PORTAL_SIZES = ['auto', '1:1', '3:4', '4:3', '9:16', '2:3', '3:2', '16:9', '21:9'];
  var MAX_REFERENCE_BYTES = 10 * 1024 * 1024;
  var MAX_REFERENCE_SIDE = 2048;
  var state = { session: null, reference: null, gallery: [], selected: {}, lastGenerated: [] };
  var $ = function (id) { return document.getElementById(id); };
  function setText(el, text) { el.textContent = text == null ? '' : String(text); }
  function show(el, visible) { el.classList.toggle('hidden', !visible); }
  async function request(path, options) {
    var response = await fetch(path, Object.assign({ credentials: 'same-origin', cache: 'no-store' }, options || {}));
    var body = null;
    try { body = await response.json(); } catch (_) {}
    if (response.status === 401) { showLogin(); throw new Error((body && body.message) || '请先输入邀请码'); }
    if (!response.ok || !body || body.ok !== true) {
      throw new Error((body && body.message) || ('请求失败：HTTP ' + response.status));
    }
    return body;
  }
  function showLogin() {
    resetReference();
    show($('login'), true); show($('session'), false); show($('signout'), false);
  }
  function showSession() {
    show($('login'), false); show($('session'), true); show($('signout'), true);
  }
  function formatTime(ms) {
    try { return new Date(ms).toLocaleString(); } catch (_) { return String(ms); }
  }
  function scopeLabel(scope) {
    return scope === 'manage' ? '管理' : scope === 'generate' ? '浏览与生成' : '只读浏览';
  }
  function auditLabel(action) {
    if (action === 'invite-created') return '创建邀请';
    if (action === 'invite-redeemed') return '兑换邀请';
    if (action === 'invite-revoked') return '撤销邀请';
    if (action === 'device-revoked') return '撤销设备';
    if (action === 'device-denied') return '拒绝设备';
    if (action === 'device-paused') return '暂停设备';
    if (action === 'device-resumed') return '恢复设备';
    if (action === 'device-updated') return '修改设备设置';
    return action;
  }
  function fillSelect(select, values, selected) {
    select.replaceChildren();
    values.forEach(function (value) {
      var option = document.createElement('option');
      option.value = value; option.textContent = value;
      if (value === selected) option.selected = true;
      select.appendChild(option);
    });
  }
  function readFileAsDataUrl(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || '')); };
      reader.onerror = function () { reject(new Error('无法读取参考图')); };
      reader.readAsDataURL(file);
    });
  }
  function loadImageElement(dataUrl) {
    return new Promise(function (resolve, reject) {
      var image = new Image();
      image.onload = function () { resolve(image); };
      image.onerror = function () { reject(new Error('参考图格式无效')); };
      image.src = dataUrl;
    });
  }
  async function prepareReference(file) {
    if (!/^image\\//.test(file.type || '')) throw new Error('参考图必须是图片文件');
    if (file.size > 25 * 1024 * 1024) throw new Error('参考图过大（上限 25MB）');
    var dataUrl = await readFileAsDataUrl(file);
    var image = await loadImageElement(dataUrl);
    var width = image.naturalWidth || image.width;
    var height = image.naturalHeight || image.height;
    if (file.size <= 3.5 * 1024 * 1024 && Math.max(width, height) <= MAX_REFERENCE_SIDE) {
      return { dataUrl: dataUrl, name: file.name || 'reference' };
    }
    var scale = Math.min(1, MAX_REFERENCE_SIDE / Math.max(width, height));
    var canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    var context = canvas.getContext('2d');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    var output = canvas.toDataURL('image/jpeg', 0.9);
    if (output.length * 0.75 > MAX_REFERENCE_BYTES) throw new Error('参考图处理后仍超过 10MB');
    return { dataUrl: output, name: file.name || 'reference' };
  }
  function resetReference() {
    state.reference = null;
    if ($('reference')) $('reference').value = '';
    if ($('gallery-ref')) $('gallery-ref').value = '';
    show($('reference-row'), false);
    show($('reference-hint'), false);
    setText($('reference-name'), '');
  }
  function updateReferenceHint() {
    if (!state.reference || !state.session) { show($('reference-hint'), false); return; }
    var editModels = state.session.editModels || [];
    var supported = editModels.indexOf($('model').value) >= 0;
    var hint = $('reference-hint');
    if (supported) {
      setText(hint, '已选择参考图：提交后使用图生图，提示词请描述要修改的内容。');
    } else {
      var alternatives = editModels.length > 0 ? '支持图生图的模型：' + editModels.join('、') : '当前没有支持图生图的可用模型';
      setText(hint, '当前模型不支持图生图，请切换模型或移除参考图。' + alternatives);
    }
    show(hint, true);
  }
  function imageFileFromUrl(url) {
    try { return decodeURIComponent(String(url || '').split('/').pop() || ''); } catch (_) { return ''; }
  }
  function updateSelectedZip() {
    var selected = Object.keys(state.selected).filter(function (key) { return state.selected[key]; });
    var link = $('zip-selected');
    if (selected.length === 0) { show(link, false); return; }
    var files = selected.map(imageFileFromUrl).filter(Boolean).map(encodeURIComponent).join(',');
    link.href = API.galleryZip + '?files=' + files;
    setText(link, '下载所选（' + selected.length + '）');
    show(link, true);
  }
  function renderGallery(items) {
    var gallery = $('gallery');
    gallery.replaceChildren();
    var query = ($('gallery-search').value || '').trim().toLowerCase();
    var shown = 0;
    items.forEach(function (entry) {
      var haystack = [entry.title || '', entry.model || '', entry.size || ''].join(' ').toLowerCase();
      if (query !== '' && haystack.indexOf(query) < 0) return;
      entry.images.forEach(function (image) {
        shown += 1;
        var card = document.createElement('div'); card.className = 'item';
        var img = document.createElement('img');
        img.loading = 'lazy'; img.src = image.url; img.alt = entry.title || '画廊图片';
        img.dataset.galleryView = image.url;
        img.dataset.galleryTitle = entry.title || '未命名';
        var meta = document.createElement('div'); meta.className = 'meta';
        var title = document.createElement('div'); title.className = 'title'; setText(title, entry.title || '未命名');
        var sub = document.createElement('div'); sub.className = 'sub';
        setText(sub, [entry.model, entry.size, formatTime(entry.createdAt)].filter(Boolean).join(' · '));
        var pick = document.createElement('label'); pick.className = 'pick';
        var checkbox = document.createElement('input');
        checkbox.type = 'checkbox'; checkbox.checked = Boolean(state.selected[image.url]);
        checkbox.dataset.gallerySelect = image.url;
        var pickText = document.createElement('span'); pickText.textContent = '选择打包下载';
        pick.append(checkbox, pickText);
        var link = document.createElement('a');
        link.href = image.url; link.download = ''; link.rel = 'noopener'; link.textContent = '下载';
        meta.append(title, sub, pick, link);
        card.append(img, meta);
        gallery.appendChild(card);
      });
    });
    show($('gallery-empty'), shown === 0);
    setText($('gallery-empty'), query !== '' && items.length > 0 ? '没有匹配的图片。' : '画廊里还没有图片。');
    updateSelectedZip();
  }
  function fillGalleryRef(items) {
    var select = $('gallery-ref');
    if (!select) return;
    select.replaceChildren();
    var none = document.createElement('option'); none.value = ''; none.textContent = '不使用画廊图片';
    select.appendChild(none);
    items.forEach(function (entry) {
      entry.images.forEach(function (image) {
        var option = document.createElement('option');
        option.value = image.url;
        option.textContent = (entry.title || '未命名') + ' · #' + (image.index + 1) + ' · ' + (entry.model || '');
        select.appendChild(option);
      });
    });
  }
  function renderGenerated(images) {
    state.lastGenerated = images || [];
    var results = $('results');
    results.replaceChildren();
    images.forEach(function (image, index) {
      var card = document.createElement('div'); card.className = 'item';
      var img = document.createElement('img');
      var dataUrl = 'data:' + (image.mime || 'image/png') + ';base64,' + image.b64;
      img.src = dataUrl; img.alt = '生成结果 ' + (index + 1);
      var meta = document.createElement('div'); meta.className = 'meta';
      var link = document.createElement('a');
      link.href = dataUrl; link.download = 'invite-' + Date.now() + '-' + (index + 1) + '.' + ((image.mime || 'image/png').split('/')[1] || 'png');
      link.textContent = '下载';
      var edit = document.createElement('button');
      edit.type = 'button'; edit.className = 'secondary';
      edit.dataset.generatedRef = String(index);
      edit.textContent = '继续修改';
      meta.append(link, edit); card.append(img, meta); results.appendChild(card);
    });
  }
  async function loadSession() {
    try {
      var session = await request(API.session);
      state.session = session;
      setText($('device-title'), '你好，' + session.device.name);
      var quotaMeta = session.device.dailyQuota && session.device.dailyQuota > 0
        ? ' · 每日 ' + session.device.dailyQuota + ' 次' + (typeof session.device.remainingToday === 'number' ? '（今日剩余 ' + session.device.remainingToday + ' 次）' : '')
        : ' · 每日不限';
      if (session.device.totalQuota && session.device.totalQuota > 0) quotaMeta += ' · 总计 ' + session.device.totalQuota + ' 次' + (typeof session.device.remainingTotal === 'number' ? '（总剩余 ' + session.device.remainingTotal + ' 次）' : '');
      if (session.sizes && session.sizes.length > 0 && session.sizes.length < 9) quotaMeta += ' · 可用画幅：' + session.sizes.join('、');
      if (session.device.models && session.device.models.length > 0) quotaMeta += ' · 模型：' + session.device.models.join('、');
      setText($('device-meta'), '权限：' + scopeLabel(session.device.scope) + quotaMeta + ' · 有效期至 ' + formatTime(session.device.expiresAt));
      setText($('scope-badge'), scopeLabel(session.device.scope));
      showSession();
      var canGenerate = session.device.scope === 'generate' || session.device.scope === 'manage';
      show($('generate-card'), canGenerate);
      if (canGenerate) {
        fillSelect($('model'), session.models, session.models[0]);
        fillSelect($('size'), session.sizes, '1:1');
        fillSelect($('quality'), session.qualities, 'auto');
        updateReferenceHint();
      }
      var galleryItems = session.gallery || [];
      var galleryUrls = {};
      galleryItems.forEach(function (entry) { (entry.images || []).forEach(function (image) { galleryUrls[image.url] = true; }); });
      Object.keys(state.selected).forEach(function (url) { if (!galleryUrls[url]) delete state.selected[url]; });
      state.gallery = galleryItems;
      renderGallery(galleryItems);
      fillGalleryRef(galleryItems);
      var hasImages = galleryItems.some(function (entry) { return (entry.images || []).length > 0; });
      show($('zip-link'), hasImages);
      var canManage = session.device.scope === 'manage';
      show($('manage-card'), canManage);
      if (canManage) await loadManage();
      show($('login-error'), false);
    } catch (error) {
      if (!/邀请码/.test(error.message || '')) setText($('login-error'), error.message || String(error));
    }
  }
  function renderManageList(container, records, kind) {
    container.replaceChildren();
    if (records.length === 0) {
      var empty = document.createElement('p'); empty.className = 'muted'; setText(empty, '暂无记录'); container.appendChild(empty); return;
    }
    records.forEach(function (record) {
      var item = document.createElement('div'); item.className = 'list-item';
      var info = document.createElement('div');
      var title = document.createElement('div'); setText(title, record.name || '未命名');
      var meta = document.createElement('div'); meta.className = 'meta';
      var quota = record.dailyQuota && record.dailyQuota > 0 ? ' · 每日 ' + record.dailyQuota + ' 次' : ' · 每日不限';
      var totalQuota = record.totalQuota && record.totalQuota > 0 ? ' · 总计 ' + record.totalQuota + ' 次' : ' · 总计不限';
      var sizeText = record.sizes && record.sizes.length > 0 ? ' · 画幅：' + record.sizes.join('、') : ' · 全部画幅';
      var modelText = record.models && record.models.length > 0 ? ' · 模型：' + record.models.join('、') : ' · 全部模型';
      if (kind === 'invite') {
        setText(meta, scopeLabel(record.scope) + ' · ' + record.uses + '/' + record.maxUses + ' 次' + quota + totalQuota + sizeText + modelText + ' · 有效至 ' + formatTime(record.expiresAt) + (record.revokedAt ? ' · 已撤销' : ''));
      } else {
        var today = new Date().toISOString().slice(0, 10);
        var used = record.usageDay === today ? (record.usageCount || 0) : 0;
        setText(meta, scopeLabel(record.scope) + quota + totalQuota + ' · 今日已用 ' + used + ' 次 · 累计已用 ' + (record.usageTotal || 0) + ' 次' + sizeText + modelText + ' · 最近活动 ' + formatTime(record.lastSeenAt || record.createdAt) + (record.revokedAt ? ' · 已撤销' : record.pausedAt ? ' · 已暂停' : ''));
      }
      info.append(title, meta);
      var actions = document.createElement('div'); actions.className = 'row';
      if (kind === 'device' && !record.revokedAt) {
        var pause = document.createElement('button');
        pause.type = 'button'; pause.className = 'secondary';
        setText(pause, record.pausedAt ? '恢复' : '暂停');
        pause.dataset[record.pausedAt ? 'resumeDevice' : 'pauseDevice'] = record.id;
        var limits = document.createElement('button');
        limits.type = 'button'; limits.className = 'secondary';
        setText(limits, '限额');
        limits.dataset.quotaDevice = record.id;
        limits.dataset.dailyQuota = String(record.dailyQuota || 0);
        limits.dataset.totalQuota = String(record.totalQuota || 0);
        limits.dataset.models = (record.models || []).join(',');
        limits.dataset.sizes = (record.sizes || []).join(',');
        actions.append(pause, limits);
      }
      var button = document.createElement('button');
      button.type = 'button'; button.className = 'secondary';
      setText(button, record.revokedAt ? '已撤销' : '撤销');
      button.disabled = Boolean(record.revokedAt);
      if (!record.revokedAt) {
        button.dataset[kind === 'invite' ? 'revokeInvite' : 'revokeDevice'] = record.id;
      }
      actions.appendChild(button);
      item.append(info, actions);
      container.appendChild(item);
    });
  }
  async function loadManage() {
    try {
      var overview = await request(API.manage);
      renderManageList($('manage-invites'), overview.invites || [], 'invite');
      renderManageList($('manage-devices'), overview.devices || [], 'device');
      var audit = $('manage-audit');
      var lines = (overview.audit || []).map(function (event) {
        var target = event.name || '';
        if (event.actor && event.actor !== event.name) target += ' · ' + event.actor;
        return '[' + formatTime(event.at) + '] ' + auditLabel(event.action) + (target ? ' · ' + target : '');
      });
      setText(audit, lines.length ? lines.join('\\n') : '暂无审计记录');
    } catch (error) {
      setText($('manage-error'), error.message || String(error));
    }
  }
  $('redeem-form').addEventListener('submit', async function (event) {
    event.preventDefault();
    var button = $('redeem-button');
    setText($('login-error'), '');
    button.disabled = true;
    try {
      var body = await request(API.redeem, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: $('code').value, name: $('device-name').value })
      });
      if (!body.ok) throw new Error(body.message || '邀请码无效');
      $('code').value = ''; $('device-name').value = '';
      await loadSession();
    } catch (error) {
      setText($('login-error'), error.message || String(error));
    } finally {
      button.disabled = false;
    }
  });
  $('generate-form').addEventListener('submit', async function (event) {
    event.preventDefault();
    var button = $('generate-button');
    var status = $('generate-status');
    setText($('generate-error'), '');
    if (state.reference && state.session && (state.session.editModels || []).indexOf($('model').value) < 0) {
      setText($('generate-error'), '当前模型不支持图生图，请切换模型或移除参考图');
      return;
    }
    button.disabled = true;
    status.innerHTML = '<span class="spinner"></span> ' + (state.reference ? '图生图生成中，请稍候…' : '生成中，请稍候…');
    try {
      var requestBody = {
        model: $('model').value,
        prompt: $('prompt').value,
        size: $('size').value,
        quality: $('quality').value,
        n: Number($('count').value)
      };
      if (state.reference) {
        requestBody.mode = 'edit';
        requestBody.image = state.reference.dataUrl;
        requestBody.refName = state.reference.name;
      }
      var body = await request(API.generate, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(requestBody)
      });
      renderGenerated(body.images || []);
      setText(status, '生成完成');
    } catch (error) {
      setText($('generate-error'), error.message || String(error));
      setText(status, '');
    } finally {
      button.disabled = false;
    }
  });
  $('signout').addEventListener('click', async function () {
    try { await fetch(API.signout, { method: 'POST', credentials: 'same-origin' }); } catch (_) {}
    resetReference();
    showLogin();
  });
  $('model').addEventListener('change', function () { updateReferenceHint(); });
  $('reference').addEventListener('change', async function () {
    setText($('generate-error'), '');
    var file = $('reference').files && $('reference').files[0];
    if (!file) { resetReference(); return; }
    try {
      var prepared = await prepareReference(file);
      state.reference = prepared;
      $('reference-preview').src = prepared.dataUrl;
      setText($('reference-name'), prepared.name);
      show($('reference-row'), true);
      updateReferenceHint();
    } catch (error) {
      resetReference();
      setText($('generate-error'), error.message || String(error));
    }
  });
  $('reference-clear').addEventListener('click', function () {
    resetReference();
    setText($('generate-error'), '');
  });
  $('gallery-ref').addEventListener('change', async function () {
    var url = $('gallery-ref').value;
    setText($('generate-error'), '');
    if (!url) return;
    try {
      var response = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok) throw new Error('无法读取画廊图片');
      var blob = await response.blob();
      var name = imageFileFromUrl(url) || 'gallery.png';
      var file = new File([blob], name, { type: blob.type || 'image/png' });
      var prepared = await prepareReference(file);
      state.reference = prepared;
      $('reference-preview').src = prepared.dataUrl;
      setText($('reference-name'), prepared.name);
      show($('reference-row'), true);
      updateReferenceHint();
    } catch (error) {
      $('gallery-ref').value = '';
      setText($('generate-error'), error.message || String(error));
    }
  });
  $('gallery-search').addEventListener('input', function () { renderGallery(state.gallery || []); });
  document.addEventListener('change', function (event) {
    var target = event.target;
    if (!target || !target.dataset || target.dataset.gallerySelect === undefined) return;
    state.selected[target.dataset.gallerySelect] = Boolean(target.checked);
    updateSelectedZip();
  });
  $('gallery').addEventListener('click', function (event) {
    var target = event.target;
    if (!target || !target.dataset || target.dataset.galleryView === undefined) return;
    $('lightbox-img').src = target.dataset.galleryView;
    $('lightbox-img').alt = target.dataset.galleryTitle || '图片预览';
    show($('lightbox'), true);
  });
  $('lightbox-close').addEventListener('click', function () { show($('lightbox'), false); });
  $('lightbox').addEventListener('click', function (event) {
    if (event.target === $('lightbox')) show($('lightbox'), false);
  });
  $('manage-copy-link').addEventListener('click', async function () {
    var text = $('manage-link').textContent || '';
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      var button = $('manage-copy-link');
      setText(button, '已复制');
      setTimeout(function () { setText(button, '复制链接'); }, 1500);
    } catch (_) {
      window.prompt('复制邀请链接', text);
    }
  });
  $('manage-create-form').addEventListener('submit', async function (event) {
    event.preventDefault();
    var button = $('manage-create-button');
    setText($('manage-error'), '');
    button.disabled = true;
    try {
      var body = await request(API.manageCreate, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: $('manage-name').value,
          scope: $('manage-scope').value,
          ttlHours: Number($('manage-ttl').value),
          maxUses: Number($('manage-uses').value),
          dailyQuota: Number($('manage-quota').value),
          totalQuota: Number($('manage-total-quota').value),
          sizes: $('manage-sizes').value.split(/[,\\n，]+/).map(function (item) { return item.trim(); }).filter(Boolean),
          models: $('manage-models').value.split(/[,\\n，]+/).map(function (item) { return item.trim(); }).filter(Boolean)
        })
      });
      setText($('manage-code'), body.code || '');
      var inviteLink = location.origin + location.pathname + '?code=' + encodeURIComponent(body.code || '');
      setText($('manage-link'), inviteLink);
      show($('manage-link-row'), Boolean(body.code));
      $('manage-name').value = '';
      await loadManage();
    } catch (error) {
      setText($('manage-error'), error.message || String(error));
    } finally {
      button.disabled = false;
    }
  });
  document.addEventListener('click', async function (event) {
    var target = event.target;
    if (!target || !target.dataset) return;
    var generatedRef = target.dataset.generatedRef;
    if (generatedRef !== undefined) {
      var generatedIndex = Number(generatedRef);
      var generated = state.lastGenerated[generatedIndex];
      if (generated) {
        state.reference = {
          dataUrl: 'data:' + (generated.mime || 'image/png') + ';base64,' + generated.b64,
          name: '生成结果-' + (generatedIndex + 1)
        };
        var editModels = (state.session && state.session.editModels) || [];
        if (state.session && editModels.indexOf($('model').value) < 0 && editModels.length > 0) {
          fillSelect($('model'), state.session.models, editModels[0]);
        }
        $('reference-preview').src = state.reference.dataUrl;
        setText($('reference-name'), state.reference.name);
        show($('reference-row'), true);
        updateReferenceHint();
        setText($('generate-error'), '');
        $('generate-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      return;
    }
    var pauseId = target.dataset.pauseDevice;
    var resumeId = target.dataset.resumeDevice;
    var quotaId = target.dataset.quotaDevice;
    var inviteId = target.dataset.revokeInvite;
    var deviceId = target.dataset.revokeDevice;
    if (quotaId) {
      var dailyText = window.prompt('每日次数上限（0 表示不限）', target.dataset.dailyQuota || '0');
      if (dailyText === null) return;
      var totalText = window.prompt('总次数上限（0 表示不限）', target.dataset.totalQuota || '0');
      if (totalText === null) return;
      var modelsText = window.prompt('允许的模型（留空继承邀请默认；多个用逗号分隔）', target.dataset.models || '');
      if (modelsText === null) return;
      var sizesText = window.prompt('允许的画幅（留空继承邀请默认；如 1:1,16:9）', target.dataset.sizes || '');
      if (sizesText === null) return;
      var dailyQuota = Number(dailyText);
      var totalQuota = Number(totalText);
      var modelList = modelsText.split(/[,\\n，]+/).map(function (item) { return item.trim(); }).filter(Boolean);
      var sizeList = sizesText.split(/[,\\n，]+/).map(function (item) { return item.trim(); }).filter(Boolean);
      if (!Number.isInteger(dailyQuota) || dailyQuota < 0 || dailyQuota > 1000
        || !Number.isInteger(totalQuota) || totalQuota < 0 || totalQuota > 10000) {
        setText($('manage-error'), '限额需为整数：每日 0–1000，总计 0–10000');
        return;
      }
      if (sizeList.some(function (item) { return PORTAL_SIZES.indexOf(item) < 0; })) {
        setText($('manage-error'), '画幅需为：auto、1:1、3:4、4:3、9:16、2:3、3:2、16:9、21:9');
        return;
      }
      target.disabled = true;
      try {
        await request(API.manageDevice, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ deviceId: quotaId, dailyQuota: dailyQuota, totalQuota: totalQuota, models: modelList, sizes: sizeList })
        });
        await loadManage();
      } catch (error) {
        setText($('manage-error'), error.message || String(error));
        target.disabled = false;
      }
      return;
    }
    if (pauseId || resumeId) {
      target.disabled = true;
      try {
        await request(API.manageDevice, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ deviceId: pauseId || resumeId, paused: Boolean(pauseId) })
        });
        await loadManage();
      } catch (error) {
        setText($('manage-error'), error.message || String(error));
        target.disabled = false;
      }
      return;
    }
    if (!inviteId && !deviceId) return;
    if (!window.confirm(inviteId ? '撤销这个邀请以及它签发的设备？' : '撤销这个设备？')) return;
    target.disabled = true;
    try {
      await request(API.manageRevoke, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(inviteId ? { inviteId: inviteId } : { deviceId: deviceId })
      });
      await loadManage();
    } catch (error) {
      setText($('manage-error'), error.message || String(error));
      target.disabled = false;
    }
  });
  try {
    var codeFromUrl = new URLSearchParams(location.search).get('code');
    if (codeFromUrl) $('code').value = codeFromUrl;
  } catch (_) {}
  loadSession();
})();
</script>
</body>
</html>`
}
