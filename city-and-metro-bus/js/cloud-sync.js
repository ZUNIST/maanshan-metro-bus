'use strict';
// GitHub 私有仓库云同步（v5.38）：
// 支持网页版与本地单文件 HTML（file://）直连 GitHub REST API。
// 默认同步范围：全部手动存档 + 每个进度最新 1 个自动存档（归一化为 <gameId>.auto）。
(function (CM) {
  const U = CM.U, CFG = CM.CFG;
  const CFG_KEY = (CFG && CFG.saves && CFG.saves.prefix ? CFG.saves.prefix : 'cm1.') + 'cloudSync.cfg';
  const STATE_KEY = (CFG && CFG.saves && CFG.saves.prefix ? CFG.saves.prefix : 'cm1.') + 'cloudSync.state';
  const INDEX_VERSION = 1;
  const AUTOSAVE_MIN_GAP_MS = 5 * 60 * 1000;

  const DEFAULT_CFG = {
    enabled: false,
    repo: '',
    branch: 'main',
    prefix: 'cmsave',
    token: '',
    autoOnManual: true,
    autoOnAutosave: false,
    conflictPolicy: 'keep-both', // 'keep-both' | 'remote' | 'local'
  };

  function defaultState() {
    return { lastSyncAt: 0, lastStatus: 'idle', lastMsg: '', synced: {} };
  }

  function safeReadJson(key, fallback) {
    try {
      const s = localStorage.getItem(key);
      if (!s) return fallback();
      const o = JSON.parse(s);
      return (o && typeof o === 'object') ? o : fallback();
    } catch (e) {
      return fallback();
    }
  }

  function safeWriteJson(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* ignore */ }
  }

  function normalizeRepo(raw) {
    let s = String(raw || '').trim();
    s = s.replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/^\/+|\/+$/g, '');
    return s;
  }

  function normalizePrefix(raw) {
    return String(raw || 'cmsave').trim().replace(/^\/+|\/+$/g, '') || 'cmsave';
  }

  function encodePath(path) {
    return String(path).split('/').map(function (seg) { return encodeURIComponent(seg); }).join('/');
  }

  function utf8ToBytes(str) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
    const bin = unescape(encodeURIComponent(str));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function bytesToUtf8(u8) {
    if (typeof TextDecoder !== 'undefined') return new TextDecoder().decode(u8);
    let s = '';
    for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
    return decodeURIComponent(escape(s));
  }

  async function readStreamAll(stream) {
    const reader = stream.getReader();
    const chunks = [];
    let total = 0;
    while (true) {
      const step = await reader.read();
      if (step.done) break;
      const v = step.value;
      if (v && v.byteLength) { chunks.push(v); total += v.byteLength; }
    }
    const out = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) { out.set(c, off); off += c.byteLength; }
    return out;
  }

  async function compressText(text) {
    const raw = utf8ToBytes(text);
    if (typeof CompressionStream === 'function') {
      try {
        const cs = new CompressionStream('gzip');
        const writer = cs.writable.getWriter();
        writer.write(raw);
        writer.close();
        const gz = await readStreamAll(cs.readable);
        return { bytes: gz, encoding: 'gzip', rawSize: raw.byteLength };
      } catch (e) { /* 回退纯文本 */ }
    }
    return { bytes: raw, encoding: 'plain', rawSize: raw.byteLength };
  }

  async function decompressBytes(bytes, encoding) {
    if (encoding === 'gzip') {
      if (typeof DecompressionStream !== 'function') {
        throw new Error('当前浏览器不支持 gzip 解压（DecompressionStream），请升级浏览器');
      }
      const ds = new DecompressionStream('gzip');
      const writer = ds.writable.getWriter();
      writer.write(bytes);
      writer.close();
      const raw = await readStreamAll(ds.readable);
      return bytesToUtf8(raw);
    }
    return bytesToUtf8(bytes);
  }

  function cleanB64(b64) {
    return String(b64 || '').replace(/\s+/g, '');
  }

  const CS = {};
  let syncLock = null;
  let lastAutoSyncAt = 0;

  CS.isFileProtocol = function () {
    return typeof location !== 'undefined' && location.protocol === 'file:';
  };

  CS.getConfig = function () {
    const saved = safeReadJson(CFG_KEY, function () { return {}; });
    const cfg = Object.assign({}, DEFAULT_CFG, saved);
    cfg.repo = normalizeRepo(cfg.repo);
    cfg.branch = String(cfg.branch || 'main').trim() || 'main';
    cfg.prefix = normalizePrefix(cfg.prefix);
    cfg.token = String(cfg.token || '').trim();
    if (['keep-both', 'remote', 'local'].indexOf(cfg.conflictPolicy) < 0) cfg.conflictPolicy = 'keep-both';
    return cfg;
  };

  CS.setConfig = function (patch) {
    const next = Object.assign(CS.getConfig(), patch || {});
    next.repo = normalizeRepo(next.repo);
    next.branch = String(next.branch || 'main').trim() || 'main';
    next.prefix = normalizePrefix(next.prefix);
    next.token = String(next.token || '').trim();
    safeWriteJson(CFG_KEY, next);
    return next;
  };

  CS.getState = function () {
    const st = safeReadJson(STATE_KEY, defaultState);
    if (!st.synced || typeof st.synced !== 'object') st.synced = {};
    return st;
  };

  function saveState(st) {
    safeWriteJson(STATE_KEY, st);
  }

  CS.isConfigured = function (cfg) {
    const c = cfg || CS.getConfig();
    return !!(c.repo && c.repo.indexOf('/') > 0 && c.token);
  };

  // 导出/导入配置码（方便本地单文件升级新版本 HTML 或跨设备迁移设置）
  CS.exportConfigCode = function () {
    const c = CS.getConfig();
    const payload = {
      v: 1,
      repo: c.repo,
      branch: c.branch,
      prefix: c.prefix,
      token: c.token,
      autoOnManual: !!c.autoOnManual,
      autoOnAutosave: !!c.autoOnAutosave,
      conflictPolicy: c.conflictPolicy,
    };
    return 'cm-sync-v1:' + U.bytesToB64(utf8ToBytes(JSON.stringify(payload)));
  };

  CS.importConfigCode = function (code) {
    const s = String(code || '').trim();
    if (!s.startsWith('cm-sync-v1:')) throw new Error('配置码格式无效（应以 cm-sync-v1: 开头）');
    const json = bytesToUtf8(U.b64ToBytes(s.slice('cm-sync-v1:'.length)));
    const obj = JSON.parse(json);
    if (!obj || obj.v !== 1 || !obj.repo || !obj.token) throw new Error('配置码内容不完整');
    return CS.setConfig({
      enabled: true,
      repo: obj.repo,
      branch: obj.branch || 'main',
      prefix: obj.prefix || 'cmsave',
      token: obj.token,
      autoOnManual: obj.autoOnManual !== false,
      autoOnAutosave: !!obj.autoOnAutosave,
      conflictPolicy: obj.conflictPolicy || 'keep-both',
    });
  };

  // ---------------- GitHub REST API ----------------
  async function ghReq(cfg, method, apiPath, bodyObj) {
    const fetchFn = CS._fetch || (typeof fetch === 'function' ? fetch : null);
    if (!fetchFn) throw new Error('当前环境不支持网络请求（fetch 不可用）');
    const url = 'https://api.github.com' + apiPath;
    const headers = {
      'Accept': 'application/vnd.github+json',
      'Authorization': 'Bearer ' + cfg.token,
      'X-GitHub-Api-Version': '2022-11-28',
    };
    const init = { method: method, headers: headers, cache: 'no-store' };
    if (bodyObj !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(bodyObj);
    }
    const resp = await fetchFn(url, init);
    let data = null;
    const text = await resp.text();
    if (text) {
      try { data = JSON.parse(text); } catch (e) { data = { message: text }; }
    }
    if (!resp.ok) {
      const msg = (data && data.message) ? data.message : ('HTTP ' + resp.status);
      const err = new Error('GitHub API 错误（' + resp.status + '）：' + msg);
      err.status = resp.status;
      err.ghMessage = msg;
      throw err;
    }
    return data;
  }

  function repoParts(cfg) {
    const parts = normalizeRepo(cfg.repo).split('/');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      throw new Error('仓库名称格式应为「用户名/仓库名」，例如 ZUNIST/metro-saves');
    }
    return { owner: encodeURIComponent(parts[0]), repo: encodeURIComponent(parts[1]) };
  }

  CS.testConnection = async function (cfgOverride) {
    const cfg = cfgOverride ? Object.assign(CS.getConfig(), cfgOverride) : CS.getConfig();
    if (!cfg.token) throw new Error('请填写 GitHub Token');
    const r = repoParts(cfg);
    const info = await ghReq(cfg, 'GET', '/repos/' + r.owner + '/' + r.repo);
    if (info && info.permissions && info.permissions.push === false) {
      throw new Error('当前 Token 只有只读权限，请在 GitHub 赋予 Contents: Read and write 权限');
    }
    let hasBranch = true;
    try {
      await ghReq(cfg, 'GET', '/repos/' + r.owner + '/' + r.repo + '/branches/' + encodeURIComponent(cfg.branch));
    } catch (e) {
      if (e.status === 404) hasBranch = false;
      else throw e;
    }
    return {
      ok: true,
      fullName: info.full_name || cfg.repo,
      isPrivate: !!info.private,
      defaultBranch: info.default_branch || 'main',
      hasBranch: hasBranch,
    };
  };

  async function getFileMeta(cfg, filePath) {
    const r = repoParts(cfg);
    const ep = '/repos/' + r.owner + '/' + r.repo + '/contents/' + encodePath(filePath) + '?ref=' + encodeURIComponent(cfg.branch);
    try {
      return await ghReq(cfg, 'GET', ep);
    } catch (e) {
      if (e.status === 404) return null;
      throw e;
    }
  }

  async function getBlobBytes(cfg, sha) {
    const r = repoParts(cfg);
    const blob = await ghReq(cfg, 'GET', '/repos/' + r.owner + '/' + r.repo + '/git/blobs/' + encodeURIComponent(sha));
    if (!blob || blob.encoding !== 'base64' || typeof blob.content !== 'string') {
      throw new Error('云端存档 Blob 读取失败');
    }
    return U.b64ToBytes(cleanB64(blob.content));
  }

  async function putFileBytes(cfg, filePath, bytes, message, sha) {
    const r = repoParts(cfg);
    const ep = '/repos/' + r.owner + '/' + r.repo + '/contents/' + encodePath(filePath);
    const b64 = U.bytesToB64(bytes);
    const makeBody = function (curSha) {
      const b = { message: message, content: b64, branch: cfg.branch };
      if (curSha) b.sha = curSha;
      return b;
    };
    try {
      const res = await ghReq(cfg, 'PUT', ep, makeBody(sha));
      return { sha: res && res.content ? res.content.sha : null, path: filePath };
    } catch (e) {
      if (e.status === 409 || e.status === 422) {
        const latest = await getFileMeta(cfg, filePath);
        const latestSha = latest ? latest.sha : undefined;
        const res2 = await ghReq(cfg, 'PUT', ep, makeBody(latestSha));
        return { sha: res2 && res2.content ? res2.content.sha : null, path: filePath };
      }
      throw e;
    }
  }

  async function deleteRemoteFile(cfg, filePath, message, sha) {
    const r = repoParts(cfg);
    const cur = sha ? { sha: sha } : await getFileMeta(cfg, filePath);
    if (!cur || !cur.sha) return false;
    const ep = '/repos/' + r.owner + '/' + r.repo + '/contents/' + encodePath(filePath);
    await ghReq(cfg, 'DELETE', ep, { message: message || ('删除云端存档 ' + filePath), sha: cur.sha, branch: cfg.branch });
    return true;
  }

  function indexFilePath(cfg) {
    return normalizePrefix(cfg.prefix) + '/index.json';
  }

  function slotFilePath(cfg, syncKey, encoding) {
    const safeId = String(syncKey).replace(/[^a-zA-Z0-9._-]/g, '_');
    return normalizePrefix(cfg.prefix) + '/slots/' + safeId + (encoding === 'gzip' ? '.cmsave.gz' : '.cmsave.json');
  }

  async function readRemoteIndex(cfg) {
    const path = indexFilePath(cfg);
    const meta = await getFileMeta(cfg, path);
    if (!meta) return { sha: null, index: { version: INDEX_VERSION, updatedAt: 0, entries: {} } };
    let rawBytes = null;
    if (typeof meta.content === 'string' && meta.content.length && meta.encoding === 'base64') {
      rawBytes = U.b64ToBytes(cleanB64(meta.content));
    } else if (meta.sha) {
      rawBytes = await getBlobBytes(cfg, meta.sha);
    }
    if (!rawBytes) return { sha: meta.sha || null, index: { version: INDEX_VERSION, updatedAt: 0, entries: {} } };
    let idx;
    try { idx = JSON.parse(bytesToUtf8(rawBytes)); } catch (e) { throw new Error('云端索引 index.json 解析失败：' + e.message); }
    if (!idx || typeof idx !== 'object') idx = { version: INDEX_VERSION, updatedAt: 0, entries: {} };
    if (!idx.entries || typeof idx.entries !== 'object') idx.entries = {};
    return { sha: meta.sha || null, index: idx };
  }

  async function writeRemoteIndex(cfg, index, sha) {
    index.version = INDEX_VERSION;
    index.updatedAt = Date.now();
    const bytes = utf8ToBytes(JSON.stringify(index, null, 2));
    return putFileBytes(cfg, indexFilePath(cfg), bytes, '更新云存档索引 (' + Object.keys(index.entries).length + ' 个存档)', sha);
  }

  // ---------------- 收集本地默认同步目标 ----------------
  // 规则：全部手动存档（kind==='manual'） + 每个进度最新 1 个自动存档（归一化为 <gameId>.auto）
  CS.collectLocalTargets = function () {
    const Save = CM.Save;
    if (!Save || !Save.list) return [];
    const games = Save.list();
    const out = [];
    for (const gm of games) {
      let bestAuto = null;
      for (const sl of gm.slots || []) {
        if (!sl || sl.kind === 'backup') continue;
        if (sl.kind === 'manual') {
          out.push({ syncKey: sl.slotId, slot: sl, kind: 'manual' });
        } else if (sl.kind === 'auto') {
          if (!bestAuto || (sl.savedAt || 0) > (bestAuto.savedAt || 0)) bestAuto = sl;
        }
      }
      if (bestAuto) {
        out.push({ syncKey: gm.gameId + '.auto', slot: bestAuto, kind: 'auto' });
      }
    }
    return out;
  };

  async function uploadEntry(cfg, rawItem, syncKey, kind) {
    const text = rawItem.text;
    const env = rawItem.env;
    const meta = rawItem.meta;
    const packed = await compressText(text);
    const fpath = slotFilePath(cfg, syncKey, packed.encoding);
    const existing = await getFileMeta(cfg, fpath);
    const putRes = await putFileBytes(
      cfg,
      fpath,
      packed.bytes,
      '上传存档：' + (meta.name || meta.gameId) + ' (' + (meta.label || kind) + ')',
      existing ? existing.sha : undefined
    );
    return {
      syncKey: syncKey,
      gameId: meta.gameId,
      slotId: meta.slotId,
      kind: kind,
      name: meta.name,
      label: meta.label || (kind === 'auto' ? '自动存档' : '手动存档'),
      map: meta.map || 'gz',
      mode: meta.mode || 'challenge',
      date: meta.date || [0, 0, 0],
      stations: meta.stations || 0,
      funds: meta.funds != null ? meta.funds : null,
      savedAt: env.savedAt || meta.savedAt || Date.now(),
      checksum: env.checksum,
      size: packed.rawSize,
      gzSize: packed.bytes.byteLength,
      encoding: packed.encoding,
      path: fpath,
      sha: putRes.sha,
    };
  }

  async function downloadEntryText(cfg, entry) {
    let sha = entry.sha;
    if (!sha && entry.path) {
      const m = await getFileMeta(cfg, entry.path);
      if (m) sha = m.sha;
    }
    if (!sha) throw new Error('云端缺少存档引用（' + (entry.label || entry.syncKey) + '）');
    const bytes = await getBlobBytes(cfg, sha);
    return decompressBytes(bytes, entry.encoding || 'gzip');
  }

  function targetMetaFromRemote(entry, syncKey) {
    const kind = entry.kind === 'auto' ? 'auto' : 'manual';
    let slotId = entry.slotId || syncKey;
    if (kind === 'auto') {
      // 自动存档交由 Save.putSyncedSlot 选择空闲/较旧的 .a1/.a2
      slotId = null;
      const games = CM.Save.list();
      const gm = games.find(function (x) { return x.gameId === entry.gameId; });
      if (gm && gm.slots) {
        const autos = gm.slots.filter(function (s) { return s.kind === 'auto'; });
        if (autos.length) {
          autos.sort(function (a, b) { return (a.savedAt || 0) - (b.savedAt || 0); });
          slotId = autos[0].slotId;
        }
      }
    }
    return {
      gameId: entry.gameId,
      slotId: slotId,
      kind: kind,
      name: entry.name,
      label: entry.label || (kind === 'auto' ? '自动存档' : '手动存档'),
      savedAt: entry.savedAt,
    };
  }

  // ---------------- 核心双向同步 ----------------
  // mode: 'both' | 'push' | 'pull'
  CS.sync = function (opts) {
    if (syncLock) return syncLock;
    const o = Object.assign({ mode: 'both', onProgress: null }, opts);
    const work = (async function () {
      const cfg = CS.getConfig();
      if (!CS.isConfigured(cfg)) throw new Error('尚未配置 GitHub 仓库或 Token');
      const state = CS.getState();
      const prog = typeof o.onProgress === 'function' ? o.onProgress : function () {};

      prog('正在连接 GitHub 读取云端索引…', 0, 1);
      const remoteRes = await readRemoteIndex(cfg);
      const remoteIdx = remoteRes.index;
      let indexDirty = false;

      const localTargets = CS.collectLocalTargets();
      const localMap = new Map();
      const localRaw = new Map();
      for (const item of localTargets) {
        localMap.set(item.syncKey, item);
      }

      const allKeys = new Set();
      for (const k of localMap.keys()) allKeys.add(k);
      for (const k of Object.keys(remoteIdx.entries)) allKeys.add(k);

      const summary = { uploaded: 0, downloaded: 0, skipped: 0, conflicts: 0, errors: [] };
      const keys = Array.from(allKeys);
      let step = 0;

      for (const syncKey of keys) {
        step++;
        const locItem = localMap.get(syncKey) || null;
        const rem = remoteIdx.entries[syncKey] || null;
        const base = state.synced[syncKey] || null;

        try {
          let locRaw = null;
          if (locItem) {
            locRaw = await CM.Save.readRawSlot(locItem.slot.slotId);
            localRaw.set(syncKey, locRaw);
          }

          if (locRaw && !rem) {
            if (o.mode === 'pull') { summary.skipped++; continue; }
            prog('正在上传：' + (locRaw.meta.name || syncKey), step, keys.length);
            const uploaded = await uploadEntry(cfg, locRaw, syncKey, locItem.kind);
            remoteIdx.entries[syncKey] = uploaded;
            state.synced[syncKey] = { checksum: uploaded.checksum, savedAt: uploaded.savedAt, sha: uploaded.sha, path: uploaded.path };
            indexDirty = true;
            summary.uploaded++;
            continue;
          }

          if (!locRaw && rem) {
            if (o.mode === 'push') { summary.skipped++; continue; }
            prog('正在下载：' + (rem.name || syncKey), step, keys.length);
            const remText = await downloadEntryText(cfg, rem);
            const saved = await CM.Save.putSyncedSlot(remText, targetMetaFromRemote(rem, syncKey));
            state.synced[syncKey] = { checksum: saved.checksum, savedAt: rem.savedAt, sha: rem.sha, path: rem.path };
            summary.downloaded++;
            continue;
          }

          if (locRaw && rem) {
            const locCs = locRaw.env.checksum;
            const remCs = rem.checksum;
            if (locCs === remCs) {
              state.synced[syncKey] = { checksum: remCs, savedAt: rem.savedAt, sha: rem.sha, path: rem.path };
              summary.skipped++;
              continue;
            }
            if (o.mode === 'push') {
              prog('正在覆盖上传：' + (locRaw.meta.name || syncKey), step, keys.length);
              const up = await uploadEntry(cfg, locRaw, syncKey, locItem.kind);
              remoteIdx.entries[syncKey] = up;
              state.synced[syncKey] = { checksum: up.checksum, savedAt: up.savedAt, sha: up.sha, path: up.path };
              indexDirty = true;
              summary.uploaded++;
              continue;
            }
            if (o.mode === 'pull') {
              prog('正在覆盖下载：' + (rem.name || syncKey), step, keys.length);
              const remText = await downloadEntryText(cfg, rem);
              const saved = await CM.Save.putSyncedSlot(remText, targetMetaFromRemote(rem, syncKey));
              state.synced[syncKey] = { checksum: saved.checksum, savedAt: rem.savedAt, sha: rem.sha, path: rem.path };
              summary.downloaded++;
              continue;
            }

            // 双向增量判定
            const baseCs = base ? base.checksum : null;
            if (baseCs && remCs === baseCs && locCs !== baseCs) {
              // 仅本地更新
              prog('正在上传更新：' + (locRaw.meta.name || syncKey), step, keys.length);
              const up2 = await uploadEntry(cfg, locRaw, syncKey, locItem.kind);
              remoteIdx.entries[syncKey] = up2;
              state.synced[syncKey] = { checksum: up2.checksum, savedAt: up2.savedAt, sha: up2.sha, path: up2.path };
              indexDirty = true;
              summary.uploaded++;
            } else if (baseCs && locCs === baseCs && remCs !== baseCs) {
              // 仅云端更新
              prog('正在下载更新：' + (rem.name || syncKey), step, keys.length);
              const remText2 = await downloadEntryText(cfg, rem);
              const saved2 = await CM.Save.putSyncedSlot(remText2, targetMetaFromRemote(rem, syncKey));
              state.synced[syncKey] = { checksum: saved2.checksum, savedAt: rem.savedAt, sha: rem.sha, path: rem.path };
              summary.downloaded++;
            } else {
              // 真冲突：双方各有新改动（或首次配对且校验和不同）
              summary.conflicts++;
              const policy = cfg.conflictPolicy || 'keep-both';
              const remNewer = (rem.savedAt || 0) > (locRaw.env.savedAt || locItem.slot.savedAt || 0);
              if (policy === 'local' || (policy === 'keep-both' && !remNewer)) {
                if (policy === 'keep-both') {
                  prog('冲突保留双方（云端存为副本）：' + (rem.name || syncKey), step, keys.length);
                  const remText3 = await downloadEntryText(cfg, rem);
                  const copyRes = await CM.Save.putConflictCopy(remText3, '云同步冲突副本（云端）');
                  if (copyRes && copyRes.slotId) {
                    const copyRaw = await CM.Save.readRawSlot(copyRes.slotId);
                    const copyUp = await uploadEntry(cfg, copyRaw, copyRes.slotId, 'manual');
                    remoteIdx.entries[copyRes.slotId] = copyUp;
                    state.synced[copyRes.slotId] = { checksum: copyUp.checksum, savedAt: copyUp.savedAt, sha: copyUp.sha, path: copyUp.path };
                  }
                }
                const up3 = await uploadEntry(cfg, locRaw, syncKey, locItem.kind);
                remoteIdx.entries[syncKey] = up3;
                state.synced[syncKey] = { checksum: up3.checksum, savedAt: up3.savedAt, sha: up3.sha, path: up3.path };
                indexDirty = true;
                summary.uploaded++;
              } else {
                if (policy === 'keep-both') {
                  prog('冲突保留双方（本地存为副本）：' + (locRaw.meta.name || syncKey), step, keys.length);
                  const copyRes2 = await CM.Save.putConflictCopy(locRaw.text, '云同步冲突副本（本地）');
                  if (copyRes2 && copyRes2.slotId) {
                    const copyRaw2 = await CM.Save.readRawSlot(copyRes2.slotId);
                    const copyUp2 = await uploadEntry(cfg, copyRaw2, copyRes2.slotId, 'manual');
                    remoteIdx.entries[copyRes2.slotId] = copyUp2;
                    state.synced[copyRes2.slotId] = { checksum: copyUp2.checksum, savedAt: copyUp2.savedAt, sha: copyUp2.sha, path: copyUp2.path };
                    indexDirty = true;
                  }
                }
                const remText4 = await downloadEntryText(cfg, rem);
                const saved4 = await CM.Save.putSyncedSlot(remText4, targetMetaFromRemote(rem, syncKey));
                state.synced[syncKey] = { checksum: saved4.checksum, savedAt: rem.savedAt, sha: rem.sha, path: rem.path };
                summary.downloaded++;
              }
            }
          }
        } catch (err) {
          summary.errors.push((locItem ? locItem.slot.name : (rem ? rem.name : syncKey)) + ': ' + (err && err.message ? err.message : String(err)));
        }
      }

      if (indexDirty) {
        prog('正在更新云端索引…', keys.length, keys.length);
        await writeRemoteIndex(cfg, remoteIdx, remoteRes.sha);
      }

      state.lastSyncAt = Date.now();
      state.lastStatus = summary.errors.length ? 'warn' : 'ok';
      state.lastMsg = '上传 ' + summary.uploaded + ' · 下载 ' + summary.downloaded + ' · 跳过 ' + summary.skipped +
        (summary.conflicts ? (' · 冲突处理 ' + summary.conflicts) : '') +
        (summary.errors.length ? (' · 失败 ' + summary.errors.length) : '');
      saveState(state);
      return Object.assign({ ok: summary.errors.length === 0, msg: state.lastMsg }, summary);
    })().catch(function (err) {
      const state = CS.getState();
      state.lastSyncAt = Date.now();
      state.lastStatus = 'error';
      state.lastMsg = err && err.message ? err.message : String(err);
      saveState(state);
      throw err;
    }).finally(function () {
      syncLock = null;
    });
    syncLock = work;
    return work;
  };

  CS.listRemote = async function () {
    const cfg = CS.getConfig();
    if (!CS.isConfigured(cfg)) throw new Error('尚未配置 GitHub 仓库或 Token');
    const res = await readRemoteIndex(cfg);
    const list = Object.values(res.index.entries || {}).sort(function (a, b) {
      return (b.savedAt || 0) - (a.savedAt || 0);
    });
    return { sha: res.sha, entries: list, updatedAt: res.index.updatedAt || 0 };
  };

  CS.pullOne = async function (syncKey) {
    const cfg = CS.getConfig();
    if (!CS.isConfigured(cfg)) throw new Error('尚未配置 GitHub 仓库或 Token');
    const res = await readRemoteIndex(cfg);
    const entry = res.index.entries[syncKey];
    if (!entry) throw new Error('云端已找不到该存档');
    const text = await downloadEntryText(cfg, entry);
    const saved = await CM.Save.putSyncedSlot(text, targetMetaFromRemote(entry, syncKey));
    const state = CS.getState();
    state.synced[syncKey] = { checksum: saved.checksum, savedAt: entry.savedAt, sha: entry.sha, path: entry.path };
    saveState(state);
    return saved;
  };

  CS.deleteRemote = async function (syncKey) {
    const cfg = CS.getConfig();
    if (!CS.isConfigured(cfg)) throw new Error('尚未配置 GitHub 仓库或 Token');
    const res = await readRemoteIndex(cfg);
    const entry = res.index.entries[syncKey];
    if (!entry) return false;
    if (entry.path) {
      try { await deleteRemoteFile(cfg, entry.path, '删除云端存档：' + (entry.name || syncKey), entry.sha); } catch (e) { /* 文件不存在时继续清索引 */ }
    }
    delete res.index.entries[syncKey];
    await writeRemoteIndex(cfg, res.index, res.sha);
    const state = CS.getState();
    delete state.synced[syncKey];
    saveState(state);
    return true;
  };

  // 本地保存完成后按开关静默同步
  CS.onLocalSaved = function (kind) {
    const cfg = CS.getConfig();
    if (!cfg.enabled || !CS.isConfigured(cfg)) return null;
    if (kind === 'manual' && !cfg.autoOnManual) return null;
    if (kind === 'auto') {
      if (!cfg.autoOnAutosave) return null;
      if (Date.now() - lastAutoSyncAt < AUTOSAVE_MIN_GAP_MS) return null;
    }
    if (syncLock) return null;
    lastAutoSyncAt = Date.now();
    return CS.sync({ mode: 'both' }).catch(function () { return null; });
  };

  CS.statusSummary = function () {
    const cfg = CS.getConfig();
    const st = CS.getState();
    if (!CS.isConfigured(cfg)) return { configured: false, text: '未配置 GitHub 云同步' };
    const at = st.lastSyncAt ? new Date(st.lastSyncAt).toLocaleString('zh-CN') : '尚未同步';
    return {
      configured: true,
      enabled: !!cfg.enabled,
      status: st.lastStatus,
      text: (cfg.repo || '') + ' · ' + (st.lastMsg ? (st.lastMsg + ' · ') : '') + at,
    };
  };

  CM.CloudSync = CS;
})(window.CM);
