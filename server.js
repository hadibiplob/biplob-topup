const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');

const GH_TOKEN = process.env['FFX-G'] || process.env.FFX_G || '';
const GH_REPO = (process.env['FFX-REPO'] || process.env.FFX_REPO || process.env.RENDER_GIT_REPO_SLUG || '').trim();
const GH_BRANCH = (process.env['FFX-BRANCH'] || process.env.FFX_BRANCH || 'ffx-data').trim();
const GH_API = (process.env.GITHUB_API_URL || 'https://api.github.com').replace(/\/$/, '');
const GH_DIR = 'ffx-data';
const USE_GH = !!GH_TOKEN;

const PORT = process.env.PORT || 3000;
const ROOT_DIR = __dirname;

const ADMIN_PASSWORD = process.env['FFX-PASS'] || process.env.FFX_PASS || '';
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT_DIR, 'data'));
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const SESSION_MS = 12 * 60 * 60 * 1000;
const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.apk': 'application/vnd.android.package-archive'
};

const BLOCKED_NAMES = new Set(['server.js', 'package.json', 'package-lock.json', 'admin.html']);

const DEFAULT_PACKAGES = [
  { label: '200 FF LIKE- প্রতিদিন ১ আইডিতে ১বার', name: '200 FF LIKE', price: 30 },
  { label: '3000 FF LIKE- 15 দিন এ পাবেন', name: '3000 FF LIKE', price: 450 },
  { label: '6000 FF LIKE- 30 দিন এ পাবেন', name: '6000 FF LIKE', price: 900 },
  { label: '12000 FF LIKE- 60 দিন এ পাবেন', name: '12000 FF LIKE', price: 1800 }
];

const DEFAULT_BANNERS = ['default:Banner 1.jpg', 'default:Banner 2.jpg', 'default:Banner 3.jpg'];
const DEFAULT_QUICK = [
  { label: 'Telegram', url: '' },
  { label: 'Join Group', url: '' },
  { label: 'YouTube', url: '' }
];
const MAX_BANNERS = 10;

const PRODUCTS = [
  { key: 'ff',  view: 'ffView',  hash: 'ff-likes',         grid: 'pkGrid',    img: 'ffBanner' },
  { key: 'uid', view: 'uidView', hash: 'uid-topup',        grid: 'uidPkGrid', img: 'uid' },
  { key: 'wm',  view: 'wmView',  hash: 'weekly-monthly',   grid: 'wmPkGrid',  img: 'wm' },
  { key: 'wl',  view: 'wlView',  hash: 'weekly-lite',      grid: 'wlPkGrid',  img: 'wl' },
  { key: 'lu',  view: 'luView',  hash: 'level-up-pass',    grid: 'luPkGrid',  img: 'lu' },
  { key: 'in',  view: 'inView',  hash: 'indonesia-server', grid: 'inPkGrid',  img: 'in' },
  { key: 'pubg', view: 'pubgView', hash: 'pubg-uc',        grid: 'pubgPkGrid', img: 'pubg' },
  { key: 'uc',  view: 'ucView',  hash: 'uid-checker',      grid: null,        img: 'uc' }
];

const IMAGES = {
  logo:     { file: 'Main logo.jpg',          prefix: 'logo' },
  ffBanner: { file: 'FF LIKES.jpg',           prefix: 'ff-banner' },
  uid:      { file: 'UID TOPUP (BD).jpg',     prefix: 'img-uid' },
  wm:       { file: 'WEEKLYMONTHLY.jpg',      prefix: 'img-wm' },
  wl:       { file: 'WEEKLY LITE.jpg',        prefix: 'img-wl' },
  lu:       { file: 'LEVEL UP PASS.jpg',      prefix: 'img-lu' },
  in:       { file: 'INDONESIA SERVER.jpg',   prefix: 'img-in' },
  pubg:     { file: 'pubg.jpg',            prefix: 'img-pubg' },
  uc:       { file: 'uid checker.jpg',        prefix: 'img-uc' },
  pop:      { file: 'Notification.jpg',       prefix: 'img-pop' }
};
const IMG_KEYS = Object.keys(IMAGES);

const TEXTS = [
  { id: 'siteName', label: 'Website name', def: 'Zamidar TopUp', max: 40 },
  { id: 'sec1', label: 'Home section title (top)', def: 'FREE FIRE TOPUP', max: 60, wrap: ['<em>', '</em>'] },
  { id: 'pop', label: 'Popup message', def: 'সবথেকে কম দামে টপ করার জন্য সেরা ওয়েবসাইট\n১০০% বিশ্বস্ত ও দ্রুত ডেলিভারিতে\nঅর্ডার করুন নিশ্চিন্তে 🥰', max: 400, multi: true },
  { id: 'hours', label: 'Support hours', def: 'সকাল ৮টা থেকে রাত ১২টা', max: 60 },
  { id: 'warn', label: 'Footer warning', def: '১৮ বছরের নিচে অভিভাবকের অনুমতি ছাড়া অর্ডার করা সম্পূর্ণ নিষিদ্ধ।', max: 300, multi: true },
  { id: 'dlTitle', label: 'App download title', def: 'DOWNLOAD OUR MOBILE APP', max: 60 },
  { id: 'playUrl', label: 'Google Play link', def: '', max: 300, url: true }
];

function emptyCfg() { return { logo: null, ffBanner: null, banners: null, quick: null, images: null, prod: null, texts: null }; }
let config = emptyCfg();
function imgGet(c, k) { return (k === 'logo' || k === 'ffBanner') ? c[k] : ((c.images && c.images[k]) || null); }
function imgSet(next, k, v) {
  if (k === 'logo' || k === 'ffBanner') { next[k] = v; return; }
  const m = Object.assign({}, next.images || {});
  if (v) m[k] = v; else delete m[k];
  next.images = Object.keys(m).length ? m : null;
}
function uploadedFiles(c) {
  const out = [c.logo, c.ffBanner].concat(Array.isArray(c.banners) ? c.banners : []);
  if (c.images && typeof c.images === 'object') Object.keys(c.images).forEach(function (k) { out.push(c.images[k]); });
  return out.filter(isUploaded);
}
let renderCache = null;
let cfgVersion = 0;

const SAFE_FILE = /^[a-z0-9._-]+$/i;

function sanitizePackages(list) {
  if (!Array.isArray(list)) throw new Error('প্যাকেজ লিস্ট ঠিক নেই');
  if (list.length < 1) throw new Error('কমপক্ষে ১টি প্যাকেজ রাখতে হবে');
  if (list.length > 40) throw new Error('সর্বোচ্চ ৪০টি প্যাকেজ রাখা যাবে');
  return list.map(function (p, i) {
    const label = String((p && p.label) || '').trim().slice(0, 140);
    let name = String((p && p.name) || '').trim().slice(0, 100);
    const price = Number(p && p.price);
    if (!label) throw new Error('প্যাকেজ ' + (i + 1) + ': নাম/বিবরণ ফাঁকা');
    if (!Number.isFinite(price) || price < 0 || price > 10000000) throw new Error('প্যাকেজ ' + (i + 1) + ': প্রাইস ঠিক নেই');
    if (!name) name = label;
    return { label: label, name: name, price: Math.round(price * 100) / 100 };
  });
}

function sanitizeProd(c) {
  const o = {};
  if (!c || typeof c !== 'object') return o;
  ['name', 'title', 'pill'].forEach(function (k) { if (typeof c[k] === 'string' && c[k].trim()) o[k] = c[k].trim().slice(0, 80); });
  if (c.packages) o.packages = sanitizePackages(c.packages);
  if (Array.isArray(c.rules)) o.rules = c.rules.map(function (x) { return String(x == null ? '' : x).trim().slice(0, 300); }).filter(Boolean).slice(0, 20);
  return o;
}

function sanitizeBanners(list) {
  if (!Array.isArray(list)) throw new Error('ব্যানার লিস্ট ঠিক নেই');
  if (list.length < 1) throw new Error('কমপক্ষে ১টি ব্যানার রাখতে হবে');
  if (list.length > MAX_BANNERS) throw new Error('সর্বোচ্চ ' + MAX_BANNERS + 'টি ব্যানার রাখা যাবে');
  return list.map(function (e) {
    e = String(e);
    if (DEFAULT_BANNERS.indexOf(e) !== -1 || SAFE_FILE.test(e)) return e;
    throw new Error('ব্যানারের নাম ঠিক নেই');
  });
}

function cleanUrl(u) {
  u = String(u == null ? '' : u).trim().slice(0, 300);
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  if (!/^https?:\/\/[^\s<>"']+$/i.test(u)) throw new Error('লিংক ঠিক নেই');
  return u;
}

function sanitizeQuick(list) {
  if (!Array.isArray(list) || list.length !== 3) throw new Error('বাটনের তথ্য ঠিক নেই');
  return list.map(function (q, i) {
    return {
      label: String((q && q.label) || '').trim().slice(0, 30) || DEFAULT_QUICK[i].label,
      url: cleanUrl(q && q.url)
    };
  });
}

function bannerSrc(e) {
  return e.indexOf('default:') === 0 ? '/' + encodeURI(e.slice(8)) : '/uploads/' + e;
}
function bannerList() { return config.banners || DEFAULT_BANNERS; }
function isUploaded(e) { return typeof e === 'string' && e.indexOf('default:') !== 0 && SAFE_FILE.test(e); }

function loadLocal() {
  config = emptyCfg();
  try {
    const j = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    if (typeof j.logo === 'string' && SAFE_FILE.test(j.logo) && fs.existsSync(path.join(UPLOAD_DIR, j.logo))) config.logo = j.logo;
    if (typeof j.ffBanner === 'string' && SAFE_FILE.test(j.ffBanner) && fs.existsSync(path.join(UPLOAD_DIR, j.ffBanner))) config.ffBanner = j.ffBanner;
    if (j.images && typeof j.images === 'object') {
      const im = {};
      IMG_KEYS.forEach(function (k) {
        const n = j.images[k];
        if (k !== 'logo' && k !== 'ffBanner' && typeof n === 'string' && SAFE_FILE.test(n) && fs.existsSync(path.join(UPLOAD_DIR, n))) im[k] = n;
      });
      if (Object.keys(im).length) config.images = im;
    }
    const pr = {};
    if (j.prod && typeof j.prod === 'object') {
      PRODUCTS.forEach(function (p) {
        if (!j.prod[p.key]) return;
        try { const c = sanitizeProd(j.prod[p.key]); if (Object.keys(c).length) pr[p.key] = c; } catch (e) {}
      });
    }
    if (j.ffPackages) { try { pr.ff = Object.assign({}, pr.ff, { packages: sanitizePackages(j.ffPackages) }); } catch (e) {} }
    if (Object.keys(pr).length) config.prod = pr;
    if (j.texts && typeof j.texts === 'object') {
      const tx = {};
      TEXTS.forEach(function (t) { if (typeof j.texts[t.id] === 'string' && j.texts[t.id].trim() && !(t.id === 'siteName' && j.texts[t.id].trim() === 'Nickname')) tx[t.id] = j.texts[t.id].trim().slice(0, t.max); });
      if (Object.keys(tx).length) config.texts = tx;
    }
    if (j.banners) {
      const b = sanitizeBanners(j.banners).filter(function (e) { return !isUploaded(e) || fs.existsSync(path.join(UPLOAD_DIR, e)); });
      config.banners = b.length ? b : null;
    }
    if (j.quick) config.quick = sanitizeQuick(j.quick);
  } catch (e) {}
  cfgVersion++;
  renderCache = null;
}

function writeLocalConfig(obj) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const tmp = CONFIG_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, CONFIG_FILE);
}

const storage = { mode: USE_GH ? 'github' : 'local', ok: !USE_GH, error: null, repo: GH_REPO, branch: GH_BRANCH };
const shas = {};
let chain = Promise.resolve();
function enqueue(fn) { const run = chain.then(fn); chain = run.catch(function () {}); return run; }

function encPath(p) { return p.split('/').map(encodeURIComponent).join('/'); }
function contentsUrl(p) { return '/repos/' + GH_REPO + '/contents/' + encPath(p); }

async function gh(method, urlPath, body, accept) {
  const headers = {
    'Authorization': 'Bearer ' + GH_TOKEN,
    'Accept': accept || 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'ffx-admin'
  };
  if (body) headers['Content-Type'] = 'application/json';
  try {
    return await fetch(GH_API + urlPath, { method: method, headers: headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) });
  } catch (e) {
    throw new Error('GitHub এর সাথে যোগাযোগ করা যাচ্ছে না, একটু পরে আবার চেষ্টা করুন');
  }
}

function ghErr(status) {
  if (status === 401) return new Error('GitHub টোকেন (FFX-G) ঠিক নেই বা মেয়াদ শেষ');
  if (status === 403) return new Error('GitHub: অনুমতি নেই বা রেট লিমিট। টোকেনে Contents → Read and write দিন');
  if (status === 404) return new Error('GitHub: repo (' + GH_REPO + ') পাওয়া যায়নি বা টোকেনের এই repo তে অ্যাক্সেস নেই');
  return new Error('GitHub সমস্যা (' + status + ')');
}

async function ensureBranch() {
  const b = await gh('GET', '/repos/' + GH_REPO + '/branches/' + encodeURIComponent(GH_BRANCH));
  if (b.ok) return;
  if (b.status !== 404) throw ghErr(b.status);

  const rp = await gh('GET', '/repos/' + GH_REPO);
  if (!rp.ok) throw ghErr(rp.status);
  const def = (await rp.json()).default_branch;
  const ref = await gh('GET', '/repos/' + GH_REPO + '/git/ref/heads/' + encodeURIComponent(def));
  if (!ref.ok) throw ghErr(ref.status);
  const sha = (await ref.json()).object.sha;
  const mk = await gh('POST', '/repos/' + GH_REPO + '/git/refs', { ref: 'refs/heads/' + GH_BRANCH, sha: sha });
  if (!mk.ok && mk.status !== 422) throw ghErr(mk.status);
}

async function ghPut(p, buf, msg) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const body = { message: msg, content: buf.toString('base64'), branch: GH_BRANCH };
    if (shas[p]) body.sha = shas[p];
    const r = await gh('PUT', contentsUrl(p), body);
    if (r.ok) { shas[p] = (await r.json()).content.sha; return; }
    if (attempt === 0 && (r.status === 409 || r.status === 422)) {
      const g = await gh('GET', contentsUrl(p) + '?ref=' + encodeURIComponent(GH_BRANCH));
      if (g.ok) shas[p] = (await g.json()).sha; else delete shas[p];
      continue;
    }
    throw ghErr(r.status);
  }
  throw new Error('GitHub এ সেভ করা যায়নি, আবার চেষ্টা করুন');
}

async function ghDelete(p, msg) {
  const g = await gh('GET', contentsUrl(p) + '?ref=' + encodeURIComponent(GH_BRANCH));
  if (g.status === 404) return;
  if (!g.ok) throw ghErr(g.status);
  const sha = (await g.json()).sha;
  const r = await gh('DELETE', contentsUrl(p), { message: msg, sha: sha, branch: GH_BRANCH });
  delete shas[p];
  if (!r.ok && r.status !== 404) throw ghErr(r.status);
}

async function ghDownload(p) {
  const r = await gh('GET', contentsUrl(p) + '?ref=' + encodeURIComponent(GH_BRANCH), null, 'application/vnd.github.raw+json');
  if (!r.ok) throw ghErr(r.status);
  return Buffer.from(await r.arrayBuffer());
}

let retryTimer = null;
async function initStorage() {
  loadLocal();
  if (!USE_GH) return;
  if (!GH_REPO) {
    storage.ok = false;
    storage.error = 'repo নাম পাওয়া যায়নি। Render Environment এ FFX-REPO = username/repo দিন';
    return;
  }
  try {
    await ensureBranch();
    const r = await gh('GET', contentsUrl(GH_DIR + '/config.json') + '?ref=' + encodeURIComponent(GH_BRANCH));
    if (r.ok) {
      const j = await r.json();
      shas[GH_DIR + '/config.json'] = j.sha;
      const remote = JSON.parse(Buffer.from(j.content, 'base64').toString('utf8'));
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
      const remoteFiles = uploadedFiles(remote);
      for (const n of remoteFiles) {
        if (typeof n === 'string' && SAFE_FILE.test(n) && !fs.existsSync(path.join(UPLOAD_DIR, n))) {
          fs.writeFileSync(path.join(UPLOAD_DIR, n), await ghDownload(GH_DIR + '/uploads/' + n));
        }
      }
      writeLocalConfig(remote);
      loadLocal();
    } else if (r.status === 404) {

      if (Object.keys(config).some(function (k) { return config[k]; })) {
        await enqueue(async function () {
          const localFiles = uploadedFiles(config);
          for (const n of localFiles) {
            await ghPut(GH_DIR + '/uploads/' + n, fs.readFileSync(path.join(UPLOAD_DIR, n)), 'Initial sync');
          }
          await ghPut(GH_DIR + '/config.json', Buffer.from(JSON.stringify(config, null, 2)), 'Initial sync');
        });
      }
    } else {
      throw ghErr(r.status);
    }
    storage.ok = true;
    storage.error = null;
  } catch (e) {
    storage.ok = false;
    storage.error = e.message || 'GitHub সংযোগ হয়নি';
    console.log('GitHub init error:', storage.error);
    if (!retryTimer) {
      retryTimer = setTimeout(function () { retryTimer = null; ready = initStorage(); }, 30000);
      retryTimer.unref();
    }
  }
}

async function commit(next, msg, add, del) {
  if (USE_GH && !storage.ok) throw new Error('GitHub এর সাথে এখনো সংযোগ হয়নি। উপরের "আবার চেষ্টা করুন" চাপুন।');
  if (USE_GH) {
    await enqueue(async function () {
      const done = [];
      try {
        for (const f of add) { await ghPut(GH_DIR + '/uploads/' + f.name, f.buf, msg); done.push(f.name); }
        await ghPut(GH_DIR + '/config.json', Buffer.from(JSON.stringify(next, null, 2)), msg);
      } catch (e) {
        for (const n of done) { try { await ghDelete(GH_DIR + '/uploads/' + n, 'Rollback'); } catch (_) {} }
        throw e;
      }
    });
  }
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  add.forEach(function (f) { fs.writeFileSync(path.join(UPLOAD_DIR, f.name), f.buf); });
  writeLocalConfig(next);
  config = next;
  cfgVersion++;
  renderCache = null;
  del.forEach(function (n) {
    removeUpload(n);
    if (USE_GH) enqueue(function () { return ghDelete(GH_DIR + '/uploads/' + n, 'Remove old image'); }).catch(function () {});
  });
}

let ready = initStorage();

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function packagesHtml(list) {
  return list.map(function (p) {
    const price = (typeof SELL_PRICES !== 'undefined' && SELL_PRICES[p.name]) || p.price;
    return '        <button type="button" class="pk" data-name="' + esc(p.name) + '" data-price="' + esc(price) +
      '"><span>' + esc(p.label) + '</span><b>BDT ' + esc(price) + '</b></button>';
  }).join('\n');
}

function unesc(s) { return String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&'); }
function stripTags(s) { return String(s).replace(/<[^>]+>/g, ''); }
function jsStr(s) { return JSON.stringify(String(s)).replace(/</g, '\\u003c'); }
function parseDefaults(html) {
  const out = {};
  PRODUCTS.forEach(function (p) {
    const d = { name: '', title: '', pill: '', packages: [], rules: [] };
    const cm = html.match(new RegExp('data-open="' + p.hash + '"[^>]*>[\\s\\S]*?<p>([\\s\\S]*?)</p>'));
    if (cm) d.name = unesc(stripTags(cm[1])).trim();
    const s = html.indexOf('<main class="wrap" id="' + p.view + '"');
    const e = s < 0 ? -1 : html.indexOf('</main>', s);
    if (s >= 0 && e > s) {
      const seg = html.slice(s, e);
      let m = seg.match(/<h1>([\s\S]*?)<\/h1>/); if (m) d.title = unesc(stripTags(m[1])).trim();
      m = seg.match(/<span class="pv-pill">(?:<svg[\s\S]*?<\/svg>)?([\s\S]*?)<\/span>/); if (m) d.pill = unesc(m[1]).trim();
      const gm = p.grid && seg.match(new RegExp('<div class="pk-grid" id="' + p.grid + '">([\\s\\S]*?)</div>'));
      if (gm) {
        const re = /<button[^>]*class="pk"[^>]*data-name="([^"]*)"[^>]*data-price="([^"]*)"[^>]*>\s*<span>([\s\S]*?)<\/span>/g; let b;
        while ((b = re.exec(gm[1]))) d.packages.push({ label: unesc(b[3]).trim(), name: unesc(b[1]), price: Number(b[2]) });
      }
      const rm = seg.match(/<ul class="rl">([\s\S]*?)<\/ul>/);
      if (rm) { const re = /<li>([\s\S]*?)<\/li>/g; let b; while ((b = re.exec(rm[1]))) d.rules.push(unesc(stripTags(b[1])).trim()); }
    }
    out[p.key] = d;
  });
  return out;
}
let defCache = { mtime: 0, v: null };
function getDefaults() {
  try {
    const f = path.join(ROOT_DIR, 'FFX.html');
    const st = fs.statSync(f);
    if (!defCache.v || defCache.mtime !== st.mtimeMs) defCache = { mtime: st.mtimeMs, v: parseDefaults(fs.readFileSync(f, 'utf8')) };
    return defCache.v;
  } catch (e) { return {}; }
}

function applyProducts(html) {
  const P = config.prod || {};
  PRODUCTS.forEach(function (p) {
    const c = P[p.key];
    if (!c) return;
    if (c.name) html = html.replace(new RegExp('(data-open="' + p.hash + '"[^>]*>[\\s\\S]*?<p>)[\\s\\S]*?(</p>)'), function (m, a, b) { return a + esc(c.name) + b; });
    const s = html.indexOf('<main class="wrap" id="' + p.view + '"');
    const e = s < 0 ? -1 : html.indexOf('</main>', s);
    if (s < 0 || e < 0) return;
    let seg = html.slice(s, e);
    if (c.title) seg = seg.replace(/(<h1>)[\s\S]*?(<\/h1>)/, function (m, a, b) { return a + esc(c.title) + b; });
    if (c.pill) seg = seg.replace(/(<span class="pv-pill">(?:<svg[\s\S]*?<\/svg>)?)[\s\S]*?(<\/span>)/, function (m, a, b) { return a + esc(c.pill) + b; });
    if (c.packages && p.grid) seg = seg.replace(new RegExp('(<div class="pk-grid" id="' + p.grid + '">)[\\s\\S]*?(</div>)'), function (m, a, b) { return a + '\n' + packagesHtml(c.packages) + '\n      ' + b; });
    if (c.rules) seg = seg.replace(/(<ul class="rl">)[\s\S]*?(<\/ul>)/, function (m, a, b) { return a + '\n' + c.rules.map(function (r) { return '        <li>' + esc(r) + '</li>'; }).join('\n') + '\n      ' + b; });
    html = html.slice(0, s) + seg + html.slice(e);
  });
  return html;
}

function applyTexts(html, inj) {
  const T = config.texts || {};
  if (T.siteName) {
    const v = esc(T.siteName);
    html = html.split('<title>Zamidar TopUp - Free Fire Diamond Top Up Bangladesh</title>').join('<title>' + v + ' - Free Fire Diamond Top Up Bangladesh</title>')
      .split('>Zamidar TopUp<').join('>' + v + '<')
      .split('alt="Zamidar TopUp"').join('alt="' + v + '"')
      .split("(typeof website_name !== 'undefined'").join("(window.__SITE ? window.__SITE : typeof website_name !== 'undefined'");
    inj.push('window.__SITE = ' + jsStr(T.siteName) + ';');
  }
  if (T.pop) {
    html = html.split("(typeof notification_text !== 'undefined'").join("(window.__POP ? window.__POP : typeof notification_text !== 'undefined'");
    inj.push('window.__POP = ' + jsStr(T.pop) + ';');
    html = html.replace(/(<p id="popText">)[\s\S]*?(<\/p>)/, function (m, a, b) { return a + esc(T.pop).split(/\r?\n/).join('<br>') + b; });
  }
  TEXTS.forEach(function (t) {
    if (!T[t.id] || t.id === 'siteName' || t.id === 'pop' || t.id === 'playUrl') return;
    const w = t.wrap || ['>', '<'];
    html = html.split(w[0] + t.def + w[1]).join(w[0] + esc(T[t.id]) + w[1]);
  });
  if (T.hours) html = html.split(TEXTS.filter(function (t) { return t.id === 'hours'; })[0].def).join(esc(T.hours));
  if (T.playUrl) html = html.replace('<a class="play" href="#">', '<a class="play" href="' + esc(T.playUrl) + '" target="_blank" rel="noopener noreferrer">');
  return html;
}

function applySiteConfig(html) {
  const inj = [];

  if (config.banners) {
    const slides = config.banners.map(function (e, i) {
      return '      <div class="slide"><img src="' + esc(bannerSrc(e)) + '" alt="Banner ' + (i + 1) + '" draggable="false" decoding="async"></div>';
    }).join('\n');
    const dots = config.banners.map(function (e, i) { return '<i' + (i === 0 ? ' class="on"' : '') + '></i>'; }).join('');
    html = html.replace(/(<div class="track" id="track">)[\s\S]*?(<\/div>\s*<div class="dots" id="dots">)[\s\S]*?(<\/div>)/, function (m, a, b, c) {
      return a + '\n' + slides + '\n    ' + b + dots + c;
    });
  }

  if (config.quick) {
    const icons = ['tg', 'grp', 'yt'], keys = ['telegram-channel', 'telegram-group', 'youtube-channel'], small = ['Support', 'Group', 'Channel'];
    const items = config.quick.map(function (x, i) {
      return '    <a class="q" href="#" data-link="' + keys[i] + '"><span class="ic"><svg class="f"><use href="#' + icons[i] + '"/></svg></span><span><small>' + small[i] + '</small><b>' + esc(x.label) + '</b></span></a>';
    }).join('\n');
    html = html.replace(/(<div class="quick">)[\s\S]*?(<\/div>)/, function (m, a, b) { return a + '\n' + items + '\n  ' + b; });
    const L = { tgCh: config.quick[0].url, tgGrp: config.quick[1].url, yt: config.quick[2].url };
    if (L.tgCh || L.tgGrp || L.yt) {
      inj.push('window.__LINKS = ' + JSON.stringify(L).replace(/</g, '\\u003c') + ';');
      html = html.split("bindLinks('[data-link=\"telegram-channel\"]', validTgCh);").join("bindLinks('[data-link=\"telegram-channel\"]', (window.__LINKS && window.__LINKS.tgCh) || validTgCh);");
      html = html.split("bindLinks('[data-link=\"telegram-group\"]', validTgGrp);").join("bindLinks('[data-link=\"telegram-group\"]', (window.__LINKS && window.__LINKS.tgGrp) || validTgGrp);");
      html = html.split("bindLinks('[data-link=\"youtube-channel\"]', validYtCh);").join("bindLinks('[data-link=\"youtube-channel\"]', (window.__LINKS && window.__LINKS.yt) || validYtCh);");
    }
  }
  html = applyProducts(html);
  html = applyTexts(html, inj);
  if (inj.length) html = html.replace('window.ACCOUNT_CONFIG = window.ACCOUNT_CONFIG || {};', function (m) { return m + '\n' + inj.join('\n'); });
  return html;
}

function getHomePage(cb) {
  const file = path.join(ROOT_DIR, 'FFX.html');
  fs.stat(file, function (err, st) {
    if (err || !st.isFile()) return cb(null);
    if (renderCache && renderCache.mtime === st.mtimeMs && renderCache.cfgVersion === cfgVersion) return cb(renderCache);
    fs.readFile(file, 'utf8', function (e2, html) {
      if (e2) return cb(null);
      IMG_KEYS.forEach(function (k) {
        const f = imgGet(config, k);
        if (f) html = html.split(IMAGES[k].file).join('/uploads/' + f);
      });
      html = applySiteConfig(html);
      const raw = Buffer.from(html, 'utf8');
      zlib.gzip(raw, function (e3, gz) {
        renderCache = { mtime: st.mtimeMs, cfgVersion: cfgVersion, raw: raw, gz: e3 ? null : gz };
        cb(renderCache);
      });
    });
  });
}

function sendHome(req, res) {
  getHomePage(function (page) {
    if (!page) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404 Not Found');
    }
    const headers = {
      'Content-Type': MIME_TYPES['.html'],
      'Cache-Control': 'no-cache',
      'Access-Control-Allow-Origin': '*',
      'Vary': 'Accept-Encoding'
    };
    const wantsGzip = page.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    if (wantsGzip) headers['Content-Encoding'] = 'gzip';
    res.writeHead(200, headers);
    res.end(wantsGzip ? page.gz : page.raw);
  });
}

const SECRET = crypto.createHash('sha256').update('ffx-admin-secret:' + ADMIN_PASSWORD).digest();

function safeEq(a, b) {
  const A = crypto.createHash('sha256').update(String(a)).digest();
  const B = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(A, B);
}
function sign(exp) { return crypto.createHmac('sha256', SECRET).update(String(exp)).digest('hex'); }
function makeToken() { const exp = Date.now() + SESSION_MS; return { token: exp + '.' + sign(exp), expires: exp }; }
function checkToken(t) {
  if (!ADMIN_PASSWORD || typeof t !== 'string') return false;
  const parts = t.split('.');
  if (parts.length !== 2 || !/^\d+$/.test(parts[0])) return false;
  if (Number(parts[0]) < Date.now()) return false;
  return safeEq(parts[1], sign(parts[0]));
}
function isAuthed(req) {
  const h = req.headers['authorization'] || '';
  return checkToken(h.startsWith('Bearer ') ? h.slice(7).trim() : '');
}


// ===== Google OAuth login (customer) =====
function googleEnv(name){ const v=(process.env[name]||'').trim(); return (v && v!=='FF') ? v : ''; }
const GOOGLE_ID = googleEnv('GOOGLE_ID') || googleEnv('GOOGLE-ID');
const GOOGLE_SECRET = googleEnv('GOOGLE_SECRET') || googleEnv('GOOGLE-SECRET');
const GOOGLE_REDIRECT_URI = (process.env.GOOGLE_REDIRECT_URI || 'https://zamidartopup.com/auth/google/callback').trim();
const USER_SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const USER_SECRET = crypto.createHash('sha256').update('ffx-user-session:' + (GOOGLE_SECRET || ADMIN_PASSWORD || 'dev-only')).digest();
function b64url(buf){ return Buffer.from(buf).toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''); }
function unb64url(str){ return Buffer.from(String(str).replace(/-/g,'+').replace(/_/g,'/'), 'base64'); }
function parseCookies(req){ const out={}; String(req.headers.cookie||'').split(';').forEach(function(part){ const i=part.indexOf('='); if(i>0) out[part.slice(0,i).trim()]=decodeURIComponent(part.slice(i+1).trim()); }); return out; }
function cookieFlags(req, maxAge){ const secure = (req.headers['x-forwarded-proto']==='https') || process.env.NODE_ENV==='production'; return '; Path=/; HttpOnly; SameSite=Lax; Max-Age='+maxAge+(secure?'; Secure':''); }
function signUserSession(user){ const payload=b64url(JSON.stringify({u:user, exp:Date.now()+USER_SESSION_MS})); const sig=b64url(crypto.createHmac('sha256',USER_SECRET).update(payload).digest()); return payload+'.'+sig; }
function currentUser(req){ try{ const t=parseCookies(req).ffx_user||''; const parts=t.split('.'); if(parts.length!==2) return null; const expect=b64url(crypto.createHmac('sha256',USER_SECRET).update(parts[0]).digest()); if(!safeEq(parts[1],expect)) return null; const data=JSON.parse(unb64url(parts[0]).toString('utf8')); if(!data.exp || data.exp<Date.now() || !data.u) return null; return data.u; }catch(e){ return null; } }
function redirect(res, location, extraHeaders){ const h=Object.assign({'Location':location,'Cache-Control':'no-store'}, extraHeaders||{}); res.writeHead(302,h); res.end(); }
function googleNotConfigured(res){ res.writeHead(503,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}); res.end('<meta charset="utf-8"><p>Google লগইন এখনও সেট করা হয়নি।</p><p><a href="/">হোমে ফিরুন</a></p>'); }
async function handleGoogleAuth(req,res,pathname,query){
  if(pathname==='/auth/logout'){ return redirect(res,'/',{'Set-Cookie':'ffx_user='+cookieFlags(req,0)}); }
  if(!GOOGLE_ID || !GOOGLE_SECRET) return googleNotConfigured(res);
  if(pathname==='/auth/google'){
    const state=crypto.randomBytes(24).toString('hex');
    const params=new URLSearchParams({client_id:GOOGLE_ID, redirect_uri:GOOGLE_REDIRECT_URI, response_type:'code', scope:'openid email profile', state:state, prompt:'select_account'});
    return redirect(res,'https://accounts.google.com/o/oauth2/v2/auth?'+params.toString(),{'Set-Cookie':'ffx_oauth_state='+state+cookieFlags(req,600)});
  }
  if(pathname==='/auth/google/callback'){
    const cookies=parseCookies(req);
    const clearState='ffx_oauth_state='+cookieFlags(req,0);
    if(query.get('error') || !query.get('code') || !cookies.ffx_oauth_state || !safeEq(query.get('state')||'', cookies.ffx_oauth_state)){
      return redirect(res,'/#login',{'Set-Cookie':clearState});
    }
    try{
      const tokenRes=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({code:query.get('code'),client_id:GOOGLE_ID,client_secret:GOOGLE_SECRET,redirect_uri:GOOGLE_REDIRECT_URI,grant_type:'authorization_code'})});
      if(!tokenRes.ok) throw new Error('token_exchange_failed');
      const token=await tokenRes.json();
      if(!token.access_token) throw new Error('no_access_token');
      const infoRes=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{'Authorization':'Bearer '+token.access_token}});
      if(!infoRes.ok) throw new Error('userinfo_failed');
      const info=await infoRes.json();
      const user={sub:String(info.sub||''),name:String(info.name||'').slice(0,120),email:String(info.email||'').slice(0,200),picture:String(info.picture||'').slice(0,500)};
      if(!user.sub) throw new Error('no_sub');
      const session=signUserSession(user);
      return redirect(res,'/',{'Set-Cookie':['ffx_user='+encodeURIComponent(session)+cookieFlags(req,Math.floor(USER_SESSION_MS/1000)),clearState]});
    }catch(e){
      return redirect(res,'/#login',{'Set-Cookie':clearState});
    }
  }
  res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'}); res.end('404 Not Found');
}

const LOCK_MS = 15 * 60 * 1000;
const fails = new Map();
let globalFails = { n: 0, first: Date.now() };
function clientIp(req) {
  return ((req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress || 'unknown';
}
function lockedFor(ip) {
  const now = Date.now();
  if (now - globalFails.first > LOCK_MS) globalFails = { n: 0, first: now };
  if (globalFails.n >= 40) return LOCK_MS - (now - globalFails.first);
  const f = fails.get(ip);
  if (!f) return 0;
  if (now - f.first > LOCK_MS) { fails.delete(ip); return 0; }
  return f.n >= 5 ? LOCK_MS - (now - f.first) : 0;
}
function recordFail(ip) {
  const f = fails.get(ip);
  if (!f || Date.now() - f.first > LOCK_MS) fails.set(ip, { n: 1, first: Date.now() });
  else f.n++;
  globalFails.n++;
}
setInterval(function () {
  const now = Date.now();
  fails.forEach(function (v, k) { if (now - v.first > LOCK_MS) fails.delete(k); });
}, 5 * 60 * 1000).unref();

function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function readBody(req, limit) {
  return new Promise(function (resolve, reject) {
    let size = 0; const chunks = [];
    req.on('data', function (c) {
      size += c.length;
      if (size > limit) { reject(new Error('too_large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', function () { resolve(Buffer.concat(chunks).toString('utf8')); });
    req.on('error', reject);
  });
}

async function readJson(req, limit) {
  const txt = await readBody(req, limit || 64 * 1024);
  try { return JSON.parse(txt || '{}'); } catch (e) { throw new Error('bad_json'); }
}

function currentView() {
  const defs = getDefaults();
  const images = {};
  IMG_KEYS.forEach(function (k) {
    const f = imgGet(config, k);
    images[k] = { src: f ? '/uploads/' + f : null, def: '/' + IMAGES[k].file, custom: !!f };
  });
  const P = config.prod || {}, T = config.texts || {};
  return {
    images: images,
    products: PRODUCTS.map(function (p) {
      const c = P[p.key] || {}, d = defs[p.key] || { name: '', title: '', pill: '', packages: [], rules: [] };
      return {
        key: p.key, img: p.img, hasGrid: !!p.grid, hasRules: d.rules.length > 0 || !!c.rules,
        name: c.name || d.name, title: c.title || d.title, pill: c.pill || d.pill,
        packages: c.packages || d.packages, rules: c.rules || d.rules,
        defaults: d, anyCustom: Object.keys(c).length > 0,
        custom: { packages: !!c.packages, rules: !!c.rules }
      };
    }),
    texts: TEXTS.map(function (t) {
      return { id: t.id, label: t.label, def: t.def, value: T[t.id] || t.def, custom: !!T[t.id], multi: !!t.multi, url: !!t.url, max: t.max };
    }),
    banners: bannerList().map(function (e) { return { id: e, src: bannerSrc(e), isDefault: !isUploaded(e) }; }),
    bannersCustom: !!config.banners,
    quick: config.quick || DEFAULT_QUICK,
    quickCustom: !!config.quick,
    maxBanners: MAX_BANNERS,
    storage: { mode: storage.mode, ok: storage.ok, error: storage.error, repo: storage.repo, branch: storage.branch },
    persistent: USE_GH || !!process.env.DATA_DIR
  };
}

function detectImage(buf) {
  if (buf.length > 12 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) return 'png';
  if (buf.length > 3 && buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return 'jpg';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

function removeUpload(name) {
  if (name && SAFE_FILE.test(name)) fs.unlink(path.join(UPLOAD_DIR, name), function () {});
}


// ===== Payment / wallet / orders (manual approval) =====
// Storage: GitHub ffx-data/ledger.json when FFX_G+FFX_REPO configured (persistent),
// otherwise local data/ledger.json (Render free disk is ephemeral - local dev only).
const PAY_NUMBERS = {
  bkash: (process.env.PAY_BKASH || '').trim(),
  nagad: (process.env.PAY_NAGAD || '').trim(),
  rocket: (process.env.PAY_ROCKET || '').trim(),
  upay: (process.env.PAY_UPAY || '').trim()
};
const LEDGER_GH_PATH = GH_DIR + '/ledger.json';
const LEDGER_FILE = path.join(DATA_DIR, 'ledger.json');
let ledger = null; // {payments:[], orders:[], balances:{sub:amount}}
let ledgerLoaded = false;

function emptyLedger() { return { payments: [], orders: [], balances: {} }; }
function normLedger(j) {
  const l = emptyLedger();
  if (j && Array.isArray(j.payments)) l.payments = j.payments;
  if (j && Array.isArray(j.orders)) l.orders = j.orders;
  if (j && j.balances && typeof j.balances === 'object') l.balances = j.balances;
  return l;
}
async function loadLedger() {
  if (ledgerLoaded) return ledger;
  ledger = emptyLedger();
  if (USE_GH && GH_REPO) {
    const r = await gh('GET', contentsUrl(LEDGER_GH_PATH) + '?ref=' + encodeURIComponent(GH_BRANCH));
    if (r.ok) {
      const j = await r.json();
      shas[LEDGER_GH_PATH] = j.sha;
      ledger = normLedger(JSON.parse(Buffer.from(j.content, 'base64').toString('utf8')));
    } else if (r.status !== 404) throw ghErr(r.status);
  } else {
    try { ledger = normLedger(JSON.parse(fs.readFileSync(LEDGER_FILE, 'utf8'))); } catch (e) {}
  }
  ledgerLoaded = true;
  return ledger;
}
async function saveLedger() {
  const buf = Buffer.from(JSON.stringify(ledger, null, 2));
  if (USE_GH && GH_REPO) {
    if (!storage.ok) throw new Error('GitHub সংযোগ হয়নি, একটু পরে চেষ্টা করুন');
    await ghPut(LEDGER_GH_PATH, buf, 'Update payments/orders');
  } else {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = LEDGER_FILE + '.tmp';
    fs.writeFileSync(tmp, buf); fs.renameSync(tmp, LEDGER_FILE);
  }
}
// All ledger mutations run one-at-a-time through the existing enqueue chain,
// and roll back in-memory state if persistence fails.
function mutateLedger(fn) {
  return enqueue(async function () {
    await loadLedger();
    const backup = JSON.stringify(ledger);
    let result;
    try { result = await fn(ledger); } catch (e) { ledger = normLedger(JSON.parse(backup)); throw e; }
    try { await saveLedger(); } catch (e) { ledger = normLedger(JSON.parse(backup)); throw e; }
    return result;
  });
}
function newId(prefix) { return prefix + Date.now().toString(36) + crypto.randomBytes(4).toString('hex'); }
function cleanMethod(m) {
  m = String(m || '').trim().toLowerCase();
  if (['bkash', 'nagad', 'rocket', 'upay'].indexOf(m) === -1) throw new Error('পেমেন্ট মাধ্যম ঠিক নেই (bKash/Nagad/Rocket/Upay)');
  return m;
}
function cleanAmount(a) {
  const n = Number(a);
  if (!Number.isFinite(n) || n <= 0 || n > 100000) throw new Error('টাকার পরিমাণ ঠিক নেই');
  return Math.round(n * 100) / 100;
}
function cleanTrxId(t) {
  t = String(t || '').trim().toUpperCase().replace(/[\s-]/g, '');
  if (!/^[A-Z0-9]{6,20}$/.test(t)) throw new Error('Transaction ID ঠিক নেই');
  return t;
}
function cleanSender(s) {
  s = String(s || '').trim().replace(/[\s-]/g, '');
  if (!/^01[3-9]\d{8}$/.test(s)) throw new Error('পাঠানো নম্বর ঠিক নেই (01XXXXXXXXX)');
  return s;
}
function trxUsed(l, trx) {
  return l.payments.some(function (p) { return p.trxId === trx && p.status !== 'rejected'; }) ||
         l.orders.some(function (o) { return o.trxId === trx && o.status !== 'rejected' && o.status !== 'refunded'; });
}
function balanceOf(l, sub) { return Math.round((Number(l.balances[sub]) || 0) * 100) / 100; }
// Wrong Player ID / confirmed delivery failure: order money goes back to the
// customer's website wallet (whatever they paid with) with a Bangla note in
// My Orders. Call ONLY inside mutateLedger. Guards:
//  - only 'approved' orders (money received, not delivered yet):
//    Pending (no money), completed/delivered, already rejected/refunded: no.
//  - any delivery item already completed: no full refund (partial delivery
//    is handled by admin manually, never money + diamonds both).
//  - refundedToWallet flag: credited exactly once, double refund impossible.
const WRONG_UID_NOTE = 'আপনি ভুল প্লেয়ার আইডি দিয়ে অর্ডার করেছেন, সঠিক আইডি দিয়ে আবার অর্ডার করুন। আপনার অর্ডারকৃত টাকা ওয়েবসাইটের ওয়ালেটে যোগ করে দেওয়া হয়েছে।';
function refundOrderToWallet(l, o, reason) {
  if (!o || o.status !== 'approved') return false;
  if (Array.isArray(o.deliveryItems) && o.deliveryItems.some(function (d) { return d && d.status === 'completed'; })) return false;
  const amount = Math.round((Number(o.price) || 0) * 100) / 100;
  if (!(amount > 0)) return false;
  const now = new Date().toISOString();
  if (!o.refundedToWallet) {
    l.balances[o.userSub] = balanceOf(l, o.userSub) + amount;
    o.refundedToWallet = true;
    o.refundAmount = amount;
    o.refundedAt = now;
  }
  o.status = 'refunded';
  o.deliveryStatus = 'refunded_to_wallet';
  o.deliveryError = '';
  o.refundReason = reason || 'wrong_uid';
  // Telegram customers may have no website (Google) wallet: their refund
  // balance is kept under 'tg:<chatId>' and can be spent on the next bot
  // order, so the money is never lost. Admin sees it on the order.
  o.customerNote = o.telegramChatId
    ? 'আপনি ভুল প্লেয়ার আইডি দিয়ে অর্ডার করেছেন, সঠিক আইডি দিয়ে আবার অর্ডার করুন। আপনার অর্ডারকৃত টাকা Telegram বটের ওয়ালেট ব্যালেন্সে যোগ করে দেওয়া হয়েছে — বটে পরের অর্ডারে ওই ব্যালেন্স দিয়ে পেমেন্ট করতে পারবেন।'
    : WRONG_UID_NOTE;
  o.refundWalletBalance = balanceOf(l, o.userSub);
  o.updatedAt = now;
  return true;
}
function findPackage(productKey, packageName) {
  const defs = getDefaults();
  const keys = productKey ? [productKey] : PRODUCTS.map(function (p) { return p.key; });
  for (const k of keys) {
    const c = (config.prod && config.prod[k]) || {};
    const list = c.packages || (defs[k] && defs[k].packages) || [];
    const hit = list.find(function (p) { return p.name === packageName || p.label === packageName; });
    if (hit) return { productKey: k, name: hit.name, label: hit.label, price: SELL_PRICES[hit.name] || Number(hit.price) };
  }
  return null;
}
function publicPayment(p) { return p; }

// ===== AroraShop Reseller API (auto delivery) =====
// Key lives only in Render env ARORA_API_KEY. Never log it, never send it to browser.
// Prices USD (checked 2026-12-31). Package ids are resolved live from
// GET /products/9 by name, so an id change on Arora's side does not break us.
const ARORA_API_KEY = (process.env.ARORA_API_KEY || '').trim();
const ARORA_API_BASE = (process.env.ARORA_API_BASE || 'https://reseller.arorashop.com/api/v1').replace(/\/$/, '');
const ARORA_PRODUCT_ID = String(process.env.ARORA_PRODUCT_ID || '9');
// PUBG product id on Arora is not known yet: leave env empty and the server
// finds "PUBG Mobile (Auto)" by searching the product list at delivery time.
const ARORA_PUBG_PRODUCT_ID = String(process.env.ARORA_PUBG_PRODUCT_ID || '');
// Canonical BDT sell prices. These win over any old admin-saved package prices.
const SELL_PRICES = {
  '25 Diamond': 22, '50 Diamond': 40, '115 Diamond': 79, '240 Diamond': 158,
  '355 Diamond': 237, '480 Diamond': 315, '610 Diamond': 400, '850 Diamond': 555,
  '1240 Diamond': 800, '2530 Diamond': 1590, '5060 Diamond': 3180, '10120 Diamond': 6360,
  'WEEKLY': 158, '2X WEEKLY': 316, '3X WEEKLY': 474,
  'MONTHLY': 790, '2X MONTHLY': 1580, '1X WEEKLY+1X MONTHLY': 948, '3X WEEKLY+1X MONTHLY': 1264,
  '1X Weekly Lite': 45, '2X Weekly Lite': 90, '3X Weekly Lite': 135, '5X Weekly Lite': 225,
  'Level Up Package - Level 6': 45, 'Level Up Package - Level 10': 78,
  'Level Up Package - Level 15': 78, 'Level Up Package - Level 20': 78,
  'Level Up Package - Level 25': 78, 'Level Up Package - Level 30': 110,
  'Full Level Up (1270 Diamond)': 467,
  // PUBG Mobile UC (sell prices agreed 2027-01-01, hisab.md)
  'PUBG 60 UC': 124, 'PUBG 325 UC': 620, 'PUBG 660 UC': 1240,
  'PUBG 1800 UC': 3100, 'PUBG 3850 UC': 6180, 'PUBG 8100 UC': 12490
};
// Site package -> Arora packs to order. usd = expected unit price (price-rise guard).
function aroraPack(name, usd, qty, productId) { return { aroraName: name, usd: usd, quantity: qty || 1, productId: productId || '' }; }
function pubgPack(name, usd) { return aroraPack(name, usd, 1, ARORA_PUBG_PRODUCT_ID || 'pubg-auto'); }
const ARORA_MAP = {
  '25 Diamond': [aroraPack('25 Diamonds', 0.1576)],
  '50 Diamond': [aroraPack('50 Diamonds', 0.2710)],
  '115 Diamond': [aroraPack('115 Diamonds', 0.5903)],
  '240 Diamond': [aroraPack('240 Diamonds', 1.1745)],
  '355 Diamond': [aroraPack('240 Diamonds', 1.1745), aroraPack('115 Diamonds', 0.5903)],
  '480 Diamond': [aroraPack('480 Diamonds', 2.3489)],
  '610 Diamond': [aroraPack('610 Diamonds', 2.9670)],
  '850 Diamond': [aroraPack('850 Diamonds', 4.1415)],
  '1240 Diamond': [aroraPack('1240 Diamonds', 5.9340)],
  '2530 Diamond': [aroraPack('2530 Diamonds', 11.9092)],
  '5060 Diamond': [aroraPack('2530 Diamonds', 11.9092, 2)],
  '10120 Diamond': [aroraPack('2530 Diamonds', 11.9092, 4)],
  'WEEKLY': [aroraPack('Weekly', 1.1848)],
  '2X WEEKLY': [aroraPack('Weekly', 1.1848, 2)],
  '3X WEEKLY': [aroraPack('Weekly', 1.1848, 3)],
  'MONTHLY': [aroraPack('Monthly', 5.8619)],
  '2X MONTHLY': [aroraPack('Monthly', 5.8619, 2)],
  '1X WEEKLY+1X MONTHLY': [aroraPack('Weekly', 1.1848), aroraPack('Monthly', 5.8619)],
  '3X WEEKLY+1X MONTHLY': [aroraPack('Weekly', 1.1848, 3), aroraPack('Monthly', 5.8619)],
  '1X Weekly Lite': [aroraPack('Weekly Lite', 0.3297)],
  '2X Weekly Lite': [aroraPack('Weekly Lite', 0.3297, 2)],
  '3X Weekly Lite': [aroraPack('Weekly Lite', 0.3297, 3)],
  '5X Weekly Lite': [aroraPack('Weekly Lite', 0.3297, 5)],
  'Level Up Package - Level 6': [aroraPack('Level Up 6', 0.3194)],
  'Level Up Package - Level 10': [aroraPack('Level Up 10', 0.5667)],
  'Level Up Package - Level 15': [aroraPack('Level Up 15', 0.5667)],
  'Level Up Package - Level 20': [aroraPack('Level Up 20', 0.5667)],
  'Level Up Package - Level 25': [aroraPack('Level Up 25', 0.5667)],
  'Level Up Package - Level 30': [aroraPack('Level Up 30', 0.8036)],
  'Full Level Up (1270 Diamond)': [
    aroraPack('Level Up 6', 0.3194), aroraPack('Level Up 10', 0.5667),
    aroraPack('Level Up 15', 0.5667), aroraPack('Level Up 20', 0.5667),
    aroraPack('Level Up 25', 0.5667), aroraPack('Level Up 30', 0.8036)
  ],
  // PUBG Mobile UC: Arora buy prices USD checked 2027-01-01 (hisab.md).
  // Only Player ID is needed for delivery (PUBG Mobile Global).
  'PUBG 60 UC': [pubgPack('60 UC', 0.9073)],
  'PUBG 325 UC': [pubgPack('325 UC', 4.5525)],
  'PUBG 660 UC': [pubgPack('660 UC', 9.0948)],
  'PUBG 1800 UC': [pubgPack('1800 UC', 22.7214)],
  'PUBG 3850 UC': [pubgPack('3850 UC', 45.2428)],
  'PUBG 8100 UC': [pubgPack('8100 UC', 91.3349)]
};
const STOCK_OUT_KEYS = ['ff', 'in']; // FF Likes + Indonesia: visible, Stock Out, not orderable
// PUBG big packs: listed + visible with Stock Out, not orderable (low capital).
const STOCK_OUT_PACKAGES = new Set(['PUBG 1800 UC', 'PUBG 3850 UC', 'PUBG 8100 UC']);
function isStockOut(pkg) {
  return STOCK_OUT_KEYS.indexOf(pkg.productKey) !== -1 || STOCK_OUT_PACKAGES.has(pkg.name) || !ARORA_MAP[pkg.name];
}

// ===== Telegram bot orders =====
// Bot orders are normal site orders (same ledger, same admin page, same
// RupantorPay payment, same Arora delivery). The only extras: source,
// telegramChatId/telegramName on the order, and a wallet keyed
// 'tg:<chatId>' for refunds (spendable on the next bot order).
// Token lives only in Render env TELEGRAM_BOT_TOKEN. Never log it.
const TELEGRAM_API_BASE = (process.env.TELEGRAM_API_BASE || 'https://api.telegram.org').replace(/\/$/, '');
// Webhook secret derived from the bot token (never stored/logged separately):
// Telegram echoes it in X-Telegram-Bot-Api-Secret-Token, so forged updates
// cannot create orders or spend a customer's bot wallet balance.
function telegramWebhookSecret() {
  const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  return token ? crypto.createHash('sha256').update('zamidar-tg-webhook:' + token).digest('hex').slice(0, 64) : '';
}
const TG_CATEGORIES = [
  { key: 'uid',  label: '💎 UID ডায়মন্ড', productKey: 'uid',
    packages: ['25 Diamond', '50 Diamond', '115 Diamond', '240 Diamond', '355 Diamond', '480 Diamond', '610 Diamond', '850 Diamond', '1240 Diamond', '2530 Diamond', '5060 Diamond', '10120 Diamond'] },
  { key: 'wm',   label: '📅 Weekly / Monthly', productKey: 'wm',
    packages: ['WEEKLY', '2X WEEKLY', '3X WEEKLY', 'MONTHLY', '2X MONTHLY', '1X WEEKLY+1X MONTHLY', '3X WEEKLY+1X MONTHLY'] },
  { key: 'wl',   label: '⚡ Weekly Lite', productKey: 'wl',
    packages: ['1X Weekly Lite', '2X Weekly Lite', '3X Weekly Lite', '5X Weekly Lite'] },
  { key: 'pubg', label: '🎯 PUBG Mobile UC', productKey: 'pubg',
    packages: ['PUBG 60 UC', 'PUBG 325 UC', 'PUBG 660 UC', 'PUBG 1800 UC', 'PUBG 3850 UC', 'PUBG 8100 UC'] }
];
function tgCategory(key) { return TG_CATEGORIES.find(function (c) { return c.key === key; }) || null; }
function tgPackages(cat) {
  // Real sell prices only; Stock Out packages are never offered in the bot.
  return cat.packages.map(function (name) {
    const hit = findPackage(cat.productKey, name);
    const pkg = hit || { productKey: cat.productKey, name: name, label: name, price: SELL_PRICES[name] || 0 };
    pkg.price = SELL_PRICES[name] || pkg.price;
    return pkg;
  }).filter(function (pkg) { return pkg.price > 0 && !isStockOut(pkg); });
}
function tgPkgLabel(pkg) {
  const short = String(pkg.name).replace(/^PUBG /, '');
  return short + ' — ' + pkg.price + '৳';
}
async function tgApi(method, payload) {
  const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!token) return false;
  try {
    const r = await fetch(TELEGRAM_API_BASE + '/bot' + token + '/' + method, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000)
    });
    return r.ok;
  } catch (e) { return false; }
}
function tgSend(chatId, text, keyboard) {
  const payload = { chat_id: chatId, text: text };
  if (keyboard) payload.reply_markup = { inline_keyboard: keyboard };
  return tgApi('sendMessage', payload);
}
function tgHomeKeyboard() {
  return [
    [{ text: '🛒 অর্ডার করুন', callback_data: 'order:start' }],
    [{ text: '🔍 UID চেক করুন', callback_data: 'uidcheck:start' }],
    [{ text: '💰 আমার ব্যালেন্স', callback_data: 'order:balance' }],
    [{ text: '🌐 ওয়েবসাইটে অর্ডার করুন', url: 'https://zamidartopup.com' }],
    [{ text: '📱 অ্যাপ ডাউনলোড', url: 'https://zamidartopup.com/ZamidarTopUp.apk' }],
    [{ text: '💬 সাপোর্ট', url: 'https://t.me/aloktopup2' }]
  ];
}
const TG_PRICES = '💎 Zamidar TopUp প্রাইস লিস্ট\n\nUID TopUp BD:\n25💎 — 22৳\n50💎 — 40৳\n115💎 — 79৳\n240💎 — 158৳\n610💎 — 400৳\n1240💎 — 800৳\n\nWeekly — 158৳\nMonthly — 790৳\nWeekly Lite — 45৳\n\nPUBG Mobile UC:\n60 UC — 124৳\n325 UC — 620৳\n660 UC — 1240৳\n\nবটেই অর্ডার করতে নিচের বাটনে চাপ দিন 👇\nFree Fire UID-র নাম চেক করতেও নিচে বাটন আছে 🔍';

// One in-progress bot order per chat. Memory only: a server restart just
// means the customer taps "অর্ডার করুন" again; placed orders are in the
// ledger and are never affected.
const tgSessions = new Map();
const TG_SESSION_MS = 30 * 60 * 1000;
function tgSession(chatId) {
  const s = tgSessions.get(String(chatId));
  if (!s) return null;
  if (Date.now() - s.at > TG_SESSION_MS) { tgSessions.delete(String(chatId)); return null; }
  return s;
}
setInterval(function () {
  const now = Date.now();
  tgSessions.forEach(function (s, k) { if (now - s.at > TG_SESSION_MS) tgSessions.delete(k); });
}, 10 * 60 * 1000).unref();

// ===== Telegram bot UID checker =====
// Same player-name API the website uses (FFX.html). Read-only: checking
// never creates an order and never blocks one — if the API is slow or
// down the customer can still order, they just get no name preview.
const UID_CHECK_API_URL = (process.env.UID_CHECK_API_URL ||
  'https://auraffxserverinfocheckerapi.onrender.com/api/player?uid=').trim();
// Fallback detail source (no key) and name-only source. The main API is
// on a free Render dyno: cold start can take over 30s, which is why the
// bot used to fail twice in a row. Its own docs recommend a 70s timeout
// and a /health wake-up call, so we do both, in parallel with fallbacks.
const UID_PROFILE_API_URL = (process.env.UID_PROFILE_API_URL ||
  'https://freefireinfo-zy9l.onrender.com/api/v1/player-profile?server=BD&uid=').trim();
const UID_NICKNAME_API_URL = (process.env.UID_NICKNAME_API_URL ||
  'http://trueid.jestore.web.id:1000/api/ff/nickname/').trim();
const UID_CHECK_TIMEOUT_MS = Math.max(5000,
  Math.min(90000, Number(process.env.UID_CHECK_TIMEOUT_MS) || 70000));
function tgCleanUidValue(v) {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) v = v.join(', ');
  const s = String(v).trim();
  return (s === '' || s === 'None' || s === 'null' || s === 'Unknown' || s === '[]') ? '' : s;
}
function uidField(fields, label, value, max) {
  const v = tgCleanUidValue(value).slice(0, max || 120);
  if (v) fields.push([label, v]);
}
function uidDate(v) {
  const s = tgCleanUidValue(v);
  if (!s) return '';
  if (/^\d{10}$/.test(s)) {
    const d = new Date(Number(s) * 1000);
    if (!isNaN(d)) return d.toISOString().slice(0, 10);
  }
  return s.slice(0, 30);
}
function uidResult(name, fields, raw, source) {
  name = tgCleanUidValue(name).slice(0, 80);
  if (!name) return { status: 'notfound', source: source };
  const get = function (label) {
    const hit = fields.filter(function (f) { return f[0] === label; })[0];
    return hit ? hit[1] : '';
  };
  return { status: 'ok', name: name, level: get('লেভেল'), region: get('রিজিয়ন'),
           fields: fields, raw: raw || null, source: source, score: fields.length };
}
function normalizeDevYasin(d) {
  if (!d || typeof d !== 'object') return { status: 'error', source: 'details' };
  const p = d.player || {};
  const f = function (k) { return d[k] !== undefined && d[k] !== null ? d[k] : p[k]; };
  const gu = d.guild || p.guild || {}, br = d.battle_royale || p.battle_royale || {},
        cs = d.clash_squad || p.clash_squad || {};
  const fields = [];
  uidField(fields, 'লেভেল', f('level'));
  uidField(fields, 'রিজিয়ন', f('region_name') || f('region'));
  uidField(fields, 'লাইক', f('likes'));
  uidField(fields, 'EXP', f('exp'));
  uidField(fields, 'প্রাইম লেভেল', f('prime_level'));
  uidField(fields, 'ক্রেডিট স্কোর', f('credit_score'));
  uidField(fields, 'অনার স্কোর', f('honor_score'));
  uidField(fields, 'BR র‍্যাঙ্ক', [br.tier, br.points ? br.points + ' পয়েন্ট' : ''].filter(Boolean).join(' — '));
  uidField(fields, 'BR সর্বোচ্চ র‍্যাঙ্ক', br.max_rank);
  uidField(fields, 'CS র‍্যাঙ্ক', [cs.tier, cs.points ? cs.points + ' পয়েন্ট' : ''].filter(Boolean).join(' — '));
  uidField(fields, 'CS সর্বোচ্চ র‍্যাঙ্ক', cs.max_rank);
  uidField(fields, 'গিল্ড', gu.name);
  uidField(fields, 'গিল্ড লেভেল', gu.level);
  uidField(fields, 'গিল্ড মেম্বার', gu.member_count ? gu.member_count + (gu.capacity ? ' / ' + gu.capacity : '') : '');
  uidField(fields, 'গিল্ড লিডার', gu.leader_name);
  uidField(fields, 'অ্যাকাউন্ট খোলা', uidDate(f('created_at')));
  uidField(fields, 'শেষ লগইন', uidDate(f('last_login')));
  uidField(fields, 'সিজন', f('season_id'));
  uidField(fields, 'পছন্দের মোড', f('mode_prefer'));
  uidField(fields, 'ভাষা', f('language'));
  uidField(fields, 'পেট', f('pet_name'));
  uidField(fields, 'পেট লেভেল', f('pet_level'));
  uidField(fields, 'বায়ো', String(f('signature') || f('bio') || '').replace(/\[[0-9A-Fa-f]{6,8}\]/g, ''), 200);
  return uidResult(f('name') || f('nickname') || (d.raw && d.raw.name), fields, d, 'details');
}
function normalizePrince(d) {
  if (!d || typeof d !== 'object') return { status: 'error', source: 'profile' };
  const b = d.basicinfo || d.basicInfo || {}, gu = d.clanbasicinfo || d.clanBasicInfo || {},
        cap = d.captainbasicinfo || d.captainBasicInfo || {}, so = d.socialinfo || d.socialInfo || {},
        cr = d.creditscoreinfo || d.creditScoreInfo || {}, pet = d.petinfo || d.petInfo || {};
  const fields = [];
  uidField(fields, 'লেভেল', b.level);
  uidField(fields, 'রিজিয়ন', b.region);
  uidField(fields, 'লাইক', b.liked);
  uidField(fields, 'EXP', b.exp);
  uidField(fields, 'BR পয়েন্ট', b.rankingpoints);
  uidField(fields, 'CS পয়েন্ট', b.csrankingpoints);
  uidField(fields, 'ব্যাজ', b.badgecnt);
  uidField(fields, 'গিল্ড', gu.clanname);
  uidField(fields, 'গিল্ড লেভেল', gu.clanlevel);
  uidField(fields, 'গিল্ড মেম্বার', gu.membernum ? gu.membernum + (gu.capacity ? ' / ' + gu.capacity : '') : '');
  uidField(fields, 'গিল্ড লিডার', cap.nickname);
  uidField(fields, 'অ্যাকাউন্ট খোলা', uidDate(b.createat));
  uidField(fields, 'শেষ লগইন', uidDate(b.lastloginat));
  uidField(fields, 'সিজন', b.seasonid);
  uidField(fields, 'ভার্সন', b.releaseversion);
  uidField(fields, 'ক্রেডিট স্কোর', cr.creditscore);
  uidField(fields, 'পেট লেভেল', pet.level);
  uidField(fields, 'ভাষা', String(so.language || '').replace(/^LANGUAGE/, ''));
  uidField(fields, 'বায়ো', so.signature, 200);
  return uidResult(b.nickname, fields, null, 'profile');
}
function normalizeTrueId(d) {
  if (!d || typeof d !== 'object') return { status: 'error', source: 'nickname' };
  const fields = [];
  uidField(fields, 'রিজিয়ন', d.country || d.region);
  uidField(fields, 'লেভেল', d.level);
  return uidResult(d.nickname || (d.data && d.data.nickname), fields, null, 'nickname');
}
async function uidFetchJson(url, timeoutMs) {
  const started = Date.now();
  try {
    const r = await fetch(url, {
      headers: { 'Accept': 'application/json' },
      signal: AbortSignal.timeout(timeoutMs)
    });
    let d = null;
    try { d = await r.json(); } catch (e) {}
    return { http: r.status, ok: r.ok, data: d, ms: Date.now() - started };
  } catch (e) {
    return { http: 0, ok: false, data: null, ms: Date.now() - started };
  }
}
async function uidSource(url, timeoutMs, normalize, source) {
  if (!url) return { status: 'error', source: source };
  let r = await uidFetchJson(url, timeoutMs);
  // Fast failure usually means the free server is still waking: wait, retry once.
  if (!r.ok && r.http !== 404 && r.ms < 10000) {
    await new Promise(function (res) { setTimeout(res, 3000); });
    r = await uidFetchJson(url, timeoutMs);
  }
  if (r.http === 404) return { status: 'notfound', source: source };
  if (!r.ok || !r.data) return { status: 'error', source: source };
  return normalize(r.data);
}
// Wake the free details server while the customer is still typing.
function tgWakeUidApi() {
  try {
    const origin = new URL(UID_CHECK_API_URL).origin;
    fetch(origin + '/health', { signal: AbortSignal.timeout(65000) }).catch(function () {});
  } catch (e) {}
}
const uidCheckRate = new Map();
const uidCheckCache = new Map();   // uid -> {at, result} (success only)
const uidCheckInflight = new Map();
// Returns { status:'ok', name, level, region, fields, raw } |
// { status:'notfound' } | { status:'error' }. Never throws, never orders.
async function tgCheckUid(uid) {
  const hit = uidCheckCache.get(uid);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.result;
  if (uidCheckInflight.has(uid)) return uidCheckInflight.get(uid);
  const job = (async function () {
    const jobs = [
      uidSource(UID_CHECK_API_URL + encodeURIComponent(uid), UID_CHECK_TIMEOUT_MS, normalizeDevYasin, 'details'),
      uidSource(UID_PROFILE_API_URL + encodeURIComponent(uid), 45000, normalizePrince, 'profile'),
      uidSource(UID_NICKNAME_API_URL + encodeURIComponent(uid), 20000, normalizeTrueId, 'nickname')
    ];
    const pending = new Map(jobs.map(function (j, i) { return [i, j.then(function (r) { return { i: i, r: r }; })]; }));
    const results = [];
    let best = null, firstOkAt = 0;
    while (pending.size) {
      let waitMs = null;
      if (best) waitMs = Math.max(0, 8000 - (Date.now() - firstOkAt));
      const racers = Array.from(pending.values());
      if (waitMs !== null) racers.push(new Promise(function (res) { setTimeout(function () { res(null); }, waitMs); }));
      const got = await Promise.race(racers);
      if (!got) break; // grace over: answer with the best we have
      pending.delete(got.i);
      results.push(got.r);
      if (got.r.status === 'ok') {
        if (!best) firstOkAt = Date.now();
        if (!best || got.r.score > best.score) best = got.r;
        if (best.score >= 8) break;
      }
    }
    if (best) {
      uidCheckCache.set(uid, { at: Date.now(), result: best });
      return best;
    }
    // Only call it "not found" when every source that answered said so
    // and none merely failed — a sleeping server must not look like a
    // wrong UID.
    const allNotFound = results.length === jobs.length &&
      results.every(function (r) { return r.status === 'notfound'; });
    return { status: allNotFound ? 'notfound' : 'error' };
  })();
  uidCheckInflight.set(uid, job);
  try { return await job; } finally { uidCheckInflight.delete(uid); }
}
function tgUidResultText(uid, res) {
  let text = '✅ আইডির ডিটেইলস\n\nPlayer ID: ' + uid + '\nনাম: ' + res.name;
  (res.fields || []).forEach(function (f) { text += '\n' + f[0] + ': ' + f[1]; });
  return text.slice(0, 3500);
}
// Standalone check (from /start): typing another UID checks again.
async function tgAskUidCheck(chatId) {
  tgWakeUidApi();
  tgSessions.set(String(chatId), { step: 'uidcheck', at: Date.now() });
  await tgSend(chatId,
    '🔍 UID চেক করুন\n\nআপনার Free Fire Player ID (UID) লিখে পাঠান, নাম দেখিয়ে দেবো।',
    [[{ text: '🛒 অর্ডার করুন', callback_data: 'order:start' }],
     [{ text: '❌ বাতিল', callback_data: 'uidcheck:cancel' }]]);
}
// Check inside an order, before the UID is used for it. The chosen
// package stays in the session; nothing is ordered by checking.
async function tgAskOrderUidCheck(chatId, s) {
  tgWakeUidApi();
  s.step = 'uidcheck_order'; s.at = Date.now();
  await tgSend(chatId,
    '🔍 আগে UID চেক করুন\n\nপ্যাকেজ: ' + s.pkg.name + ' — ' + s.pkg.price + '৳' +
    '\n\nযে Player ID-তে ডেলিভারি নেবেন সেটা লিখে পাঠান, নাম মিলিয়ে দেখুন। নাম ঠিক থাকলে ওই UID দিয়েই অর্ডার করতে পারবেন।',
    [[{ text: '⬅️ UID লেখার ধাপে ফিরি', callback_data: 'order:changeuid' }],
     [{ text: '❌ বাতিল', callback_data: 'order:cancel' }]]);
}
// Run one check for a typed UID. mode: 'standalone' | 'order'.
// A second UID typed while a check is running is not queued, and a
// result is dropped if the customer cancelled / moved on meanwhile.
async function tgRunUidCheck(chatId, s, uid, mode) {
  if (s.checking) {
    return tgSend(chatId, '⏳ আগের UID-টা চেক করা হচ্ছে, একটু অপেক্ষা করুন।');
  }
  s.checking = true; s.at = Date.now();
  await tgSend(chatId, '🔍 UID চেক করা হচ্ছে, একটু অপেক্ষা করুন। প্রথমবার একটু বেশি সময় লাগতে পারে...');
  const res = await tgCheckUid(uid);
  s.checking = false;
  if (tgSessions.get(String(chatId)) !== s) return; // cancelled / replaced
  s.at = Date.now();
  if (mode === 'order') {
    if (res.status === 'ok') {
      s.checkedUid = uid; s.checkedName = res.name;
      return tgSend(chatId,
        tgUidResultText(uid, res) + '\n\nনাম ঠিক থাকলে এই UID দিয়েই অর্ডার করুন। অন্য UID দেখতে চাইলে সেটা লিখে পাঠান।',
        [[{ text: '✅ এই UID দিয়ে অর্ডার করুন', callback_data: 'order:usecheckeduid' }],
         [{ text: '⬅️ UID লেখার ধাপে ফিরি', callback_data: 'order:changeuid' }],
         [{ text: '❌ বাতিল', callback_data: 'order:cancel' }]]);
    }
    const why = res.status === 'notfound'
      ? '❌ এই UID-তে কোনো প্লেয়ার পাওয়া যায়নি। UID-টা ভুল হতে পারে, মিলিয়ে আবার লিখুন।'
      : '⚠️ এখন নাম চেক করা যাচ্ছে না। একটু পরে আবার UID-টা লিখে চেষ্টা করুন, অথবা চেক ছাড়াই অর্ডার চালিয়ে যান।';
    return tgSend(chatId, why + '\n\nকোনো অর্ডার তৈরি হয়নি।',
      [[{ text: '⬅️ UID লেখার ধাপে ফিরি', callback_data: 'order:changeuid' }],
       [{ text: '❌ বাতিল', callback_data: 'order:cancel' }]]);
  }
  if (res.status === 'ok') {
    return tgSend(chatId,
      tgUidResultText(uid, res) + '\n\nআরেকটা UID চেক করতে সেটা লিখে পাঠান।',
      [[{ text: '🛒 অর্ডার করুন', callback_data: 'order:start' }],
       [{ text: '🔍 আরেকটা UID চেক করুন', callback_data: 'uidcheck:start' }]]);
  }
  const why = res.status === 'notfound'
    ? '❌ এই UID-তে কোনো প্লেয়ার পাওয়া যায়নি। UID-টা ভুল হতে পারে, মিলিয়ে আবার লিখুন।'
    : '⚠️ এখন নাম চেক করা যাচ্ছে না। একটু পরে আবার UID-টা লিখে চেষ্টা করুন।';
  return tgSend(chatId, why,
    [[{ text: '🛒 অর্ডার করুন', callback_data: 'order:start' }],
     [{ text: '❌ বাতিল', callback_data: 'uidcheck:cancel' }]]);
}
// Check the UID already typed on the confirm step. Failure never
// blocks the order; the customer goes back to the same confirm page.
async function tgCheckConfirmUid(chatId, s) {
  if (s.checking) return tgSend(chatId, '⏳ UID চেক করা হচ্ছে, একটু অপেক্ষা করুন।');
  s.checking = true; s.at = Date.now();
  await tgSend(chatId, '🔍 UID চেক করা হচ্ছে, একটু অপেক্ষা করুন। প্রথমবার একটু বেশি সময় লাগতে পারে...');
  const uid = s.uid;
  const res = await tgCheckUid(uid);
  s.checking = false;
  if (tgSessions.get(String(chatId)) !== s || s.step !== 'confirm' || s.uid !== uid) return;
  s.at = Date.now();
  const rows = [[{ text: '⬅️ অর্ডারে ফিরি', callback_data: 'order:backconfirm' }],
                [{ text: '✏️ Player ID বদলাই', callback_data: 'order:changeuid' }],
                [{ text: '❌ বাতিল', callback_data: 'order:cancel' }]];
  if (res.status === 'ok') {
    s.playerName = res.name;
    return tgSend(chatId,
      tgUidResultText(uid, res) + '\n\nনাম ঠিক থাকলে অর্ডারে ফিরে নিশ্চিত করুন।', rows);
  }
  if (res.status === 'notfound') s.playerName = '';
  const why = res.status === 'notfound'
    ? '❌ এই UID-তে কোনো প্লেয়ার পাওয়া যায়নি। UID-টা ভুল হতে পারে — অর্ডারের আগে মিলিয়ে নিন।'
    : '⚠️ এখন নাম চেক করা যাচ্ছে না। চেক ছাড়াই অর্ডার চালিয়ে যেতে পারবেন, তবে UID-টা নিজে মিলিয়ে নিন।';
  return tgSend(chatId, why, rows);
}

// Tell the bot customer about their order exactly once per stage
// (approved / completed / refunded). The flag is claimed in the ledger
// before sending and cleared if the send fails, so a retry can resend
// but a duplicate webhook/delivery can never double-message.
async function notifyTelegramOrder(orderId, kind) {
  try {
    const flag = kind === 'completed' ? 'tgNotifiedCompletedAt'
      : kind === 'refunded' ? 'tgNotifiedRefundedAt' : 'tgNotifiedApprovedAt';
    const claimed = await mutateLedger(function (l) {
      const o = l.orders.find(function (x) { return x.id === orderId; });
      if (!o || !o.telegramChatId || o[flag]) return null;
      if (kind === 'completed' && o.status !== 'completed' && o.status !== 'delivered') return null;
      if (kind === 'refunded' && o.status !== 'refunded') return null;
      if (kind === 'approved' && o.status === 'pending') return null; // Pending = no money, no message
      o[flag] = new Date().toISOString();
      return { chatId: o.telegramChatId, pkg: o.packageLabel || o.packageName, price: o.price, uid: o.uid,
               refundAmount: o.refundAmount || o.price, balance: balanceOf(l, o.userSub) };
    });
    if (!claimed) return false;
    let text;
    if (kind === 'completed') {
      text = '✅ অর্ডার সম্পন্ন!\n\n' + claimed.pkg + ' — ' + claimed.price + '৳\nPlayer ID: ' + claimed.uid +
        '\n\nডেলিভারি হয়ে গেছে। Zamidar TopUp-এর সাথে থাকার জন্য ধন্যবাদ 💎';
    } else if (kind === 'refunded') {
      text = '⚠️ অর্ডার ডেলিভারি হয়নি\n\n' + claimed.pkg + ' — ' + claimed.price + '৳\nPlayer ID: ' + claimed.uid +
        '\n\nভুল প্লেয়ার আইডির কারণে ডেলিভারি হয়নি। আপনার ' + claimed.refundAmount + '৳ বটের ওয়ালেট ব্যালেন্সে যোগ করে দেওয়া হয়েছে' +
        ' (এখন ব্যালেন্স: ' + claimed.balance + '৳)। সঠিক আইডি দিয়ে আবার অর্ডার করুন, ওই ব্যালেন্স দিয়েই পেমেন্ট করতে পারবেন। টাকা হারায়নি।';
    } else {
      text = '💳 টাকা পেয়েছি!\n\n' + claimed.pkg + ' — ' + claimed.price + '৳\nPlayer ID: ' + claimed.uid +
        '\n\nডেলিভারি চলছে, শেষ হলেই এখানে জানিয়ে দেবো।';
    }
    const ok = await tgSend(claimed.chatId, text, tgHomeKeyboard());
    if (!ok) {
      await mutateLedger(function (l) {
        const o = l.orders.find(function (x) { return x.id === orderId; });
        if (o) delete o[flag];
      }).catch(function () {});
    }
    return ok;
  } catch (e) { return false; }
}

async function tgShowCategories(chatId) {
  tgSessions.set(String(chatId), { step: 'category', at: Date.now() });
  const rows = TG_CATEGORIES.map(function (c) { return [{ text: c.label, callback_data: 'order:cat:' + c.key }]; });
  rows.push([{ text: '❌ বাতিল', callback_data: 'order:cancel' }]);
  await tgSend(chatId, '🛒 কোনটা অর্ডার করবেন? ক্যাটাগরি বেছে নিন 👇', rows);
}
async function tgShowPackages(chatId, catKey) {
  const cat = tgCategory(catKey);
  if (!cat) return tgShowCategories(chatId);
  tgSessions.set(String(chatId), { step: 'package', cat: catKey, at: Date.now() });
  const pkgs = tgPackages(cat);
  const rows = [];
  for (let i = 0; i < pkgs.length; i += 2) {
    rows.push(pkgs.slice(i, i + 2).map(function (pkg, j) {
      return { text: tgPkgLabel(pkg), callback_data: 'order:pkg:' + catKey + ':' + (i + j) };
    }));
  }
  rows.push([{ text: '⬅️ পেছনে', callback_data: 'order:start' }, { text: '❌ বাতিল', callback_data: 'order:cancel' }]);
  await tgSend(chatId, cat.label + '\n\nপ্যাকেজ বেছে নিন 👇', rows);
}
async function tgAskUid(chatId, s) {
  s.step = 'uid'; s.at = Date.now();
  // The name checker is Free Fire only; PUBG Player IDs are not checked.
  const isFf = s.cat !== 'pubg';
  const rows = [];
  if (isFf) rows.push([{ text: '🔍 আগে UID চেক করুন', callback_data: 'order:uidcheck' }]);
  rows.push([{ text: '⬅️ প্যাকেজ বদলাই', callback_data: 'order:cat:' + s.cat }], [{ text: '❌ বাতিল', callback_data: 'order:cancel' }]);
  await tgSend(chatId,
    'আপনি বেছেছেন: ' + s.pkg.name + ' — ' + s.pkg.price + '৳\n\nএবার আপনার Player ID (UID) লিখে পাঠান।' +
    (isFf ? '\nনাম মিলিয়ে নিতে চাইলে আগে নিচের বাটনে UID চেক করুন।' : '') +
    '\n⚠️ আইডি ভুল হলে ডেলিভারি হবে না, তাই ভালো করে মিলিয়ে লিখুন।',
    rows);
}
async function tgShowConfirm(chatId, s) {
  s.step = 'confirm'; s.at = Date.now();
  const l = await enqueue(function () { return loadLedger(); });
  const bal = balanceOf(l, 'tg:' + chatId);
  const rows = [[{ text: '✅ নিশ্চিত করুন — পেমেন্ট লিংক নিন', callback_data: 'order:paylink' }]];
  if (bal >= s.pkg.price) {
    rows.push([{ text: '👛 ওয়ালেট ব্যালেন্স (' + bal + '৳) দিয়ে অর্ডার করুন', callback_data: 'order:paywallet' }]);
  }
  if (s.cat !== 'pubg') {
    rows.push([{ text: '🔍 UID-র নাম চেক করুন', callback_data: 'order:checkuid' }]);
  }
  rows.push([{ text: '✏️ Player ID বদলাই', callback_data: 'order:changeuid' }, { text: '❌ বাতিল', callback_data: 'order:cancel' }]);
  await tgSend(chatId,
    'অর্ডার ঠিক আছে কিনা দেখে নিন:\n\nপ্যাকেজ: ' + s.pkg.name + '\nদাম: ' + s.pkg.price + '৳\nPlayer ID: ' + s.uid +
    (s.playerName ? '\nনাম: ' + s.playerName : '') +
    '\n\nঠিক থাকলে নিশ্চিত করুন। পেমেন্ট লিংকে টাকা পাঠালেই অর্ডার সাইটে জমা হবে আর ডেলিভারি শুরু হবে।',
    rows);
}
// Claim the session synchronously so a double-tap can never create two
// orders / two payment links for one confirmation.
function tgClaimSession(chatId) {
  const s = tgSession(chatId);
  if (!s || s.step !== 'confirm' || s.claimed) return null;
  s.claimed = true; s.step = 'creating'; s.at = Date.now();
  return s;
}
async function tgPayLink(chatId, from) {
  const s = tgClaimSession(chatId);
  if (!s) { await tgSend(chatId, 'এই অর্ডারটা আগেই তৈরি হয়ে গেছে, অথবা সময় শেষ। নতুন অর্ডার করতে নিচের বাটনে চাপ দিন।', tgHomeKeyboard()); return; }
  try {
    const made = await createRupantorOrder({
      userSub: 'tg:' + chatId,
      userName: tgDisplayName(from),
      email: '',
      productKey: s.pkg.productKey,
      packageName: s.pkg.name,
      uid: s.uid,
      source: 'telegram',
      telegramChatId: chatId,
      telegramName: tgDisplayName(from)
    });
    tgSessions.delete(String(chatId));
    await tgSend(chatId,
      '🧾 অর্ডার তৈরি হয়েছে\n\nপ্যাকেজ: ' + s.pkg.name + '\nদাম: ' + s.pkg.price + '৳\nPlayer ID: ' + s.uid +
      '\n\nনিচের বাটনে চাপ দিয়ে ' + s.pkg.price + '৳ পেমেন্ট করুন। টাকা পেলেই ডেলিভারি শুরু হবে আর শেষ হলে এখানেই জানিয়ে দেবো।' +
      '\n⚠️ একই লিংকে দুইবার টাকা পাঠাবেন না।',
      [[{ text: '💳 ' + s.pkg.price + '৳ পেমেন্ট করুন', url: made.payment_url }],
       [{ text: '🛒 নতুন অর্ডার', callback_data: 'order:start' }]]);
  } catch (e) {
    s.claimed = false; s.step = 'confirm'; s.at = Date.now();
    await tgSend(chatId, 'পেমেন্ট লিংক তৈরি করা যায়নি: ' + ((e && e.message) || 'একটু পরে আবার চেষ্টা করুন'),
      [[{ text: '🔁 আবার চেষ্টা করুন', callback_data: 'order:paylink' }], [{ text: '❌ বাতিল', callback_data: 'order:cancel' }]]);
  }
}
async function tgPayWallet(chatId, from) {
  const s = tgClaimSession(chatId);
  if (!s) { await tgSend(chatId, 'এই অর্ডারটা আগেই তৈরি হয়ে গেছে, অথবা সময় শেষ। নতুন অর্ডার করতে নিচের বাটনে চাপ দিন।', tgHomeKeyboard()); return; }
  try {
    const out = await mutateLedger(function (l) {
      const sub = 'tg:' + chatId;
      if (balanceOf(l, sub) < s.pkg.price) throw new Error('ওয়ালেটে যথেষ্ট ব্যালেন্স নেই');
      l.balances[sub] = Math.round((balanceOf(l, sub) - s.pkg.price) * 100) / 100;
      const o = { id: newId('ord_'), userSub: sub, userName: tgDisplayName(from), email: '',
        productKey: s.pkg.productKey, packageName: s.pkg.name, packageLabel: s.pkg.label, price: s.pkg.price,
        uid: s.uid, payWith: 'wallet', method: 'telegram_wallet', senderNumber: '', trxId: '',
        status: 'approved', paidAt: new Date().toISOString(), createdAt: new Date().toISOString(),
        source: 'telegram', telegramChatId: chatId, telegramName: tgDisplayName(from) };
      l.orders.push(o);
      return { order: o, balance: balanceOf(l, sub) };
    });
    tgSessions.delete(String(chatId));
    await tgSend(chatId,
      '✅ ওয়ালেট ব্যালেন্স দিয়ে অর্ডার হয়েছে\n\nপ্যাকেজ: ' + s.pkg.name + '\nদাম: ' + s.pkg.price + '৳\nPlayer ID: ' + s.uid +
      '\nবাকি ব্যালেন্স: ' + out.balance + '৳\n\nডেলিভারি চলছে, শেষ হলেই এখানে জানিয়ে দেবো।',
      tgHomeKeyboard());
    triggerDelivery(out.order.id);
  } catch (e) {
    s.claimed = false; s.step = 'confirm'; s.at = Date.now();
    await tgSend(chatId, (e && e.message) || 'অর্ডার করা যায়নি, আবার চেষ্টা করুন',
      [[{ text: '💳 পেমেন্ট লিংক নিন', callback_data: 'order:paylink' }], [{ text: '❌ বাতিল', callback_data: 'order:cancel' }]]);
  }
}
function tgDisplayName(from) {
  if (!from) return 'Telegram Customer';
  const name = [from.first_name, from.last_name].filter(Boolean).join(' ').trim();
  return (name || (from.username ? '@' + from.username : 'Telegram Customer')).slice(0, 80);
}
async function handleTelegramUpdate(up) {
  const cb = up && up.callback_query;
  if (cb) {
    const chatId = cb.message && cb.message.chat && cb.message.chat.id;
    if (!chatId) return;
    // Orders/wallet only in a private chat with the bot, never in a group
    // where someone else could tap through another customer's balance.
    if (cb.message.chat.type && cb.message.chat.type !== 'private') {
      return tgSend(chatId, 'অর্ডার করতে বটের সাথে সরাসরি (private) চ্যাটে আসুন: @zamidartopup_bot');
    }
    tgApi('answerCallbackQuery', { callback_query_id: cb.id }).catch(function () {});
    const data = String(cb.data || '');
    const from = cb.from || {};
    if (data === 'uidcheck:start') return tgAskUidCheck(chatId);
    if (data === 'uidcheck:cancel') {
      tgSessions.delete(String(chatId));
      return tgSend(chatId, 'UID চেক বাতিল করা হয়েছে।', tgHomeKeyboard());
    }
    if (data === 'order:uidcheck') {
      const s = tgSession(chatId);
      if (!s || !s.pkg || s.cat === 'pubg') return tgShowCategories(chatId);
      return tgAskOrderUidCheck(chatId, s);
    }
    if (data === 'order:usecheckeduid') {
      const s = tgSession(chatId);
      if (!s || !s.pkg || !s.checkedUid) return tgShowCategories(chatId);
      s.uid = s.checkedUid; s.playerName = s.checkedName || '';
      return tgShowConfirm(chatId, s);
    }
    if (data === 'order:checkuid') {
      const s = tgSession(chatId);
      if (!s || !s.pkg || !s.uid || s.step !== 'confirm') return tgShowCategories(chatId);
      return tgCheckConfirmUid(chatId, s);
    }
    if (data === 'order:backconfirm') {
      const s = tgSession(chatId);
      if (!s || !s.pkg || !s.uid) return tgShowCategories(chatId);
      return tgShowConfirm(chatId, s);
    }
    if (data === 'order:start') return tgShowCategories(chatId);
    if (data === 'order:cancel') {
      tgSessions.delete(String(chatId));
      return tgSend(chatId, 'অর্ডার বাতিল করা হয়েছে। আবার অর্ডার করতে নিচের বাটনে চাপ দিন।', tgHomeKeyboard());
    }
    if (data === 'order:balance') {
      const l = await enqueue(function () { return loadLedger(); });
      return tgSend(chatId, '💰 আপনার বট ওয়ালেট ব্যালেন্স: ' + balanceOf(l, 'tg:' + chatId) + '৳\n\nএই ব্যালেন্স দিয়ে বটে অর্ডার করতে পারবেন।', tgHomeKeyboard());
    }
    if (data.indexOf('order:cat:') === 0) return tgShowPackages(chatId, data.slice('order:cat:'.length));
    if (data.indexOf('order:pkg:') === 0) {
      const parts = data.split(':'); // order:pkg:<cat>:<index>
      const cat = tgCategory(parts[2]);
      const pkgs = cat ? tgPackages(cat) : [];
      const pkg = pkgs[Number(parts[3])];
      if (!cat || !pkg) return tgShowCategories(chatId);
      const s = { step: 'uid', cat: cat.key, pkg: pkg, uid: '', at: Date.now() };
      tgSessions.set(String(chatId), s);
      return tgAskUid(chatId, s);
    }
    if (data === 'order:changeuid') {
      const s = tgSession(chatId);
      if (!s || !s.pkg) return tgShowCategories(chatId);
      s.playerName = '';
      return tgAskUid(chatId, s);
    }
    if (data === 'order:paylink') return tgPayLink(chatId, from);
    if (data === 'order:paywallet') return tgPayWallet(chatId, from);
    return tgSend(chatId, TG_PRICES, tgHomeKeyboard());
  }
  const msg = (up && up.message) || {};
  const chatId = msg.chat && msg.chat.id;
  if (!chatId) return;
  if (msg.chat.type && msg.chat.type !== 'private') {
    return tgSend(chatId, 'অর্ডার করতে বটের সাথে সরাসরি (private) চ্যাটে আসুন: @zamidartopup_bot');
  }
  const text = String(msg.text || '').trim();
  const s = tgSession(chatId);
  if (s && (s.step === 'uidcheck' || s.step === 'uidcheck_order') && text && text[0] !== '/') {
    if (!/^\d{5,15}$/.test(text)) {
      return tgSend(chatId, 'Player ID ঠিক নেই। শুধু সংখ্যার আইডিটা আবার লিখে পাঠান (৫–১৫ সংখ্যা)। কোনো অর্ডার তৈরি হয়নি।',
        s.step === 'uidcheck_order'
          ? [[{ text: '⬅️ UID লেখার ধাপে ফিরি', callback_data: 'order:changeuid' }],
             [{ text: '❌ বাতিল', callback_data: 'order:cancel' }]]
          : [[{ text: '❌ বাতিল', callback_data: 'uidcheck:cancel' }]]);
    }
    return tgRunUidCheck(chatId, s, text, s.step === 'uidcheck_order' ? 'order' : 'standalone');
  }
  if (s && s.step === 'uid' && text && text[0] !== '/') {
    if (!/^\d{5,15}$/.test(text)) {
      return tgSend(chatId, 'Player ID ঠিক নেই। শুধু সংখ্যার আইডিটা আবার লিখে পাঠান (৫–১৫ সংখ্যা)।',
        [[{ text: '❌ বাতিল', callback_data: 'order:cancel' }]]);
    }
    if (s.uid !== text) s.playerName = (s.checkedUid === text) ? (s.checkedName || '') : '';
    s.uid = text;
    return tgShowConfirm(chatId, s);
  }
  if (text === '/uid' || text === '/check' || text === '/uidcheck') return tgAskUidCheck(chatId);
  if (text === '/order' || text === '/buy') return tgShowCategories(chatId);
  if (text === '/balance') {
    const l = await enqueue(function () { return loadLedger(); });
    return tgSend(chatId, '💰 আপনার বট ওয়ালেট ব্যালেন্স: ' + balanceOf(l, 'tg:' + chatId) + '৳', tgHomeKeyboard());
  }
  const reply = (text === '/start' || text.indexOf('/start ') === 0)
    ? 'আসসালামু আলাইকুম! Zamidar TopUp-এ স্বাগতম 💎\n\n' + TG_PRICES
    : TG_PRICES;
  return tgSend(chatId, reply, tgHomeKeyboard());
}

async function aroraFetch(method, pathname, body) {
  let r;
  try {
    r = await fetch(ARORA_API_BASE + pathname, {
      method: method,
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + ARORA_API_KEY, 'X-API-Key': ARORA_API_KEY },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30000)
    });
  } catch (e) { const err = new Error('Arora সার্ভারে যোগাযোগ করা যাচ্ছে না'); err.code = 'network'; throw err; }
  let data = null;
  try { data = await r.json(); } catch (e) {}
  return { ok: r.ok, status: r.status, data: data || {} };
}
function normPackName(s) {
  return String(s || '').toLowerCase().replace(/free fire bd cheap/g, '').replace(/pubg mobile/g, '').replace(/\bpubg\b/g, '').replace(/\bauto\b/g, '').replace(/\bglobal\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}
let aroraPackCache = {}; // productId -> {at, map}
let aroraPubgProductCache = { at: 0, id: '' };
// Find the PUBG Mobile (Auto) product id by searching Arora's product list.
// Only Player ID delivery packs are wanted, so prefer a name with "auto".
async function aroraPubgProductId() {
  if (ARORA_PUBG_PRODUCT_ID) return ARORA_PUBG_PRODUCT_ID;
  if (aroraPubgProductCache.id && Date.now() - aroraPubgProductCache.at < 60 * 60 * 1000) return aroraPubgProductCache.id;
  let best = null, bestScore = -1;
  for (let page = 1; page <= 40; page++) {
    const r = await aroraFetch('GET', '/products?page=' + page + '&type=topup');
    if (!r.ok) { const e = new Error('Arora পণ্যের তালিকা পাওয়া যায়নি (' + r.status + ')'); e.code = 'products_' + r.status; throw e; }
    const list = (r.data && (r.data.products || r.data.data)) || [];
    list.forEach(function (p) {
      const name = String((p && p.name) || '').toLowerCase();
      if (name.indexOf('pubg') === -1) return;
      let score = 0;
      if (name.indexOf('auto') !== -1) score += 4;
      if (name.indexOf('uc') !== -1) score += 2;
      if (name.indexOf('global') !== -1) score += 1;
      if (name.indexOf('pin') !== -1 || name.indexOf('code') !== -1 || name.indexOf('gift') !== -1) score -= 5;
      if (score > bestScore) { bestScore = score; best = p; }
    });
    if (!r.data.has_more) break;
  }
  if (!best || best.id === undefined) { const e = new Error('Arora-তে PUBG পণ্য পাওয়া যায়নি'); e.code = 'pubg_not_found'; throw e; }
  aroraPubgProductCache = { at: Date.now(), id: String(best.id) };
  return aroraPubgProductCache.id;
}
async function aroraPackageIds(productId) {
  let pid = String(productId || ARORA_PRODUCT_ID);
  if (pid === 'pubg-auto') pid = await aroraPubgProductId();
  const hit = aroraPackCache[pid];
  if (hit && hit.map && Date.now() - hit.at < 15 * 60 * 1000) return hit.map;
  const r = await aroraFetch('GET', '/products/' + encodeURIComponent(pid));
  if (!r.ok) { const e = new Error('Arora প্যাকেজ তালিকা পাওয়া যায়নি (' + r.status + ')'); e.code = 'products_' + r.status; throw e; }
  const prod = (r.data && (r.data.product || r.data.data)) || r.data || {};
  const packs = prod.packages || r.data.packages || [];
  const map = {};
  packs.forEach(function (p) {
    if (p && p.id !== undefined && p.name) map[normPackName(p.name)] = { id: p.id, name: p.name, price: Number(p.price), inStock: p.in_stock !== false };
  });
  if (!Object.keys(map).length) { const e = new Error('Arora প্যাকেজ তালিকা খালি এসেছে'); e.code = 'products_empty'; throw e; }
  aroraPackCache[pid] = { at: Date.now(), map: map };
  return map;
}
function findAroraPack(packIds, aroraName) {
  const want = normPackName(aroraName);
  if (packIds[want]) return packIds[want];
  // Fallback: same leading number + unit (e.g. "60 UC" vs "60 UC (Global)").
  const m = want.match(/^(\d+)\s*(uc|diamonds?|weekly|monthly)?/);
  if (!m) return null;
  const keys = Object.keys(packIds).filter(function (k) {
    return k.split(' ')[0] === m[1] && (!m[2] || k.indexOf(m[2].replace(/s$/, '')) !== -1);
  });
  return keys.length === 1 ? packIds[keys[0]] : null;
}
function aroraOrderStatus(data) {
  const o = (data && (data.order || data.data)) || data || {};
  const s = String(o.status || '').toLowerCase();
  if (['completed', 'delivered', 'complete', 'success'].indexOf(s) !== -1) return 'completed';
  if (['refunded', 'failed', 'cancelled', 'canceled', 'rejected'].indexOf(s) !== -1) return 'failed';
  if (['partial'].indexOf(s) !== -1) return 'partial';
  return 'pending'; // pending / processing / review / unknown: keep waiting, never reorder blind
}
function sleepMs(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

// Deliver one approved order via Arora. Safe to call repeatedly:
// same reference = Arora returns the first order, never charges twice.
// Customer money is never lost here: on any failure the order stays
// 'approved' with deliveryStatus/deliveryError visible in admin.
const delivering = new Set();
async function deliverOrder(orderId) {
  if (!orderId || delivering.has(orderId)) return { skipped: true };
  delivering.add(orderId);
  try {
    const l0 = await enqueue(function () { return loadLedger(); });
    const o0 = l0.orders.find(function (x) { return x.id === orderId; });
    if (!o0 || o0.status !== 'approved') return { skipped: true };
    const items = ARORA_MAP[o0.packageName];
    if (STOCK_OUT_PACKAGES.has(o0.packageName)) {
      await mutateLedger(function (l) {
        const o = l.orders.find(function (x) { return x.id === orderId; });
        if (o && o.status === 'approved') { o.deliveryStatus = 'manual'; o.deliveryError = 'এই প্যাকেজ Stock Out — নিজে দেখে সিদ্ধান্ত নিন'; o.updatedAt = new Date().toISOString(); }
      });
      return { manual: true };
    }
    if (!items) {
      await mutateLedger(function (l) {
        const o = l.orders.find(function (x) { return x.id === orderId; });
        if (o && o.status === 'approved') { o.deliveryStatus = 'manual'; o.deliveryError = 'এই প্যাকেজের অটো ডেলিভারি নেই — নিজে ডেলিভারি দিন'; o.updatedAt = new Date().toISOString(); }
      });
      return { manual: true };
    }
    if (!ARORA_API_KEY) {
      await mutateLedger(function (l) {
        const o = l.orders.find(function (x) { return x.id === orderId; });
        if (o && o.status === 'approved') { o.deliveryStatus = 'waiting_key'; o.deliveryError = 'Arora API key বসানো হয়নি (Render-এ ARORA_API_KEY দিন)'; o.updatedAt = new Date().toISOString(); }
      });
      return { waiting: 'key' };
    }
    // Claim + remember per-item generation (bumped only after a confirmed refund,
    // because a refunded reference can never be re-ordered).
    const claim = await mutateLedger(function (l) {
      const o = l.orders.find(function (x) { return x.id === orderId; });
      if (!o || o.status !== 'approved') return null;
      o.deliveryStatus = 'sending'; o.deliveryAttempts = (o.deliveryAttempts || 0) + 1;
      o.deliveryError = ''; o.updatedAt = new Date().toISOString();
      if (!Array.isArray(o.deliveryItems) || o.deliveryItems.length !== items.length) {
        o.deliveryItems = items.map(function () { return { gen: 0, status: 'pending', aroraOrderId: '' }; });
      }
      return { uid: o.uid, gens: o.deliveryItems.map(function (d) { return d.gen || 0; }) };
    });
    if (!claim) return { skipped: true };

    let allDone = true, failMsg = '', waitMsg = '', wrongUid = false;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      let packIds;
      try { packIds = await aroraPackageIds(it.productId); }
      catch (e) { allDone = false; waitMsg = e.message; continue; }
      const found = findAroraPack(packIds, it.aroraName);
      if (!found) { allDone = false; failMsg = 'Arora-তে প্যাকেজ পাওয়া যায়নি: ' + it.aroraName; continue; }
      if (!found.inStock) { allDone = false; waitMsg = 'Arora-তে স্টক নেই: ' + it.aroraName; continue; }
      const reference = (orderId + '-' + i + '-' + claim.gens[i]).slice(0, 64);
      let r;
      try {
        r = await aroraFetch('POST', '/orders', {
          package_id: found.id,
          quantity: it.quantity,
          reference: reference,
          max_unit_price: (it.usd * 1.05).toFixed(4),
          fields: { player_id: String(claim.uid) }
        });
      } catch (e) { allDone = false; waitMsg = e.message; continue; }
      if (!r.ok) {
        allDone = false;
        const code = String((r.data && (r.data.error || r.data.code)) || '');
        const msgText = String((r.data && (r.data.message || r.data.error || r.data.code)) || '');
        if (r.status === 402 || code === 'insufficient_balance') waitMsg = 'Arora ওয়ালেটে টাকা নেই — টাকা ভরলেই ডেলিভারি যাবে';
        else if (r.status === 401 || r.status === 403) waitMsg = 'Arora API key/IP সমস্যা (' + r.status + ')';
        else if (code === 'out_of_stock' || r.status === 409) waitMsg = 'Arora-তে স্টক/দাম বদলেছে: ' + it.aroraName;
        else if ((r.status === 422 || /invalid|not.?found|wrong/i.test(code + ' ' + msgText)) &&
                 /player|uid|user|account/i.test(code + ' ' + msgText)) {
          // Arora rejected the Player ID itself: confirmed wrong UID.
          wrongUid = true;
          failMsg = 'ভুল প্লেয়ার আইডি — Arora ডেলিভারি নেয়নি (' + it.aroraName + ')';
          await mutateLedger(function (l) {
            const o = l.orders.find(function (x) { return x.id === orderId; });
            if (o && o.deliveryItems && o.deliveryItems[i]) o.deliveryItems[i].status = 'failed';
          });
        }
        else failMsg = 'Arora অর্ডার নেয়নি (' + r.status + (code ? ' ' + code : '') + '): ' + it.aroraName;
        continue;
      }
      let st = aroraOrderStatus(r.data);
      const aroraId = String(((r.data.order || r.data.data || {}).id) || '');
      // Poll a pending order briefly; the periodic retry + webhook finish the rest.
      for (let n = 0; st === 'pending' && n < 6; n++) {
        await sleepMs(5000);
        try {
          const q = await aroraFetch('GET', '/orders?reference=' + encodeURIComponent(reference));
          if (q.ok) st = aroraOrderStatus(q.data);
        } catch (e) {}
      }
      if (st === 'completed') {
        await mutateLedger(function (l) {
          const o = l.orders.find(function (x) { return x.id === orderId; });
          if (o && o.deliveryItems && o.deliveryItems[i]) { o.deliveryItems[i].status = 'completed'; o.deliveryItems[i].aroraOrderId = aroraId; }
        });
      } else if (st === 'failed' || st === 'partial') {
        allDone = false;
        failMsg = 'Arora ডেলিভারি ব্যর্থ/রিফান্ড (' + it.aroraName + ') — ডেলিভারি না হলে টাকা কাস্টমারের ওয়ালেটে ফেরত যাবে';
        await mutateLedger(function (l) {
          const o = l.orders.find(function (x) { return x.id === orderId; });
          if (o && o.deliveryItems && o.deliveryItems[i]) {
            o.deliveryItems[i].status = st; o.deliveryItems[i].aroraOrderId = aroraId;
            o.deliveryItems[i].gen = (o.deliveryItems[i].gen || 0) + 1; // next try = new reference
          }
        });
      } else { allDone = false; waitMsg = 'Arora ডেলিভারি চলছে (' + it.aroraName + ')'; }
    }

    if (allDone) {
      await mutateLedger(function (l) {
        const o = l.orders.find(function (x) { return x.id === orderId; });
        if (o && o.status === 'approved') {
          o.status = 'completed'; o.deliveryStatus = 'delivered'; o.deliveryError = '';
          o.completedAt = new Date().toISOString(); o.updatedAt = o.completedAt;
        }
      });
      notifyTelegramOrder(orderId, 'completed').catch(function () {});
      return { delivered: true };
    }
    // Confirmed delivery failure (wrong Player ID rejected by Arora, or every
    // Arora item failed/refunded and nothing was delivered): refund the full
    // order price to the customer's website wallet, once, with the Bangla
    // note in My Orders. Waiting problems (stock, Arora balance, key,
    // network, still-processing) and partial deliveries never refund here.
    const refunded = await mutateLedger(function (l) {
      const o = l.orders.find(function (x) { return x.id === orderId; });
      if (!o || o.status !== 'approved') return false;
      const state = Array.isArray(o.deliveryItems) ? o.deliveryItems : [];
      if (state.some(function (d) { return d && d.status === 'completed'; })) return false;
      const allFailed = state.length === items.length &&
        state.every(function (d) { return d && d.status === 'failed'; });
      if (wrongUid || allFailed) return refundOrderToWallet(l, o, wrongUid ? 'wrong_uid' : 'delivery_failed');
      return false;
    });
    if (refunded) {
      notifyTelegramOrder(orderId, 'refunded').catch(function () {});
      return { delivered: false, refundedToWallet: true, error: WRONG_UID_NOTE };
    }
    await markDelivery(orderId, failMsg ? 'failed' : 'waiting', failMsg || waitMsg || 'ডেলিভারি বাকি');
    return { delivered: false, error: failMsg || waitMsg };
  } catch (e) {
    try { await markDelivery(orderId, 'waiting', (e && e.message) || 'ডেলিভারি সমস্যা'); } catch (_) {}
    return { delivered: false, error: e && e.message };
  } finally { delivering.delete(orderId); }
}
async function markDelivery(orderId, status, error) {
  await mutateLedger(function (l) {
    const o = l.orders.find(function (x) { return x.id === orderId; });
    if (o && o.status === 'approved') { o.deliveryStatus = status; o.deliveryError = error || ''; o.updatedAt = new Date().toISOString(); }
  });
}
function triggerDelivery(orderId) {
  if (!orderId) return;
  setImmediate(function () { deliverOrder(orderId).catch(function () {}); });
}
// Retry stuck approved orders (key added later, wallet refilled, Arora pending).
async function retryStuckDeliveries() {
  try {
    const l = await enqueue(function () { return loadLedger(); });
    const stuck = l.orders.filter(function (o) {
      return o.status === 'approved' && ['waiting', 'waiting_key', 'sending', undefined, ''].indexOf(o.deliveryStatus) !== -1;
    });
    for (const o of stuck) await deliverOrder(o.id);
  } catch (e) {}
}
setInterval(function () { retryStuckDeliveries(); }, 10 * 60 * 1000).unref();
setTimeout(function () { retryStuckDeliveries(); }, 60 * 1000).unref();


function publicOrder(o) { return o; }

async function handlePaymentApi(req, res, pathname) {
  // Returns true if handled.
  if (req.method === 'GET' && pathname === '/api/payment-info') {
    sendJson(res, 200, { numbers: PAY_NUMBERS, note: 'Send Money করে Transaction ID দিন। যাচাইয়ের পর অনুমোদন হবে।' });
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/recent-orders') {
    const l = await enqueue(function () { return loadLedger(); });
    const done = l.orders.filter(function (o) { return o.status === 'completed' || o.status === 'delivered'; });
    done.sort(function (a, b) { return String(b.completedAt || b.updatedAt || b.createdAt || '').localeCompare(String(a.completedAt || a.updatedAt || a.createdAt || '')); });
    const orders = done.slice(0, 10).map(function (o) {
      let name = String(o.userName || '').trim().split(/\s+/)[0] || '';
      if (!name && o.email) name = String(o.email).split('@')[0].slice(0, 3) + '***';
      if (!name) name = 'Customer';
      return { name: name.slice(0, 30), package: String(o.packageLabel || o.packageName || '').slice(0, 60), price: Number(o.price) || 0 };
    });
    sendJson(res, 200, { orders: orders });
    return true;
  }
  const isAdminRoute = pathname.startsWith('/api/admin/payments') || pathname.startsWith('/api/admin/orders');
  if (isAdminRoute) {
    if (!isAuthed(req)) { sendJson(res, 401, { error: 'অ্যাডমিন লগইন করুন' }); return true; }
    if (req.method === 'GET' && pathname === '/api/admin/payments') {
      const l = await enqueue(function () { return loadLedger(); });
      sendJson(res, 200, { payments: l.payments.slice().reverse() });
      return true;
    }
    if (req.method === 'GET' && pathname === '/api/admin/orders') {
      const l = await enqueue(function () { return loadLedger(); });
      sendJson(res, 200, { orders: l.orders.slice().reverse() });
      return true;
    }
    const pm = pathname.match(/^\/api\/admin\/payments\/([^/]+)\/(approve|reject)$/);
    if (req.method === 'POST' && pm) {
      const out = await mutateLedger(function (l) {
        const p = l.payments.find(function (x) { return x.id === pm[1]; });
        if (!p) throw new Error('পেমেন্ট পাওয়া যায়নি');
        if (p.status !== 'pending') throw new Error('এটা আগেই ' + p.status + ' করা হয়েছে');
        if (pm[2] === 'approve') {
          if (p.orderId) throw new Error('এটা অর্ডারের পেমেন্ট, ওয়ালেটে যোগ হবে না। অর্ডার থেকে ডেলিভারি সম্পন্ন করুন');
          p.status = 'approved'; p.approvedAt = new Date().toISOString();
          l.balances[p.userSub] = balanceOf(l, p.userSub) + p.amount;
        } else {
          p.status = 'rejected'; p.rejectedAt = new Date().toISOString();
          if (p.orderId) { const o = l.orders.find(function (x) { return x.id === p.orderId; }); if (o && o.status === 'pending') { o.status = 'rejected'; o.updatedAt = new Date().toISOString(); } }
        }
        return { payment: p, balance: balanceOf(l, p.userSub) };
      });
      sendJson(res, 200, out); return true;
    }
    const dm = pathname.match(/^\/api\/admin\/orders\/([^/]+)\/deliver$/);
    if (req.method === 'POST' && dm) {
      const out = await deliverOrder(decodeURIComponent(dm[1]));
      const l = await enqueue(function () { return loadLedger(); });
      const o = l.orders.find(function (x) { return x.id === decodeURIComponent(dm[1]); });
      sendJson(res, 200, { result: out, order: o || null }); return true;
    }
    const om = pathname.match(/^\/api\/admin\/orders\/([^/]+)\/status$/);
    if (req.method === 'POST' && om) {
      const body = await readJson(req, 4096);
      const st = String(body.status || '');
      if (['approved', 'completed', 'delivered', 'rejected', 'refunded'].indexOf(st) === -1) throw new Error('স্ট্যাটাস ঠিক নেই');
      const out = await mutateLedger(function (l) {
        const o = l.orders.find(function (x) { return x.id === om[1]; });
        if (!o) throw new Error('অর্ডার পাওয়া যায়নি');
        if (['completed', 'delivered', 'rejected', 'refunded'].indexOf(o.status) !== -1) throw new Error('অর্ডার আগেই শেষ (' + o.status + ')');
        if ((st === 'completed' || st === 'delivered') && o.status !== 'approved') throw new Error('টাকা আসেনি (Pending) — এই অর্ডারে ডেলিভারি সম্পন্ন করা যাবে না');
        if (st === 'refunded' && o.status === 'pending') throw new Error('টাকা আসেনি (Pending) — ফেরত দেওয়ার টাকা নেই, অর্ডার বাতিল করুন');
        // Admin-confirmed wrong UID / failed delivery on a paid (approved)
        // order: full price back to the customer's website wallet exactly
        // once, whatever they paid with, plus the Bangla note in My Orders.
        // Pending orders never refund; completed orders are blocked above.
        let refunded = false;
        if (st === 'rejected' || st === 'refunded') refunded = refundOrderToWallet(l, o, 'wrong_uid');
        if (!refunded) {
          o.status = st; o.updatedAt = new Date().toISOString(); if ((st === 'completed' || st === 'delivered') && !o.completedAt) o.completedAt = o.updatedAt;
        }
        return { order: o, balance: balanceOf(l, o.userSub) };
      });
      if (st === 'approved') { notifyTelegramOrder(om[1], 'approved').catch(function () {}); triggerDelivery(om[1]); }
      if (st === 'completed' || st === 'delivered') notifyTelegramOrder(om[1], 'completed').catch(function () {});
      if (out.order && out.order.status === 'refunded') notifyTelegramOrder(om[1], 'refunded').catch(function () {});
      sendJson(res, 200, out); return true;
    }
    sendJson(res, 404, { error: 'Not found' }); return true;
  }

  const userRoutes = ['/api/add-money', '/api/wallet', '/api/order', '/api/orders'];
  if (userRoutes.indexOf(pathname) === -1) return false;
  const user = currentUser(req);
  if (!user || !user.sub) { sendJson(res, 401, { error: 'আগে Google দিয়ে লগইন করুন' }); return true; }

  if (req.method === 'GET' && pathname === '/api/wallet') {
    const l = await enqueue(function () { return loadLedger(); });
    sendJson(res, 200, {
      balance: balanceOf(l, user.sub),
      payments: l.payments.filter(function (p) { return p.userSub === user.sub; }).slice().reverse(),
      numbers: PAY_NUMBERS
    });
    return true;
  }
  if (req.method === 'GET' && pathname === '/api/orders') {
    const l = await enqueue(function () { return loadLedger(); });
    sendJson(res, 200, { orders: l.orders.filter(function (o) { return o.userSub === user.sub; }).slice().reverse() });
    return true;
  }
  if (req.method === 'POST' && pathname === '/api/add-money') {
    const body = await readJson(req, 4096);
    const method = cleanMethod(body.method), amount = cleanAmount(body.amount);
    const sender = cleanSender(body.senderNumber), trxId = cleanTrxId(body.trxId);
    const out = await mutateLedger(function (l) {
      if (trxUsed(l, trxId)) throw new Error('এই Transaction ID আগেই ব্যবহার হয়েছে');
      const p = { id: newId('pay_'), userSub: user.sub, email: user.email || '', method: method, amount: amount, senderNumber: sender, trxId: trxId, status: 'pending', createdAt: new Date().toISOString() };
      l.payments.push(p);
      return { payment: p, message: 'অনুরোধ পেয়েছি। যাচাই করে অনুমোদন দিলে ব্যালেন্স যোগ হবে।' };
    });
    sendJson(res, 201, out); return true;
  }
  if (req.method === 'POST' && pathname === '/api/order') {
    const body = await readJson(req, 4096);
    const uid = String(body.uid || '').trim();
    if (!/^\d{5,15}$/.test(uid)) throw new Error('Free Fire UID ঠিক নেই');
    const pkg = findPackage(String(body.productKey || ''), String(body.packageName || ''));
    if (!pkg || !(pkg.price > 0)) throw new Error('প্যাকেজ পাওয়া যায়নি');
    if (isStockOut(pkg)) throw new Error('এই প্যাকেজ এখন Stock Out');
    const payWith = String(body.payWith || 'direct');
    let method = null, sender = null, trxId = null;
    if (payWith !== 'wallet') {
      method = cleanMethod(body.method); sender = cleanSender(body.senderNumber); trxId = cleanTrxId(body.trxId);
    }
    const out = await mutateLedger(function (l) {
      if (payWith === 'wallet') {
        if (balanceOf(l, user.sub) < pkg.price) throw new Error('ওয়ালেটে যথেষ্ট ব্যালেন্স নেই');
        l.balances[user.sub] = balanceOf(l, user.sub) - pkg.price;
      } else if (trxUsed(l, trxId)) throw new Error('এই Transaction ID আগেই ব্যবহার হয়েছে');
      const o = { id: newId('ord_'), userSub: user.sub, userName: user.name || '', email: user.email || '', productKey: pkg.productKey, packageName: pkg.name, packageLabel: pkg.label, price: pkg.price, uid: uid, payWith: payWith === 'wallet' ? 'wallet' : 'direct', method: method, senderNumber: sender, trxId: trxId, status: payWith === 'wallet' ? 'approved' : 'pending', createdAt: new Date().toISOString() };
      l.orders.push(o);
      return { order: o, balance: balanceOf(l, user.sub), message: 'অর্ডার পেয়েছি। পেমেন্ট যাচাই করে ডেলিভারি দেওয়া হবে।' };
    });
    if (out.order.status === 'approved') triggerDelivery(out.order.id);
    sendJson(res, 201, out); return true;
  }
  sendJson(res, 405, { error: 'Method not allowed' }); return true;
}


// ===== RupantorPay (auto payment verification) =====
// API key lives only in Render env RUPANTOR_API_KEY. Never log it.
// Webhook status is never trusted alone: every credit is re-verified
// server-to-server via verify-payment and amount must match exactly.
const RUPANTOR_API_KEY = (process.env.RUPANTOR_API_KEY || '').trim();
const RUPANTOR_API_BASE = (process.env.RUPANTOR_API_BASE || 'https://payment.rupantorpay.com').replace(/\/$/, '');
const SITE_BASE = (process.env.SITE_BASE || 'https://zamidartopup.com').replace(/\/$/, '');

async function rupantorFetch(pathname, body) {
  if (!RUPANTOR_API_KEY) throw new Error('পেমেন্ট সিস্টেম এখনও সেট করা হয়নি');
  let r;
  try {
    r = await fetch(RUPANTOR_API_BASE + pathname, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-KEY': RUPANTOR_API_KEY, 'X-CLIENT': 'zamidartopup.com' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000)
    });
  } catch (e) { throw new Error('পেমেন্ট সার্ভারে যোগাযোগ করা যাচ্ছে না, একটু পরে আবার চেষ্টা করুন'); }
  let data = null;
  try { data = await r.json(); } catch (e) {}
  return { ok: r.ok, status: r.status, data: data || {} };
}
function pickField(obj, keys) {
  if (!obj || typeof obj !== 'object') return undefined;
  for (const k of keys) if (obj[k] !== undefined && obj[k] !== null && obj[k] !== '') return obj[k];
  for (const nest of ['data', 'transaction', 'payment', 'result']) {
    const v = pickField(obj[nest], keys);
    if (v !== undefined) return v;
  }
  return undefined;
}
function normRupantorStatus(v) {
  const s = String(v == null ? '' : v).trim().toLowerCase();
  if (s === '2' || s === 'completed' || s === 'complete' || s === 'success' || s === 'successful' || s === 'paid') return 'completed';
  if (s === '3' || s === 'cancelled' || s === 'canceled' || s === 'failed' || s === 'rejected') return 'cancelled';
  if (s === '0' || s === '1' || s === 'pending' || s === 'processing') return 'pending';
  return s || 'unknown';
}
// Create a Pending order + RupantorPay payment link. Shared by the website
// and the Telegram bot, so bot orders land in the same admin page and are
// delivered by the same system. Pending = no money yet, never delivered.
// Telegram re-taps reuse the still-pending order's payment link instead of
// creating a second order that could be paid twice.
async function createRupantorOrder(opts) {
  const uid = String(opts.uid || '').trim();
  if (!/^\d{5,15}$/.test(uid)) throw new Error('সঠিক প্লেয়ার আইডি দিন');
  const pkg = findPackage(String(opts.productKey || ''), String(opts.packageName || '')) ||
    (SELL_PRICES[opts.packageName] ? { productKey: opts.productKey, name: opts.packageName, label: opts.packageName, price: SELL_PRICES[opts.packageName] } : null);
  if (!pkg || !(pkg.price > 0)) throw new Error('প্যাকেজ পাওয়া যায়নি, আবার সিলেক্ট করুন');
  if (isStockOut(pkg)) throw new Error('এই প্যাকেজ এখন Stock Out');
  if (!RUPANTOR_API_KEY) throw new Error('পেমেন্ট সিস্টেম এখনও সেট করা হয়নি');
  const made = await mutateLedger(function (l) {
    if (opts.telegramChatId) {
      const recent = l.orders.find(function (o) {
        return o.telegramChatId === opts.telegramChatId && o.status === 'pending' &&
          o.packageName === pkg.name && o.uid === uid && o.paymentUrl &&
          Date.now() - Date.parse(o.createdAt || 0) < 60 * 60 * 1000;
      });
      if (recent) {
        const p = l.payments.find(function (x) { return x.id === recent.paymentId; });
        return { order: recent, payment: p, payment_url: recent.paymentUrl, reused: true };
      }
    }
    const o = { id: newId('ord_'), userSub: opts.userSub, userName: opts.userName || '', email: opts.email || '',
      productKey: pkg.productKey, packageName: pkg.name, packageLabel: pkg.label, price: pkg.price, uid: uid,
      payWith: 'rupantorpay', method: 'rupantorpay', senderNumber: '', trxId: '', status: 'pending',
      createdAt: new Date().toISOString() };
    if (opts.source) o.source = opts.source;
    if (opts.telegramChatId) { o.telegramChatId = opts.telegramChatId; o.telegramName = opts.telegramName || ''; }
    const p = { id: newId('pay_'), userSub: opts.userSub, email: opts.email || '', method: 'rupantorpay',
      amount: pkg.price, senderNumber: '', trxId: '', status: 'pending', orderId: o.id, purpose: 'order',
      createdAt: new Date().toISOString() };
    if (opts.telegramChatId) p.telegramChatId = opts.telegramChatId;
    o.paymentId = p.id;
    l.orders.push(o); l.payments.push(p);
    return { order: o, payment: p };
  });
  if (made.reused) return made;
  try {
    const r = await rupantorFetch('/api/payment/checkout', {
      fullname: opts.userName || 'Zamidar TopUp Customer',
      email: opts.email || '',
      amount: pkg.price,
      webhook_url: SITE_BASE + '/api/rupantor/webhook?pid=' + encodeURIComponent(made.payment.id),
      success_url: SITE_BASE + '/?pay=success&type=order&pid=' + encodeURIComponent(made.payment.id),
      cancel_url: SITE_BASE + '/?pay=cancel&type=order&pid=' + encodeURIComponent(made.payment.id)
    });
    const url = pickField(r.data, ['payment_url', 'paymentUrl', 'url', 'redirect_url']);
    if (!r.ok || !url || !/^https:\/\//i.test(String(url))) throw new Error('পেমেন্ট পেজ তৈরি করা যায়নি, একটু পরে আবার চেষ্টা করুন');
    await mutateLedger(function (l) {
      const o = l.orders.find(function (x) { return x.id === made.order.id; });
      const p = l.payments.find(function (x) { return x.id === made.payment.id; });
      if (o) o.paymentUrl = String(url);
      if (p) p.paymentUrl = String(url);
    }).catch(function () {});
    made.payment_url = String(url);
    return made;
  } catch (e) {
    await mutateLedger(function (l) {
      const p = l.payments.find(function (x) { return x.id === made.payment.id; });
      const o = l.orders.find(function (x) { return x.id === made.order.id; });
      if (p && p.status === 'pending') { p.status = 'rejected'; p.rejectedAt = new Date().toISOString(); }
      if (o && o.status === 'pending') { o.status = 'rejected'; o.updatedAt = new Date().toISOString(); }
    }).catch(function () {});
    throw e;
  }
}
// Verify with RupantorPay and credit wallet exactly once. Returns outcome object.
async function rupantorVerifyAndCredit(pid, transactionId, expectedSub) {
  const l0 = await enqueue(function () { return loadLedger(); });
  const p0 = l0.payments.find(function (x) { return x.id === pid; });
  if (!p0 || p0.method !== 'rupantorpay') return { ok: false, error: 'পেমেন্ট পাওয়া যায়নি' };
  if (expectedSub && p0.userSub !== expectedSub) return { ok: false, error: 'পেমেন্ট পাওয়া যায়নি' };
  if (p0.status === 'approved') {
    if (p0.orderId) { notifyTelegramOrder(p0.orderId, 'approved').catch(function () {}); triggerDelivery(p0.orderId); }
    return { ok: true, status: 'approved', duplicate: true, balance: balanceOf(l0, p0.userSub), orderId: p0.orderId || null };
  }
  if (!transactionId) return { ok: false, status: p0.status, error: 'Transaction ID পাওয়া যায়নি' };
  const v = await rupantorFetch('/api/payment/verify-payment', { transaction_id: String(transactionId) });
  const st = normRupantorStatus(pickField(v.data, ['status', 'payment_status', 'state']));
  const amt = Number(pickField(v.data, ['amount', 'paid_amount', 'total_amount']));
  const trx = String(pickField(v.data, ['trx_id', 'transaction_id', 'transactionId', 'trxId']) || transactionId).trim();
  if (st === 'cancelled') {
    await mutateLedger(function (l) {
      const p = l.payments.find(function (x) { return x.id === pid; });
      if (p && p.status === 'pending') {
        p.status = 'rejected'; p.rejectedAt = new Date().toISOString(); p.trxId = trx;
        if (p.orderId) { const o = l.orders.find(function (x) { return x.id === p.orderId; }); if (o && o.status === 'pending') { o.status = 'rejected'; o.trxId = trx; o.updatedAt = new Date().toISOString(); } }
      }
    });
    return { ok: false, status: 'rejected', error: 'পেমেন্ট বাতিল হয়েছে' };
  }
  if (st !== 'completed') return { ok: false, status: 'pending', error: 'পেমেন্ট এখনও যাচাই হয়নি' };
  if (!Number.isFinite(amt) || Math.abs(amt - p0.amount) > 0.01) {
    return { ok: false, status: 'pending', error: 'টাকার পরিমাণ মিলছে না' };
  }
  const out = await mutateLedger(function (l) {
    const p = l.payments.find(function (x) { return x.id === pid; });
    if (!p) throw new Error('পেমেন্ট পাওয়া যায়নি');
    if (p.status === 'approved') return { ok: true, status: 'approved', duplicate: true, balance: balanceOf(l, p.userSub) };
    if (p.status !== 'pending') throw new Error('পেমেন্ট আগেই ' + p.status + ' করা হয়েছে');
    const dup = l.payments.some(function (x) { return x.id !== pid && x.trxId === trx && x.status === 'approved'; }) ||
                l.orders.some(function (o) { return o.id !== p.orderId && o.trxId === trx && o.status !== 'rejected' && o.status !== 'refunded'; });
    if (dup) throw new Error('এই Transaction ID আগেই ব্যবহার হয়েছে');
    p.status = 'approved'; p.trxId = trx; p.approvedAt = new Date().toISOString();
    if (p.orderId) {
      const o = l.orders.find(function (x) { return x.id === p.orderId; });
      if (!o) throw new Error('অর্ডার পাওয়া যায়নি');
      if (o.status === 'pending') { o.status = 'approved'; o.trxId = trx; o.paidAt = new Date().toISOString(); o.updatedAt = o.paidAt; }
      else if (o.status !== 'approved') throw new Error('অর্ডার আগেই ' + o.status + ' করা হয়েছে');
      return { ok: true, status: 'approved', orderId: o.id, orderStatus: o.status, balance: balanceOf(l, p.userSub) };
    }
    l.balances[p.userSub] = Math.round((balanceOf(l, p.userSub) + p.amount) * 100) / 100;
    return { ok: true, status: 'approved', balance: balanceOf(l, p.userSub) };
  });
  if (out && out.orderId) {
    // Money received (Approved): tell the bot customer, then deliver.
    notifyTelegramOrder(out.orderId, 'approved').catch(function () {});
    triggerDelivery(out.orderId);
  }
  return out;
}

async function handleRupantorApi(req, res, pathname, query) {
  if (pathname === '/api/rupantor/webhook') {
    // Always 200 so RupantorPay does not retry forever; credit only after verify.
    try {
      let body = {};
      if (req.method === 'POST') {
        const txt = await readBody(req, 64 * 1024).catch(function () { return ''; });
        if (txt) {
          try { body = JSON.parse(txt); }
          catch (e) { try { body = Object.fromEntries(new URLSearchParams(txt)); } catch (e2) { body = {}; } }
        }
      }
      const get = function (k) { return (body && body[k]) || (query && query.get(k)) || ''; };
      const pid = String(get('pid') || '');
      const tid = String(get('transactionId') || get('transaction_id') || get('trx_id') || get('trxId') || '');
      if (!pid) { sendJson(res, 200, { ok: false, error: 'pid missing' }); return true; }
      const out = await rupantorVerifyAndCredit(pid, tid, null);
      sendJson(res, 200, out);
    } catch (e) { sendJson(res, 200, { ok: false, error: (e && e.message) || 'error' }); }
    return true;
  }
  if (pathname !== '/api/rupantor/checkout' && pathname !== '/api/rupantor/order-checkout' && pathname !== '/api/rupantor/verify') return false;
  const user = currentUser(req);
  if (!user || !user.sub) { sendJson(res, 401, { error: 'আগে Google দিয়ে লগইন করুন' }); return true; }
  if (req.method !== 'POST') { sendJson(res, 405, { error: 'Method not allowed' }); return true; }
  const body = await readJson(req, 4096);
  if (pathname === '/api/rupantor/verify') {
    const out = await rupantorVerifyAndCredit(String(body.pid || ''), String(body.transactionId || body.transaction_id || ''), user.sub);
    sendJson(res, out.ok ? 200 : 400, out);
    return true;
  }

  if (pathname === '/api/rupantor/order-checkout') {
    if (!RUPANTOR_API_KEY) { sendJson(res, 503, { error: 'পেমেন্ট সিস্টেম এখনও সেট করা হয়নি' }); return true; }
    try {
      const made = await createRupantorOrder({
        userSub: user.sub, userName: user.name || '', email: user.email || '',
        productKey: String(body.productKey || ''), packageName: String(body.packageName || ''),
        uid: String(body.uid || ''), source: 'website'
      });
      sendJson(res, 200, { payment_url: made.payment_url, pid: made.payment.id, orderId: made.order.id, amount: made.order.price });
    } catch (e) {
      const msg = (e && e.message) || 'পেমেন্ট পেজ তৈরি করা যায়নি';
      sendJson(res, /প্লেয়ার আইডি|প্যাকেজ|Stock Out/.test(msg) ? 400 : 502, { error: msg });
    }
    return true;
  }
  // checkout (Add Money)
  const amount = cleanAmount(body.amount);
  if (amount < 10) throw new Error('কমপক্ষে ১০ টাকা যোগ করতে হবে');
  if (!RUPANTOR_API_KEY) { sendJson(res, 503, { error: 'পেমেন্ট সিস্টেম এখনও সেট করা হয়নি' }); return true; }
  const payment = await mutateLedger(function (l) {
    const p = { id: newId('pay_'), userSub: user.sub, email: user.email || '', method: 'rupantorpay', amount: amount, senderNumber: '', trxId: '', status: 'pending', createdAt: new Date().toISOString() };
    l.payments.push(p);
    return p;
  });
  try {
    const r = await rupantorFetch('/api/payment/checkout', {
      fullname: user.name || 'Zamidar TopUp Customer',
      email: user.email || '',
      amount: amount,
      webhook_url: SITE_BASE + '/api/rupantor/webhook?pid=' + encodeURIComponent(payment.id),
      success_url: SITE_BASE + '/?pay=success&pid=' + encodeURIComponent(payment.id),
      cancel_url: SITE_BASE + '/?pay=cancel&pid=' + encodeURIComponent(payment.id)
    });
    const url = pickField(r.data, ['payment_url', 'paymentUrl', 'url', 'redirect_url']);
    if (!r.ok || !url || !/^https:\/\//i.test(String(url))) throw new Error('পেমেন্ট পেজ তৈরি করা যায়নি, একটু পরে আবার চেষ্টা করুন');
    sendJson(res, 200, { payment_url: String(url), pid: payment.id });
  } catch (e) {
    await mutateLedger(function (l) {
      const p = l.payments.find(function (x) { return x.id === payment.id; });
      if (p && p.status === 'pending') { p.status = 'rejected'; p.rejectedAt = new Date().toISOString(); }
    }).catch(function () {});
    sendJson(res, 502, { error: (e && e.message) || 'পেমেন্ট পেজ তৈরি করা যায়নি' });
  }
  return true;
}


function adminPaymentsPage(res){
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer'});
  res.end(`<!doctype html><html lang="bn"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>অর্ডার - Zamidar TopUp Admin</title>
<style>
*{box-sizing:border-box}body{font-family:system-ui,sans-serif;margin:0;background:#eef3ff;color:#14213d}
.wrap{max-width:760px;margin:0 auto;padding:16px 12px 40px}h2{margin:6px 0 4px}.sub{color:#52607a;font-size:14px;margin:0 0 14px}
.card{background:#fff;border-radius:16px;padding:16px;box-shadow:0 2px 10px rgba(20,60,160,.08);margin-bottom:14px}
input{width:100%;padding:14px;border:1.5px solid #c7d4f2;border-radius:12px;font-size:16px;margin:8px 0}
button{border:0;border-radius:12px;padding:12px 16px;font-size:15px;font-weight:700;cursor:pointer}
.primary{background:#155eef;color:#fff;width:100%}.primary:disabled{opacity:.55}
.err{display:none;background:#ffecec;color:#b42318;border-radius:10px;padding:10px 12px;margin:8px 0;font-weight:600}
.okmsg{display:none;background:#e7f7ec;color:#067647;border-radius:10px;padding:10px 12px;margin:8px 0;font-weight:600}
.tabs{display:flex;gap:8px;overflow-x:auto;padding:4px 0 10px}.tab{background:#fff;color:#155eef;border:1.5px solid #b9ccff;white-space:nowrap;padding:10px 13px}
.tab.on{background:#155eef;color:#fff}.tab .n{background:rgba(255,255,255,.25);border-radius:99px;padding:1px 7px;margin-left:4px}
.item{background:#fff;border-radius:16px;padding:14px;margin:10px 0;box-shadow:0 2px 8px rgba(20,60,160,.07)}
.row{display:flex;justify-content:space-between;gap:10px;align-items:flex-start}.title{font-weight:800;font-size:17px}
.badge{border-radius:99px;padding:4px 10px;font-size:12px;font-weight:800;white-space:nowrap}
.b-pending{background:#fff4d6;color:#93370d}.b-approved{background:#e0ebff;color:#175cd3}.b-completed,.b-delivered{background:#dcfae6;color:#067647}
.b-rejected,.b-refunded{background:#ffe4e0;color:#b42318}.meta{color:#475467;font-size:14px;line-height:1.65;margin-top:6px;word-break:break-word}
.uid{font-size:18px;font-weight:800;letter-spacing:.5px}.acts{display:flex;gap:8px;margin-top:12px}.acts button{flex:1}
.done{background:#067647;color:#fff}.bad{background:#fff1f0;color:#b42318;border:1.5px solid #f3b3ab}.ghost{background:#eef3ff;color:#155eef}
.empty{text-align:center;color:#667085;padding:28px 10px}.top{display:flex;justify-content:space-between;align-items:center;gap:10px}
.small{padding:9px 12px;font-size:13px}h3{margin:18px 2px 4px}
</style>
<body><div class="wrap">
<div class="top"><div><h2>Zamidar TopUp অ্যাডমিন</h2><p class="sub">অর্ডার ও পেমেন্ট দেখুন, ডেলিভারি সম্পন্ন করুন</p></div>
<button id="logoutBtn" class="ghost small" style="display:none" onclick="logout()">লগআউট</button></div>

<div id="loginBox" class="card">
<b>অ্যাডমিন পাসওয়ার্ড দিন</b>
<div id="loginErr" class="err"></div>
<input id="pw" type="password" placeholder="পাসওয়ার্ড" autocomplete="current-password" onkeydown="if(event.key==='Enter')login()">
<button id="loginBtn" class="primary" onclick="login()">লগইন করুন</button>
<p class="sub" style="margin-top:10px">পাসওয়ার্ড ভুল হলে এখানেই লেখা দেখাবে।</p>
</div>

<div id="panel" style="display:none">
<div id="msg" class="okmsg"></div><div id="panelErr" class="err"></div>
<button class="ghost small" onclick="load()">↻ নতুন করে দেখুন</button>
<h3>অর্ডার</h3>
<div class="tabs" id="tabs"></div>
<div id="ords"></div>
<h3>Add Money পেমেন্ট</h3>
<div id="pays"></div>
</div>
</div>
<script>
var tok=localStorage.getItem('ffx_admin')||'', filter='pending', orders=[], payments=[];
function el(id){return document.getElementById(id)}
function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function api(p,o){o=o||{};o.headers=Object.assign({'Content-Type':'application/json','Authorization':'Bearer '+tok},o.headers||{});
 return fetch(p,o).then(function(r){return r.json().catch(function(){return{}}).then(function(d){if(!r.ok){var e=new Error(d.error||'সমস্যা হয়েছে');e.status=r.status;throw e}return d})});}
function showErr(id,m){var e=el(id);e.textContent=m||'';e.style.display=m?'block':'none'}
function msg(m){var e=el('msg');e.textContent=m;e.style.display='block';setTimeout(function(){e.style.display='none'},3500)}
function login(){
 var pw=el('pw').value; showErr('loginErr','');
 if(!pw){showErr('loginErr','আগে পাসওয়ার্ড লিখুন');el('pw').focus();return}
 el('loginBtn').disabled=true;el('loginBtn').textContent='যাচাই হচ্ছে...';
 fetch('/api/admin/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:pw})})
 .then(function(r){return r.json().catch(function(){return{}}).then(function(d){return{ok:r.ok,d:d}})})
 .then(function(x){
   el('loginBtn').disabled=false;el('loginBtn').textContent='লগইন করুন';
   if(!x.ok||!x.d.token){showErr('loginErr',x.d.error||'পাসওয়ার্ড ঠিক নেই');el('pw').select();return}
   tok=x.d.token;localStorage.setItem('ffx_admin',tok);el('pw').value='';openPanel();load();
 })
 .catch(function(){el('loginBtn').disabled=false;el('loginBtn').textContent='লগইন করুন';showErr('loginErr','যোগাযোগ করা যাচ্ছে না, আবার চেষ্টা করুন')});
}
function logout(){tok='';localStorage.removeItem('ffx_admin');el('panel').style.display='none';el('loginBox').style.display='block';el('logoutBtn').style.display='none'}
function openPanel(){el('loginBox').style.display='none';el('panel').style.display='block';el('logoutBtn').style.display='block'}
var LABEL={pending:'টাকা আসেনি',approved:'টাকা এসেছে — ডেলিভারি বাকি',completed:'সম্পন্ন',delivered:'সম্পন্ন',rejected:'ব্যর্থ/বাতিল',refunded:'রিফান্ড'};
function inFilter(o){
 if(filter==='all')return true;
 if(filter==='completed')return o.status==='completed'||o.status==='delivered';
 if(filter==='failed')return o.status==='rejected'||o.status==='refunded';
 return o.status===filter;
}
function count(f){var old=filter;filter=f;var n=orders.filter(inFilter).length;filter=old;return n}
function renderTabs(){
 var defs=[['pending','Pending · টাকা আসেনি'],['approved','Approved · টাকা এসেছে'],['completed','Complete · শেষ'],['failed','Failed · বাতিল'],['all','সব']];
 el('tabs').innerHTML=defs.map(function(d){return '<button class="tab'+(filter===d[0]?' on':'')+'" onclick="setFilter(\\\''+d[0]+'\\\')">'+d[1]+'<span class="n">'+count(d[0])+'</span></button>'}).join('');
}
function setFilter(f){filter=f;renderTabs();renderOrders()}
function fmtTime(v){if(!v)return'';var d=new Date(v);return isNaN(d)?esc(v):d.toLocaleString('bn-BD',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'})}
function renderOrders(){
 var list=orders.filter(inFilter);
 el('ords').innerHTML=list.length?list.map(function(o){
  var acts='';
  if(o.status==='approved'){
   acts='<div class="acts"><button class="ghost" onclick="deliver(\\''+esc(o.id)+'\\')">↻ অটো ডেলিভারি আবার চেষ্টা</button>'+
        '<button class="done" onclick="ostatus(\\''+esc(o.id)+'\\',\\'completed\\')">✓ ডায়মন্ড দিয়েছি — Complete</button>'+
        '<button class="bad" onclick="ostatus(\\''+esc(o.id)+'\\',\\'refunded\\')">ভুল UID — ওয়ালেটে ফেরত</button></div>';
  } else if(o.status==='pending'){
   acts='<div class="meta" style="color:#b42318;font-weight:700">⚠ টাকা আসেনি — ডেলিভারি দেবেন না</div>'+
        '<div class="acts"><button class="bad" onclick="ostatus(\\''+esc(o.id)+'\\',\\'rejected\\')">বাতিল করুন</button></div>';
  }
  var pay=o.payWith==='wallet'?'ওয়ালেট ব্যালেন্স':(o.payWith==='rupantorpay'?'RupantorPay':esc(o.method||'সরাসরি পেমেন্ট'));
  return '<div class="item"><div class="row"><div class="title">'+esc(o.packageLabel||o.packageName||'প্যাকেজ')+'</div>'+
   '<span class="badge b-'+esc(o.status)+'">'+esc(LABEL[o.status]||o.status)+'</span></div>'+
   '<div class="meta"><span class="uid">UID: '+esc(o.uid)+'</span><br>দাম: <b>'+esc(o.price)+'৳</b> · '+pay+
   (o.trxId?'<br>TrxID: '+esc(o.trxId):'')+
   (o.deliveryStatus?'<br>ডেলিভারি: <b>'+esc(o.deliveryStatus)+'</b>'+(o.deliveryError?' — '+esc(o.deliveryError):''):'')+
   (o.refundedToWallet?'<br>ওয়ালেটে ফেরত গেছে: <b>'+esc(o.refundAmount||o.price)+'৳</b>'+(o.refundWalletBalance!==undefined?' · ওয়ালেট ব্যালেন্স এখন: <b>'+esc(o.refundWalletBalance)+'৳</b>':''):'')+
   (o.telegramChatId?'<br>📱 Telegram বটের অর্ডার · '+esc(o.telegramName||o.userName||'')+' · Chat ID: '+esc(o.telegramChatId):'')+
   '<br>'+esc(o.email||'')+'<br>'+fmtTime(o.createdAt)+'</div>'+acts+'</div>';
 }).join(''):'<div class="item empty">এই তালিকায় কোনো অর্ডার নেই</div>';
}
function renderPayments(){
 el('pays').innerHTML=payments.length?payments.map(function(p){
  var acts='';
  if(p.status==='pending'&&!p.orderId){
   acts='<div class="acts"><button class="done" onclick="act(\\'/api/admin/payments/'+esc(p.id)+'/approve\\')">অনুমোদন</button>'+
        '<button class="bad" onclick="act(\\'/api/admin/payments/'+esc(p.id)+'/reject\\')">বাতিল</button></div>';
  }
  return '<div class="item"><div class="row"><div class="title">'+esc(p.amount)+'৳</div>'+
   '<span class="badge b-'+esc(p.status)+'">'+esc(LABEL[p.status]||p.status)+'</span></div>'+
   '<div class="meta">'+esc(p.method||'')+(p.orderId?' · অর্ডারের পেমেন্ট':' · Add Money')+
   (p.senderNumber?'<br>নম্বর: '+esc(p.senderNumber):'')+(p.trxId?'<br>TrxID: '+esc(p.trxId):'')+
   '<br>'+esc(p.email||'')+'<br>'+fmtTime(p.createdAt)+'</div>'+acts+'</div>';
 }).join(''):'<div class="item empty">কোনো পেমেন্ট নেই</div>';
}
function act(p){if(p.indexOf('/reject')>0&&!confirm('এই পেমেন্ট বাতিল করবেন?'))return;
 api(p,{method:'POST',body:'{}'}).then(function(){msg('হয়ে গেছে');load()}).catch(function(e){showErr('panelErr',e.message)});}
function ostatus(id,st){
 var q=st==='completed'?'ডায়মন্ড পাঠানো হয়ে গেছে? অর্ডার Complete করবেন?':(st==='refunded'?'ভুল প্লেয়ার আইডি নিশ্চিত? ডেলিভারি হয়নি তো? অর্ডারের পুরো টাকা কাস্টমারের ওয়েবসাইট ওয়ালেটে ফেরত যাবে, আর My Orders-এ বাংলায় নোট দেখাবে।':'অর্ডার বাতিল করবেন? টাকা আসেনি বলে ওয়ালেটে কিছু ফিরবে না।');
 if(!confirm(q))return;
 api('/api/admin/orders/'+id+'/status',{method:'POST',body:JSON.stringify({status:st})})
 .then(function(){msg(st==='completed'?'অর্ডার Complete হয়েছে':'অর্ডার বাতিল/রিফান্ড হয়েছে');load()})
 .catch(function(e){showErr('panelErr',e.message)});
}
function deliver(id){
 api('/api/admin/orders/'+id+'/deliver',{method:'POST',body:'{}'})
 .then(function(r){msg(r.order&&r.order.status==='completed'?'ডেলিভারি হয়ে গেছে':'চেষ্টা শেষ — অবস্থা দেখুন');load()})
 .catch(function(e){showErr('panelErr',e.message)});
}
function load(){
 showErr('panelErr','');
 Promise.all([api('/api/admin/orders'),api('/api/admin/payments')]).then(function(r){
  orders=r[0].orders||[];payments=r[1].payments||[];openPanel();renderTabs();renderOrders();renderPayments();
 }).catch(function(e){
  if(e.status===401){logout();showErr('loginErr','আবার পাসওয়ার্ড দিয়ে লগইন করুন');}
  else showErr('panelErr',e.message);
 });
}
if(tok){openPanel();load();}
</script></body></html>`);
}

async function handleApi(req, res, pathname, query) {
  try {
    if (req.method === 'POST' && pathname === '/api/admin/login') {
      if (!ADMIN_PASSWORD) return sendJson(res, 503, { error: 'Render এ FFX-PASS সেট করা নেই। Environment এ FFX-PASS যোগ করে আবার Deploy করুন।' });
      const ip = clientIp(req);
      const wait = lockedFor(ip);
      if (wait > 0) return sendJson(res, 429, { error: 'অনেকবার ভুল হয়েছে। ' + Math.ceil(wait / 60000) + ' মিনিট পরে আবার চেষ্টা করুন।' });
      const body = await readJson(req, 4096);
      if (typeof body.password === 'string' && safeEq(body.password, ADMIN_PASSWORD)) {
        fails.delete(ip);
        const t = makeToken();
        return sendJson(res, 200, { token: t.token, expires: t.expires });
      }
      recordFail(ip);
      await new Promise(function (r) { setTimeout(r, 500); });
      return sendJson(res, 401, { error: 'পাসওয়ার্ড ঠিক নেই' });
    }

    if (req.method === 'GET' && pathname === '/api/me') {
      return sendJson(res, 200, { user: currentUser(req) });
    }
    if (req.method === 'GET' && pathname === '/api/uid-check') {
      const uid = String(query.get('uid') || '').trim();
      if (!/^\d{5,15}$/.test(uid)) return sendJson(res, 400, { ok: false, error: 'সঠিক প্লেয়ার আইডি দিন' });
      const ip = clientIp(req), now = Date.now();
      const bucket = (uidCheckRate.get(ip) || []).filter(function (t) { return now - t < 60000; });
      if (bucket.length >= 20) return sendJson(res, 429, { ok: false, error: 'একটু পরে আবার চেষ্টা করুন' });
      bucket.push(now); uidCheckRate.set(ip, bucket);
      const r = await tgCheckUid(uid);
      if (r.status === 'ok') {
        return sendJson(res, 200, { ok: true, name: r.name, nickname: r.name,
          level: r.level, region: r.region, fields: r.fields, raw: r.raw });
      }
      if (r.status === 'notfound') return sendJson(res, 404, { ok: false, error: 'এই আইডির কোনো প্লেয়ার পাওয়া যায়নি' });
      return sendJson(res, 502, { ok: false, error: 'নাম চেক করা যায়নি, আবার চেষ্টা করুন' });
    }
    if (await handleRupantorApi(req, res, pathname, query)) return;
    if (await handlePaymentApi(req, res, pathname)) return;

    if (!pathname.startsWith('/api/admin/')) return sendJson(res, 404, { error: 'Not found' });
    if (!isAuthed(req)) return sendJson(res, 401, { error: 'লগইন করুন' });

    if (req.method === 'GET' && pathname === '/api/admin/config') {
      return sendJson(res, 200, currentView());
    }

    if (req.method === 'POST' && pathname === '/api/admin/packages') {
      const body = await readJson(req, 128 * 1024);
      const cur = Object.assign({}, (config.prod || {}).ff, { packages: body.packages });
      const prod = Object.assign({}, config.prod, { ff: sanitizeProd(cur) });
      await commit(Object.assign({}, config, { prod: prod }), 'Update FF Like packages', [], []);
      return sendJson(res, 200, currentView());
    }

    if (req.method === 'POST' && pathname === '/api/admin/product') {
      const body = await readJson(req, 128 * 1024);
      const p = PRODUCTS.filter(function (x) { return x.key === body.key; })[0];
      if (!p) return sendJson(res, 400, { error: 'প্রোডাক্ট পাওয়া যায়নি' });
      const patch = (body.patch && typeof body.patch === 'object') ? body.patch : {};
      const cur = Object.assign({}, (config.prod || {})[p.key]);
      ['name', 'title', 'pill', 'packages', 'rules'].forEach(function (f) {
        if (!(f in patch)) return;
        if (patch[f] === null || patch[f] === '') delete cur[f]; else cur[f] = patch[f];
      });
      const clean = sanitizeProd(cur);
      const prod = Object.assign({}, config.prod);
      if (Object.keys(clean).length) prod[p.key] = clean; else delete prod[p.key];
      await commit(Object.assign({}, config, { prod: Object.keys(prod).length ? prod : null }), 'Update product ' + p.key, [], []);
      return sendJson(res, 200, currentView());
    }

    if (req.method === 'POST' && pathname === '/api/admin/texts') {
      const body = await readJson(req, 32 * 1024);
      const T = Object.assign({}, config.texts);
      Object.keys(body.texts || {}).forEach(function (id) {
        const t = TEXTS.filter(function (x) { return x.id === id; })[0];
        if (!t) throw new Error('ভুল ফিল্ড');
        let v = String(body.texts[id] == null ? '' : body.texts[id]).trim().slice(0, t.max);
        if (t.url) v = cleanUrl(v);
        if (v) T[id] = v; else delete T[id];
      });
      await commit(Object.assign({}, config, { texts: Object.keys(T).length ? T : null }), 'Update texts', [], []);
      return sendJson(res, 200, currentView());
    }

    if (req.method === 'POST' && pathname === '/api/admin/upload') {
      const body = await readJson(req, Math.ceil(MAX_UPLOAD_BYTES * 1.4) + 1024);
      if (IMG_KEYS.indexOf(body.kind) === -1) return sendJson(res, 400, { error: 'ভুল ধরন' });
      const kind = IMAGES[body.kind];
      const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(body.dataUrl || ''));
      if (!m) return sendJson(res, 400, { error: 'শুধু PNG, JPG বা WEBP ছবি দিন' });
      const buf = Buffer.from(m[2], 'base64');
      if (buf.length > MAX_UPLOAD_BYTES) return sendJson(res, 413, { error: 'ছবি ৩MB এর বেশি বড়' });
      const ext = detectImage(buf);
      if (!ext) return sendJson(res, 400, { error: 'ছবিটা ঠিক নেই' });
      const fname = kind.prefix + '-' + Date.now() + '.' + ext;
      const old = imgGet(config, body.kind);
      const next = Object.assign({}, config);
      imgSet(next, body.kind, fname);
      await commit(next, 'Update ' + kind.prefix, [{ name: fname, buf: buf }], old ? [old] : []);
      return sendJson(res, 200, currentView());
    }

    if (req.method === 'POST' && pathname === '/api/admin/quick') {
      const body = await readJson(req, 8 * 1024);
      const next = Object.assign({}, config, { quick: sanitizeQuick(body.items) });
      await commit(next, 'Update quick buttons', [], []);
      return sendJson(res, 200, currentView());
    }

    if (req.method === 'POST' && pathname === '/api/admin/banner') {
      const body = await readJson(req, Math.ceil(MAX_UPLOAD_BYTES * 1.4) + 1024);
      const act = body.action;
      const list = bannerList().slice();
      const add = [], del = [];
      const idx = Number(body.index);
      const readImg = function () {
        const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(body.dataUrl || ''));
        if (!m) throw new Error('শুধু PNG, JPG বা WEBP ছবি দিন');
        const buf = Buffer.from(m[2], 'base64');
        if (buf.length > MAX_UPLOAD_BYTES) throw new Error('ছবি ৩MB এর বেশি বড়');
        const ext = detectImage(buf);
        if (!ext) throw new Error('ছবিটা ঠিক নেই');
        return { name: 'banner-' + Date.now() + '-' + Math.floor(Math.random() * 10000) + '.' + ext, buf: buf };
      };
      const okIdx = function (i) { return Number.isInteger(i) && i >= 0 && i < list.length; };
      if (act === 'add') {
        if (list.length >= MAX_BANNERS) throw new Error('সর্বোচ্চ ' + MAX_BANNERS + 'টি ব্যানার রাখা যাবে');
        const f = readImg(); add.push(f); list.push(f.name);
      } else if (act === 'replace') {
        if (!okIdx(idx)) throw new Error('ব্যানার পাওয়া যায়নি');
        const f = readImg(); add.push(f);
        const old = list[idx]; list[idx] = f.name;
        if (isUploaded(old)) del.push(old);
      } else if (act === 'delete') {
        if (list.length <= 1) throw new Error('কমপক্ষে ১টি ব্যানার রাখতে হবে');
        if (!okIdx(idx)) throw new Error('ব্যানার পাওয়া যায়নি');
        const old = list.splice(idx, 1)[0];
        if (isUploaded(old)) del.push(old);
      } else if (act === 'move') {
        const to = idx + (body.dir === 'up' ? -1 : 1);
        if (!okIdx(idx) || to < 0 || to >= list.length) throw new Error('সরানো যাচ্ছে না');
        const t = list[idx]; list[idx] = list[to]; list[to] = t;
      } else {
        throw new Error('ভুল কাজ');
      }
      const next = Object.assign({}, config, { banners: list });
      await commit(next, 'Update banners', add, del);
      return sendJson(res, 200, currentView());
    }

    if (req.method === 'POST' && pathname === '/api/admin/reset') {
      const body = await readJson(req, 4096);
      const next = Object.assign({}, config);
      let del = [];
      if (body.kind === 'packages' || body.kind === 'product') {
        const key = body.kind === 'packages' ? 'ff' : body.key;
        const prod = Object.assign({}, config.prod);
        if (body.kind === 'packages') { const c = Object.assign({}, prod.ff); delete c.packages; if (Object.keys(c).length) prod.ff = c; else delete prod.ff; }
        else delete prod[key];
        next.prod = Object.keys(prod).length ? prod : null;
      } else if (body.kind === 'text') {
        const T = Object.assign({}, config.texts); delete T[body.id];
        next.texts = Object.keys(T).length ? T : null;
      } else if (body.kind === 'quick') {
        next.quick = null;
      } else if (body.kind === 'banners') {
        del = (config.banners || []).filter(isUploaded);
        next.banners = null;
      } else {
        if (IMG_KEYS.indexOf(body.kind) === -1) return sendJson(res, 400, { error: 'ভুল ধরন' });
        const old = imgGet(config, body.kind);
        if (old) del = [old];
        imgSet(next, body.kind, null);
      }
      await commit(next, 'Reset ' + String(body.kind), [], del);
      return sendJson(res, 200, currentView());
    }

    if (req.method === 'POST' && pathname === '/api/admin/resync') {
      ready = initStorage();
      await ready;
      return sendJson(res, 200, currentView());
    }

    return sendJson(res, 404, { error: 'Not found' });
  } catch (e) {
    if (e && e.message === 'too_large') return sendJson(res, 413, { error: 'ডাটা অনেক বড়' });
    if (e && e.message === 'bad_json') return sendJson(res, 400, { error: 'ভুল ডাটা' });
    return sendJson(res, 400, { error: (e && e.message) || 'কিছু একটা সমস্যা হয়েছে' });
  }
}

function sendInfoPage(res, title, bodyHtml) {
  const html = '<!DOCTYPE html><html lang="bn"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>' + title + ' - Zamidar TopUp</title>' +
    '<style>body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#eef4ff;color:#10233f}' +
    'header{background:linear-gradient(135deg,#0b3d91,#1e6fd9);color:#fff;padding:28px 20px;text-align:center}' +
    'header h1{margin:0;font-size:26px}header p{margin:6px 0 0;opacity:.9}' +
    'main{max-width:760px;margin:24px auto;padding:0 16px 40px}' +
    '.card{background:#fff;border-radius:16px;padding:24px;box-shadow:0 4px 20px rgba(11,61,145,.12)}' +
    'h2{color:#0b3d91;font-size:18px;margin:22px 0 8px}h2:first-child{margin-top:0}' +
    'p,li{line-height:1.7;font-size:15px}a{color:#1e6fd9}' +
    '.back{display:inline-block;margin-top:20px;background:#1e6fd9;color:#fff;text-decoration:none;padding:10px 18px;border-radius:999px}' +
    '</style></head><body><header><h1>Zamidar TopUp</h1><p>' + title + '</p></header>' +
    '<main><div class="card">' + bodyHtml +
    '<a class="back" href="/">← হোমে ফিরুন (Back to Home)</a>' +
    '</div></main></body></html>';
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
  res.end(html);
}

function sendPrivacy(res) {
  sendInfoPage(res, 'Privacy Policy',
    '<h2>আমরা কী তথ্য নিই (What we collect)</h2>' +
    '<p>Google দিয়ে লগইন করলে আমরা শুধু আপনার <b>নাম, ইমেইল ঠিকানা ও প্রোফাইল ছবি</b> পাই। ' +
    'When you sign in with Google, we receive only your name, email address and profile picture.</p>' +
    '<p>আমরা আপনার Google <b>পাসওয়ার্ড কখনোই পাই না বা সংগ্রহ করি না</b>। ' +
    'We never receive or collect your Google password.</p>' +
    '<h2>তথ্য কেন ব্যবহার হয় (How we use it)</h2>' +
    '<ul><li>আপনার অ্যাকাউন্ট চেনার জন্য (to identify your account)</li>' +
    '<li>আপনার দেওয়া Game UID ও অর্ডারের তথ্য শুধু টপ-আপ ডেলিভারি দেওয়ার জন্য ব্যবহার হয় ' +
    '(your Game UID and order details are used only to deliver your top-up)</li>' +
    '<li>bKash/Nagad পেমেন্ট যাচাইয়ের জন্য Transaction ID ব্যবহার হয় ' +
    '(payment Transaction IDs are used to verify bKash/Nagad payments)</li></ul>' +
    '<h2>তথ্য বিক্রি হয় না (No data selling)</h2>' +
    '<p>আমরা আপনার ব্যক্তিগত তথ্য কারো কাছে বিক্রি বা ভাড়া দিই না। ' +
    'We do not sell or rent your personal information to anyone.</p>' +
    '<h2>Cookies</h2>' +
    '<p>লগইন সেশন মনে রাখার জন্য একটি cookie ব্যবহার হয়, যাতে বারবার লগইন করতে না হয়। ' +
    'We use a cookie to keep you signed in.</p>' +
    '<h2>যোগাযোগ (Contact)</h2>' +
    '<p>কোনো প্রশ্ন থাকলে Telegram-এ যোগাযোগ করুন: ' +
    '<a href="https://t.me/aloktopup2">https://t.me/aloktopup2</a></p>');
}

function sendTerms(res) {
  sendInfoPage(res, 'Terms of Service',
    '<h2>সেবা সম্পর্কে (About the service)</h2>' +
    '<p>Zamidar TopUp থেকে Free Fire ডায়মন্ড ও প্যাকেজ কেনা যায়। অর্ডারের সময় সঠিক Game UID দেওয়া ক্রেতার দায়িত্ব। ' +
    'Zamidar TopUp sells Free Fire diamonds and packages. Providing the correct Game UID is the buyer\'s responsibility.</p>' +
    '<h2>ভুল UID (Wrong UID)</h2>' +
    '<p>ভুল প্লেয়ার আইডি দিলে আর ডেলিভারি না হলে অর্ডারের টাকা আপনার ওয়েবসাইট ওয়ালেটে ফেরত যোগ হবে, সঠিক আইডি দিয়ে আবার অর্ডার করতে পারবেন। ' +
    'তবে ডায়মন্ড যদি অন্য কারো অ্যাকাউন্টে পৌঁছে যায়, তা ফেরত আনা সম্ভব নয় — অর্ডারের আগে UID ও ইন-গেম নাম ভালো করে মিলিয়ে নিন। ' +
    'If a wrong Player ID makes delivery fail, the order amount is credited back to your website wallet. ' +
    'Top-ups already delivered to another account cannot be recovered. Please double-check your UID and in-game name before ordering.</p>' +
    '<h2>রিফান্ড (Refund)</h2>' +
    '<p>ডেলিভারি ব্যর্থ হলে (ডায়মন্ড না পৌঁছালে) পুরো টাকা ওয়েবসাইট ওয়ালেটে ফেরত দেওয়া হবে। ' +
    'If delivery fails, the full amount is credited back to your website wallet.</p>' +
    '<h2>পেমেন্ট (Payment)</h2>' +
    '<p>bKash/Nagad-এ পেমেন্ট করে সঠিক Transaction ID দিতে হবে। ভুল Transaction ID দিলে অর্ডার দেরি হতে পারে। ' +
    'Please provide the correct bKash/Nagad Transaction ID after payment.</p>' +
    '<h2>যোগাযোগ (Contact)</h2>' +
    '<p>সাহায্যের জন্য Telegram: <a href="https://t.me/aloktopup2">https://t.me/aloktopup2</a></p>');
}

const server = http.createServer((req, res) => {
  ready.then(function () { handle(req, res); }).catch(function () {
    try { res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('500 Internal Server Error'); } catch (e) {}
  });
});

function handle(req, res) {
  if (String(req.headers.host || '').toLowerCase().startsWith('biplob-topup.onrender.com')) {
    res.writeHead(301, { Location: 'https://zamidartopup.com' + req.url });
    return res.end();
  }
  let pathname;
  try {
    pathname = decodeURI(req.url.split('?')[0]);
  } catch (e) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('400 Bad Request');
  }

  if (pathname.startsWith('/auth/')) {
    let query; try { query = new URL(req.url, 'http://localhost').searchParams; } catch (e) { query = new URLSearchParams(); }
    return handleGoogleAuth(req, res, pathname, query);
  }

  if (req.method === 'POST' && pathname === '/api/telegram/webhook') {
    const tgSecret = telegramWebhookSecret();
    if (tgSecret && String(req.headers['x-telegram-bot-api-secret-token'] || '') !== tgSecret) {
      res.writeHead(403, { 'Content-Type': 'application/json' }); return res.end('{"ok":false}');
    }
    let body=''; req.on('data',function(c){body+=c; if(body.length>100000) req.destroy();});
    req.on('end',function(){
      // Answer Telegram at once; the order flow runs after.
      res.writeHead(200,{'Content-Type':'application/json'}); res.end('{"ok":true}');
      try {
        const up = JSON.parse(body || '{}');
        handleTelegramUpdate(up).catch(function () {});
      } catch (e) {}
    });
    return;
  }

  if (pathname.startsWith('/api/')) {
    let query; try { query = new URL(req.url, 'http://localhost').searchParams; } catch (e) { query = new URLSearchParams(); }
    return handleApi(req, res, pathname, query);
  }

  if (req.method === 'GET' && (pathname === '/privacy' || pathname === '/privacy/')) {
    return sendPrivacy(res);
  }

  if (req.method === 'GET' && (pathname === '/terms' || pathname === '/terms/')) {
    return sendTerms(res);
  }


  if (req.method === 'GET' && pathname === '/sitemap.xml') {
    res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
    return res.end('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n<url><loc>https://zamidartopup.com/</loc></url>\n<url><loc>https://zamidartopup.com/privacy</loc></url>\n<url><loc>https://zamidartopup.com/terms</loc></url>\n</urlset>\n');
  }

  if (req.method === 'GET' && pathname === '/robots.txt') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
    return res.end('User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\nSitemap: https://zamidartopup.com/sitemap.xml\n');
  }

  if (pathname === '/admin/payments') { return adminPaymentsPage(res); }
  if (pathname === '/admin' || pathname === '/admin/') {
    const f = path.join(ROOT_DIR, 'admin.html');
    return fs.readFile(f, function (err, data) {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('admin.html পাওয়া যায়নি');
      }
      res.writeHead(200, {
        'Content-Type': MIME_TYPES['.html'],
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex, nofollow',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'no-referrer'
      });
      res.end(data);
    });
  }

  if (pathname.startsWith('/uploads/')) {
    const name = pathname.slice('/uploads/'.length);
    if (!SAFE_FILE.test(name)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404 Not Found');
    }
    return serveFile(path.join(UPLOAD_DIR, name), res, 'public, max-age=31536000, immutable');
  }

  if (pathname === '/' || pathname === '' || pathname === '/index.html' || pathname === '/FFX.html') {
    return sendHome(req, res);
  }

  const filePath = path.normalize(path.join(ROOT_DIR, pathname));
  const rel = path.relative(ROOT_DIR, filePath);
  const base = path.basename(filePath).toLowerCase();
  const insideData = filePath === DATA_DIR || filePath.startsWith(DATA_DIR + path.sep);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('403 Forbidden');
  }
  if (insideData || BLOCKED_NAMES.has(base) || base.startsWith('.') || rel.split(path.sep).some(function (p) { return p === 'node_modules' || p.startsWith('.'); })) {
    return sendHome(req, res);
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {

      return sendHome(req, res);
    }
    serveFile(filePath, res, 'public, max-age=3600');
  });
}

function serveFile(filePath, res, cache) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  const stream = fs.createReadStream(filePath);
  stream.on('open', () => {
    res.setHeader('Content-Type', contentType);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', cache || 'public, max-age=3600');
    stream.pipe(res);
  });
  stream.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
    } else {
      res.end();
    }
  });
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on port ${PORT}`);
  if (!ADMIN_PASSWORD) console.log('⚠️  FFX-PASS সেট করা নেই — /admin লগইন বন্ধ থাকবে');
  console.log(USE_GH ? 'Storage: GitHub (' + (GH_REPO || '?') + ' @ ' + GH_BRANCH + ')' : 'Storage: লোকাল (FFX-G সেট করা নেই)');
});
// Telegram bot webhook auto-set
(function(){
  var token=(process.env.TELEGRAM_BOT_TOKEN||'').trim();
  if(!token) return;
  fetch(TELEGRAM_API_BASE + '/bot' + token + '/setWebhook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: SITE_BASE + '/api/telegram/webhook', secret_token: telegramWebhookSecret() })
  }).catch(function () {});
})();

