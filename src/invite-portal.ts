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
        <div class="row" style="margin-top:10px">
          <button id="generate-button" type="submit">开始生成</button>
          <span id="generate-status" class="muted"></span>
        </div>
      </form>
      <p id="generate-error" class="error"></p>
      <div id="results" class="results"></div>
    </section>

    <section class="card">
      <h2>画廊</h2>
      <div id="gallery" class="gallery"></div>
      <p id="gallery-empty" class="muted hidden">画廊里还没有图片。</p>
    </section>
  </section>
</main>
<script>
(function () {
  var API = ${JSON.stringify(PORTAL_PATHS)};
  var state = { session: null };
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
    show($('login'), true); show($('session'), false); show($('signout'), false);
  }
  function showSession() {
    show($('login'), false); show($('session'), true); show($('signout'), true);
  }
  function formatTime(ms) {
    try { return new Date(ms).toLocaleString(); } catch (_) { return String(ms); }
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
  function renderGallery(items) {
    var gallery = $('gallery');
    gallery.replaceChildren();
    show($('gallery-empty'), items.length === 0);
    items.forEach(function (entry) {
      entry.images.forEach(function (image) {
        var card = document.createElement('div'); card.className = 'item';
        var img = document.createElement('img');
        img.loading = 'lazy'; img.src = image.url; img.alt = entry.title || '画廊图片';
        var meta = document.createElement('div'); meta.className = 'meta';
        var title = document.createElement('div'); title.className = 'title'; setText(title, entry.title || '未命名');
        var sub = document.createElement('div'); sub.className = 'sub';
        setText(sub, [entry.model, entry.size, formatTime(entry.createdAt)].filter(Boolean).join(' · '));
        var link = document.createElement('a');
        link.href = image.url; link.download = ''; link.rel = 'noopener'; link.textContent = '下载';
        meta.append(title, sub, link);
        card.append(img, meta);
        gallery.appendChild(card);
      });
    });
  }
  function renderGenerated(images) {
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
      meta.appendChild(link); card.append(img, meta); results.appendChild(card);
    });
  }
  async function loadSession() {
    try {
      var session = await request(API.session);
      state.session = session;
      setText($('device-title'), '你好，' + session.device.name);
      setText($('device-meta'), '权限：' + (session.device.scope === 'generate' ? '浏览与生成' : '只读浏览') + ' · 有效期至 ' + formatTime(session.device.expiresAt));
      setText($('scope-badge'), session.device.scope === 'generate' ? '可生成' : '只读');
      showSession();
      var canGenerate = session.device.scope === 'generate';
      show($('generate-card'), canGenerate);
      if (canGenerate) {
        fillSelect($('model'), session.models, session.models[0]);
        fillSelect($('size'), session.sizes, '1:1');
        fillSelect($('quality'), session.qualities, 'auto');
      }
      renderGallery(session.gallery || []);
      show($('login-error'), false);
    } catch (error) {
      if (!/邀请码/.test(error.message || '')) setText($('login-error'), error.message || String(error));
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
    button.disabled = true;
    status.innerHTML = '<span class="spinner"></span> 生成中，请稍候…';
    try {
      var body = await request(API.generate, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: $('model').value,
          prompt: $('prompt').value,
          size: $('size').value,
          quality: $('quality').value,
          n: Number($('count').value)
        })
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
    showLogin();
  });
  loadSession();
})();
</script>
</body>
</html>`
}
