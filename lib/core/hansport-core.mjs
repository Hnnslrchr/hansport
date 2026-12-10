// Erzeugt von tools/build-core.mjs aus src/ – nicht von Hand ändern.

// src/gear.js
var GEAR_START = {
  asOf: "2026-11-22",
  bikes: [
    { key: "scalpel", name: "Scalpel", role: "mtb", match: /scalpel/i, dist: 934103, gain: 43016, mov: 83 * 3600, n: 39 },
    { key: "supersix", name: "SuperSix", role: "road", match: /super\s*six/i, dist: 5969042, gain: 115779, mov: 277 * 3600, n: 130 }
  ]
};
function autoGear(seed, a) {
  if (!seed || !seed.roles || a.indoor || a.ebike) return null;
  if (a.sport === "mtb") return seed.roles.mtb || null;
  if (a.sport === "road" && a.sub !== "Gravel") return seed.roles.road || null;
  return null;
}

// src/platform.js
var idbP = null;
function idb() {
  if (idbP) return idbP;
  idbP = new Promise((res) => {
    try {
      const r = indexedDB.open("spur", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("kv");
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
      r.onblocked = () => res(null);
    } catch (e) {
      res(null);
    }
  });
  return idbP;
}
async function kvGet(k) {
  try {
    const db2 = await idb();
    if (!db2) return null;
    return await new Promise((res) => {
      const tx = db2.transaction("kv", "readonly");
      const q = tx.objectStore("kv").get(k);
      q.onsuccess = () => res(q.result ?? null);
      q.onerror = () => res(null);
    });
  } catch (e) {
    return null;
  }
}
async function kvSet(k, v) {
  try {
    const db2 = await idb();
    if (!db2) return false;
    return await new Promise((res) => {
      const tx = db2.transaction("kv", "readwrite");
      tx.objectStore("kv").put(v, k);
      tx.oncomplete = () => res(true);
      tx.onerror = () => res(false);
    });
  } catch (e) {
    return false;
  }
}
var isTransient = (e) => !e || ["unavailable", "server_unavailable", "upstream_error", "resource_exhausted", "rate_limited"].includes(e.code) || !navigator.onLine;

// src/web/db.js
var st = { colls: null, etag: null, loading: null, subs: /* @__PURE__ */ new Map(), queue: [], timer: null, flushing: null, loadedOnce: false, tries: 0, retryAt: 0 };
var DbError = class extends Error {
  constructor(code, message) {
    super(message || code);
    this.code = code;
  }
};
var toLogin = () => {
  try {
    if (!/login\.html/.test(location.pathname)) location.replace("/login.html");
  } catch (e) {
  }
};
function snapOf(c, fromCache) {
  const m = st.colls && st.colls[c] || {};
  return { docs: Object.keys(m).map((id) => ({ id, data: () => m[id] })), metadata: { fromCache: !!fromCache } };
}
function emit(c, fromCache) {
  const subs = st.subs.get(c);
  if (!subs) return;
  const snap = snapOf(c, fromCache);
  for (const s of subs) {
    try {
      s.next(snap);
    } catch (e) {
      console.error(e);
    }
  }
}
var emitAll = (fromCache) => {
  for (const c of st.subs.keys()) emit(c, fromCache);
};
function emitError(err) {
  for (const subs of st.subs.values()) for (const s of subs) {
    try {
      s.error && s.error(err);
    } catch (e) {
    }
  }
}
var persistT = null;
function persist() {
  clearTimeout(persistT);
  persistT = setTimeout(() => kvSet("webdb", { colls: st.colls, etag: st.etag, at: Date.now() }), 600);
}
var watching = false;
function watch() {
  if (watching || typeof document === "undefined") return;
  watching = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && st.loadedOnce && !st.queue.length) load().catch(() => {
    });
  });
}
async function load({ force = false } = {}) {
  watch();
  if (st.loading) return st.loading;
  st.loading = (async () => {
    if (!st.colls) {
      const c = await kvGet("webdb");
      if (c && c.colls) {
        st.colls = c.colls;
        st.etag = c.etag || null;
        emitAll(true);
      }
    }
    let r;
    try {
      r = await fetch("/api/db", { headers: !force && st.etag && st.colls ? { "if-none-match": st.etag } : {}, credentials: "same-origin", cache: "no-store" });
    } catch (e) {
      throw new DbError("unavailable", "Keine Verbindung");
    }
    if (r.status === 401) {
      toLogin();
      throw new DbError("unauthorized", "Bitte anmelden");
    }
    if (r.status === 304) {
      st.loadedOnce = true;
      emitAll(false);
      return;
    }
    if (!r.ok) throw new DbError("server_unavailable", "Speicher antwortet mit " + r.status);
    const j = await r.json();
    st.colls = j && j.colls || {};
    st.etag = r.headers.get("etag");
    st.loadedOnce = true;
    persist();
    emitAll(false);
  })().catch((e) => {
    emitError(e);
    throw e;
  }).finally(() => {
    st.loading = null;
  });
  return st.loading;
}
function applyLocal(path, op) {
  const i = path.indexOf("/");
  const c = path.slice(0, i), id = path.slice(i + 1);
  st.colls = st.colls || {};
  if (op.op === "del") {
    if (st.colls[c]) {
      const m = { ...st.colls[c] };
      delete m[id];
      st.colls[c] = m;
    }
  } else st.colls[c] = { ...st.colls[c] || {}, [id]: op.data };
}
function schedule() {
  clearTimeout(st.timer);
  st.timer = setTimeout(flush, st.retryAt > Date.now() ? st.retryAt - Date.now() : st.queue.length > 300 ? 0 : 1200);
}
async function flush() {
  if (st.flushing) {
    await st.flushing.catch(() => {
    });
    if (!st.queue.length) return;
  }
  const batch = st.queue.splice(0, 2e3);
  if (!batch.length) return;
  const last = /* @__PURE__ */ new Map();
  for (const q of batch) last.set(q.path, q);
  const ops = [...last.values()].map((q) => q.op === "del" ? { path: q.path, op: "del" } : { path: q.path, op: "set", data: q.data });
  const parts = [];
  {
    let cur = [], size = 0;
    for (const o of ops) {
      const n2 = JSON.stringify(o).length;
      if (cur.length && size + n2 > 25e5) {
        parts.push(cur);
        cur = [];
        size = 0;
      }
      cur.push(o);
      size += n2;
    }
    if (cur.length) parts.push(cur);
  }
  st.flushing = (async () => {
    let foreign = false, noTag = false;
    for (const part of parts) {
      let r;
      try {
        r = await fetch("/api/db", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ops: part }), credentials: "same-origin" });
      } catch (e) {
        throw new DbError("unavailable", "Keine Verbindung");
      }
      if (r.status === 401) {
        toLogin();
        throw new DbError("unauthorized", "Bitte anmelden");
      }
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new DbError(r.status === 413 ? "invalid_argument" : r.status >= 500 ? "server_unavailable" : "invalid_argument", j && j.error && j.error.message || "Speichern fehlgeschlagen (" + r.status + ")");
      if (j.prev && st.etag && j.prev !== st.etag) foreign = true;
      if (!j.etag) noTag = true;
      st.etag = j.etag || null;
    }
    persist();
    if (foreign || noTag) load({ force: true }).catch(() => {
    });
  })();
  try {
    await st.flushing;
    st.tries = 0;
    st.retryAt = 0;
    for (const q of batch) q.resolve();
  } catch (e) {
    if ((e.code === "server_unavailable" || e.code === "unavailable") && (st.tries || 0) < 8) {
      st.tries = (st.tries || 0) + 1;
      st.retryAt = Date.now() + Math.min(6e4, 1500 * 2 ** (st.tries - 1));
      st.queue.unshift(...batch);
    } else {
      st.tries = 0;
      st.retryAt = 0;
      for (const q of batch) q.reject(e);
    }
  } finally {
    st.flushing = null;
    if (st.queue.length) schedule();
  }
}
function enqueue(path, op) {
  applyLocal(path, op);
  persist();
  return new Promise((resolve, reject) => {
    st.queue.push({ path, op: op.op, data: op.data, resolve, reject });
    schedule();
  });
}
var webDb = {
  collection(c) {
    return {
      onSnapshot(next, error) {
        if (!st.subs.has(c)) st.subs.set(c, /* @__PURE__ */ new Set());
        const sub = { next, error };
        st.subs.get(c).add(sub);
        if (st.loadedOnce) Promise.resolve().then(() => next(snapOf(c, false)));
        else load().catch(() => {
        });
        return () => st.subs.get(c).delete(sub);
      },
      async get() {
        if (!st.loadedOnce) await load();
        return snapOf(c, false);
      }
    };
  },
  doc(path) {
    return {
      async get() {
        if (!st.loadedOnce) {
          try {
            await load();
          } catch (e) {
          }
        }
        const i = path.indexOf("/");
        const v = st.colls && st.colls[path.slice(0, i)] && st.colls[path.slice(0, i)][path.slice(i + 1)];
        return { exists: v != null, data: () => v };
      },
      set(data) {
        return enqueue(path, { op: "set", data });
      },
      delete() {
        return enqueue(path, { op: "del" });
      }
    };
  }
};

// src/web/sample.js
var SampleError = class extends Error {
  constructor(code, message) {
    super(message || code);
    this.code = code;
  }
};
async function* events(res) {
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (; ; ) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const chunk = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const data = chunk.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).join("");
      if (!data) continue;
      try {
        yield JSON.parse(data);
      } catch (e) {
      }
    }
  }
}
async function round(messages, { tools, signal, onText, system, maxTokens }) {
  const res = await fetch("/api/coach", {
    method: "POST",
    headers: { "content-type": "application/json" },
    credentials: "same-origin",
    signal,
    body: JSON.stringify({ messages, system, max_tokens: maxTokens, tools: tools && tools.length ? tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema || { type: "object", properties: {} } })) : void 0 })
  });
  if (res.status === 401) {
    location.replace("/login.html");
    throw new SampleError("unauthorized", "Bitte anmelden");
  }
  if (!res.ok) {
    const j = await res.json().catch(() => null);
    throw new SampleError(j && j.error && j.error.code || "error", j && j.error && j.error.message || "Coach nicht erreichbar (" + res.status + ")");
  }
  const blocks = [];
  let stop = null, text = "";
  for await (const ev of events(res)) {
    if (ev.type === "content_block_start") blocks[ev.index] = ev.content_block.type === "tool_use" ? { type: "tool_use", id: ev.content_block.id, name: ev.content_block.name, json: "" } : ev.content_block.type === "text" ? { type: "text", text: "" } : { type: ev.content_block.type, raw: ev.content_block };
    else if (ev.type === "content_block_delta") {
      const b = blocks[ev.index];
      if (!b) continue;
      if (ev.delta.type === "text_delta") {
        b.text += ev.delta.text;
        text += ev.delta.text;
        if (onText) onText({ text });
      } else if (ev.delta.type === "input_json_delta") b.json += ev.delta.partial_json;
    } else if (ev.type === "message_delta") stop = ev.delta && ev.delta.stop_reason;
    else if (ev.type === "error") throw new SampleError(ev.error && ev.error.type === "overloaded_error" ? "rate_limited" : "error", ev.error && ev.error.message || "Fehler im Coach");
  }
  return { blocks: blocks.filter(Boolean), stop, text };
}
async function sample(input, opts = {}) {
  const messages = typeof input === "string" ? [{ role: "user", content: input }] : input.map((m) => ({ role: m.role, content: m.content }));
  const tools = opts.tools || [];
  let finalText = "";
  for (let i = 0; i < 8; i++) {
    const r = await round(messages, { ...opts, tools });
    finalText = r.text;
    const uses = r.blocks.filter((b) => b.type === "tool_use");
    if (r.stop !== "tool_use" || !uses.length) return { text: finalText };
    messages.push({ role: "assistant", content: r.blocks.filter((b) => b.type === "text" || b.type === "tool_use").map((b) => b.type === "text" ? { type: "text", text: b.text || " " } : { type: "tool_use", id: b.id, name: b.name, input: b.json ? JSON.parse(b.json) : {} }).filter((b) => b.type !== "text" || b.text.trim()) });
    const results = [];
    for (const u of uses) {
      const t = tools.find((x) => x.name === u.name);
      let content, isErr = false;
      try {
        if (!t) throw new Error("Unbekanntes Werkzeug");
        const out = await t.execute(u.json ? JSON.parse(u.json) : {});
        content = typeof out === "string" ? out : JSON.stringify(out);
      } catch (e) {
        content = "Fehler: " + (e && e.message ? e.message : String(e));
        isErr = true;
      }
      results.push({ type: "tool_result", tool_use_id: u.id, content: content.slice(0, 24e3), ...isErr ? { is_error: true } : {} });
    }
    messages.push({ role: "user", content: results });
    if (opts.onText) opts.onText({ text: "" });
  }
  return { text: finalText };
}
function firstJson(text) {
  const s = String(text || "");
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== "{" && s[i] !== "[") continue;
    let depth = 0, inStr = false, esc = false;
    for (let j = i; j < s.length; j++) {
      const c = s[j];
      if (inStr) {
        if (esc) esc = false;
        else if (c === "\\") esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') inStr = true;
      else if (c === "{" || c === "[") depth++;
      else if (c === "}" || c === "]") {
        depth--;
        if (!depth) {
          try {
            return JSON.parse(s.slice(i, j + 1));
          } catch (e) {
            break;
          }
        }
      }
    }
  }
  return null;
}
sample.json = async (prompt, opts = {}) => {
  const r = await sample(prompt, { ...opts, tools: [], maxTokens: 4e3 });
  const v = firstJson(r.text);
  if (v == null) throw new SampleError("bad_json", "Antwort war kein g\xFCltiges JSON");
  return v;
};

// src/web/assets.js
async function shrink(file) {
  if (!file.type.startsWith("image/") || file.type === "image/gif") return file;
  try {
    const bmp = await createImageBitmap(file);
    const max = 2400, k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    if (k === 1 && file.size < 25e5) return file;
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const b = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.86));
    return b || file;
  } catch (e) {
    return file;
  }
}
var assets = {
  async upload(file) {
    const body = await shrink(file);
    if (body.size > 42e5) throw new Error(file.type.startsWith("video") ? "Videos \xFCber 4 MB gehen in der Web-Version noch nicht" : "Datei zu gro\xDF (max. 4 MB nach Verkleinerung)");
    const r = await fetch("/api/media", { method: "POST", headers: { "content-type": body.type || file.type || "application/octet-stream" }, body, credentials: "same-origin" });
    const j = await r.json().catch(() => null);
    if (!r.ok) throw new Error(j && j.error && j.error.message || "Hochladen fehlgeschlagen");
    return { id: j.id, url: "/api/media?id=" + j.id, contentType: j.contentType };
  },
  async delete(id) {
    await fetch("/api/media?a=del&id=" + encodeURIComponent(id), { method: "POST", credentials: "same-origin" });
  }
};

// src/web/platform.js
var noMcp = {
  web: true,
  async callTool(server, tool, input) {
    if (server !== "athletedata") {
      const e = new Error("In der Web-Version nicht verf\xFCgbar");
      e.code = "no_mcp";
      throw e;
    }
    let r;
    try {
      r = await fetch("/api/ad", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tool, input: input || {} }), credentials: "same-origin" });
    } catch (x) {
      const e = new Error("Keine Verbindung");
      e.code = "unavailable";
      e.retryable = true;
      throw e;
    }
    if (r.status === 401) {
      try {
        location.replace("/login.html");
      } catch (x) {
      }
    }
    const j = await r.json().catch(() => null);
    if (!r.ok) {
      const e = new Error(j && j.error && j.error.message || "Fehler " + r.status);
      e.code = j && j.error && j.error.code || "tool_error";
      e.retryable = r.status === 429 || r.status === 503;
      e.retryAfterMs = 2500;
      throw e;
    }
    return j.result;
  }
};
var capsP = null;
function caps() {
  return capsP ||= Promise.resolve({ db: webDb, mcp: noMcp, user: null, assets, downloads: null, sample, web: true });
}

// src/sports.js
var MAP = {
  Ride: "road",
  VirtualRide: "road",
  GravelRide: "road",
  Handcycle: "road",
  Velomobile: "road",
  MountainBikeRide: "mtb",
  EMountainBikeRide: "mtb",
  EBikeRide: "road",
  Hike: "hike",
  WeightTraining: "gym",
  Workout: "gym",
  Crossfit: "gym",
  Elliptical: "gym",
  StairStepper: "gym",
  HighIntensityIntervalTraining: "gym",
  Pilates: "gym",
  Snowboard: "snowboard",
  AlpineSki: "snowboard",
  BackcountrySki: "splitboard"
};
var SUB = {
  Walk: "Spaziergang",
  Run: "Laufen",
  TrailRun: "Traillauf",
  Swim: "Schwimmen",
  RockClimbing: "Klettern",
  Rowing: "Rudern",
  VirtualRow: "Rudern (virtuell)",
  StandUpPaddling: "Stand-up-Paddling",
  NordicSki: "Langlauf",
  Yoga: "Yoga",
  Elliptical: "Crosstrainer",
  VirtualRide: "Zwift / indoor",
  GravelRide: "Gravel",
  EMountainBikeRide: "E-MTB",
  EBikeRide: "E-Bike",
  AlpineSki: "Ski alpin",
  Workout: "Workout",
  Crossfit: "Crossfit"
};
function mapSport(type, { trainer = false, bikeFrame = null } = {}) {
  let sport = MAP[type] || "other";
  let derived2 = null;
  if (type === "Ride" && bikeFrame === "Mtb") {
    sport = "mtb";
    derived2 = "Aus der Ausr\xFCstung abgeleitet (MTB-Rahmen)";
  }
  const indoor = type === "VirtualRide" || type === "VirtualRow" || trainer && (sport === "road" || sport === "mtb");
  const ebike = type === "EMountainBikeRide" || type === "EBikeRide";
  return { sport, sub: SUB[type] || null, indoor, ebike, derived: derived2 };
}

// src/geo.js
function decode(str, precision = 5) {
  if (!str) return [];
  const f = Math.pow(10, precision);
  let i = 0, lat = 0, lng = 0;
  const out = [];
  while (i < str.length) {
    let shift = 0, r = 0, b;
    do {
      b = str.charCodeAt(i++) - 63;
      r |= (b & 31) << shift;
      shift += 5;
    } while (b >= 32 && i < str.length);
    lat += r & 1 ? ~(r >> 1) : r >> 1;
    shift = 0;
    r = 0;
    do {
      b = str.charCodeAt(i++) - 63;
      r |= (b & 31) << shift;
      shift += 5;
    } while (b >= 32 && i < str.length);
    lng += r & 1 ? ~(r >> 1) : r >> 1;
    out.push([lat / f, lng / f]);
  }
  return out;
}
var R = 6371e3;
var rad = (d) => d * Math.PI / 180;
function hav(a, b) {
  const dLat = rad(b[0] - a[0]), dLng = rad(b[1] - a[1]);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}
function cumDist(pts) {
  const d = new Array(pts.length);
  d[0] = 0;
  for (let i = 1; i < pts.length; i++) d[i] = d[i - 1] + hav(pts[i - 1], pts[i]);
  return d;
}
function resample(pts, n2) {
  if (pts.length === 0) return [];
  if (pts.length === 1) return Array.from({ length: n2 }, () => pts[0]);
  const d = cumDist(pts);
  const total = d[d.length - 1] || 1;
  const out = [];
  let j = 1;
  for (let k = 0; k < n2; k++) {
    const target = total * k / (n2 - 1);
    while (j < d.length - 1 && d[j] < target) j++;
    const d0 = d[j - 1], d1 = d[j];
    const t = d1 > d0 ? (target - d0) / (d1 - d0) : 0;
    const a = pts[j - 1], b = pts[j];
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}
function meanDist(A, B) {
  let s = 0;
  const n2 = Math.min(A.length, B.length);
  for (let i = 0; i < n2; i++) s += hav(A[i], B[i]);
  return s / n2;
}

// src/routes.js
var N = 48;
function familyOf(a) {
  if (a.indoor) return a.sport === "road" || a.sport === "mtb" ? "virtual" : null;
  if (a.sport === "road" || a.sport === "mtb") return "bike";
  if (a.sport === "hike") return "foot";
  if (a.sport === "splitboard") return "ski";
  if (a.sport === "other" && /Lauf|Trail|Spazier/.test(a.sub || "")) return "foot";
  return null;
}
function baseName(name) {
  return (name || "").replace(/\(\s*[IVXLCDM]+\s*\)/gi, "").replace(/#\s*\d+\s*/g, "").replace(/\b(19|20)\d\d\b/g, "").replace(/\s+\d+$/g, "").replace(/\s{2,}/g, " ").trim();
}
var GENERIC = /^(Morgen|Mittag|Nachmittag|Abend|Nacht)|am (Morgen|Mittag|Nachmittag|Abend)|^(Fahrt|Lauf|Wanderung|Radfahrt|Spaziergang|Traillauf|Abendlauf|Abendradfahrt|Mittagsradfahrt|Mittagswanderung|Abendwanderung)/i;
function signature(a) {
  const pts = decode(a.poly);
  if (pts.length < 4) return null;
  const r = resample(pts, N);
  return { r, start: pts[0], end: pts[pts.length - 1], len: a.dist || 0 };
}
function compareSig(A, B) {
  if (!A || !B) return null;
  const lr = A.len && B.len ? B.len / A.len : 1;
  if (lr < 0.8 || lr > 1.25) return null;
  if (hav(A.start, B.start) > 1200 && hav(A.start, B.end) > 1200) return null;
  const thr = Math.min(450, Math.max(180, 0.012 * (A.len || 1e4)));
  const m = meanDist(A.r, B.r);
  const rev = B.r.slice().reverse();
  const mr = meanDist(A.r, rev);
  if (m <= thr && m <= mr) return { dir: "same", m };
  if (mr <= thr) return { dir: "reverse", m: mr };
  return null;
}
function clusterRoutes(acts, overrides = {}, names = {}) {
  const items = acts.filter((a) => a.poly && !a.excluded && a.dist > 800 && familyOf(a)).sort((a, b) => a.start < b.start ? -1 : 1);
  const sigs = /* @__PURE__ */ new Map();
  for (const a of items) sigs.set(a.id, signature(a));
  const clusters = [];
  const byAct = {};
  for (const a of items) {
    const sg = sigs.get(a.id);
    if (!sg) continue;
    const fam = familyOf(a);
    const ov = overrides[a.id];
    if (ov === "none") continue;
    let target = null;
    if (ov) target = clusters.find((c) => c.key === ov) || null;
    if (!target) {
      let best = null;
      for (const c of clusters) {
        if (c.family !== fam) continue;
        const r = compareSig(c.sig, sg);
        if (r && r.dir === "same" && (!best || r.m < best.m)) best = { c, m: r.m };
      }
      if (best) target = best.c;
    }
    if (!target) {
      target = { key: ov && !clusters.find((c) => c.key === ov) ? ov : a.id, family: fam, sig: sg, members: [], indoor: !!a.indoor };
      clusters.push(target);
    }
    target.members.push(a);
    byAct[a.id] = target.key;
  }
  for (const c of clusters) {
    for (const d of clusters) {
      if (c === d || c.family !== d.family || c.reverseKey) continue;
      const r = compareSig(c.sig, d.sig);
      if (r && r.dir === "reverse" && hav(c.sig.start, d.sig.start) < 600) {
        c.reverseKey = d.key;
      }
    }
  }
  for (const c of clusters) {
    c.members.sort((a, b) => a.start < b.start ? 1 : -1);
    c.name = names[c.key] || autoName(c);
    c.custom = !!names[c.key];
    const lens = c.members.map((m) => m.dist).sort((a, b) => a - b);
    c.medLen = lens[Math.floor(lens.length / 2)] || 0;
    c.loop = hav(c.sig.start, c.sig.end) < 500;
    c.sport = mode(c.members.map((m) => m.sport));
  }
  return { clusters: clusters.sort((a, b) => b.members.length - a.members.length || (a.members[0].start < b.members[0].start ? 1 : -1)), byAct };
}
function mode(arr2) {
  const m = {};
  let best = null;
  for (const x of arr2) {
    m[x] = (m[x] || 0) + 1;
    if (!best || m[x] > m[best]) best = x;
  }
  return best;
}
function autoName(c) {
  const counts = {};
  for (const a2 of c.members) {
    const b = baseName(a2.name);
    if (!b || GENERIC.test(b)) continue;
    counts[b] = (counts[b] || 0) + 1;
  }
  const best = Object.entries(counts).sort((a2, b) => b[1] - a2[1])[0];
  if (best) return best[0];
  const a = c.members[0];
  const place = (a.place || "").split(/ - | an der | am /)[0].trim();
  const km2 = Math.round((c.medLen || a.dist) / 1e3);
  return (c.loop ? "Runde" : "Strecke") + " " + km2 + " km" + (place ? " ab " + place : "");
}

// src/format.js
var cache = {};
var nf = (min, max) => {
  const k = min + "-" + max;
  return cache[k] || (cache[k] = new Intl.NumberFormat("de-DE", { minimumFractionDigits: min, maximumFractionDigits: max }));
};
var num = (v, d = 0) => v == null || isNaN(v) ? "\u2013" : nf(d, d).format(v);
var int = (v) => num(Math.round(v || 0), 0);

// src/analysis.js
var median = (arr2) => {
  const a = arr2.filter((x) => x != null && !isNaN(x)).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};
function segmentIndex(perfs, actsById) {
  const idx = {};
  for (const [aid, p] of Object.entries(perfs || {})) {
    const a = actsById[aid];
    if (!a || a.excluded || !p || !p.seg) continue;
    for (const e of p.seg) {
      const s = idx[e.id] || (idx[e.id] = { id: e.id, name: e.n, dist: e.d, gain: e.g, efforts: [] });
      if (s.efforts.some((x) => x.act === aid)) {
        const ex = s.efforts.find((x) => x.act === aid);
        if (e.mt < ex.mt) Object.assign(ex, { et: e.et, mt: e.mt, hr: e.hr });
        continue;
      }
      s.efforts.push({ act: aid, date: a.date, start: a.start, et: e.et, mt: e.mt, hr: e.hr, gear: a.gear, sport: a.sport, ebike: a.ebike });
    }
  }
  for (const s of Object.values(idx)) {
    s.efforts.sort((a, b) => a.start < b.start ? -1 : 1);
    s.grade = s.dist ? s.gain / s.dist : 0;
    s.kind = s.gain >= 25 && s.grade >= 0.03 ? "climb" : /down|abfahrt|discesa|descent|trail/i.test(s.name) ? "descent" : "flat";
    s.best = s.efforts.reduce((b, e) => !b || e.mt < b.mt ? e : b, null);
    s.median = median(s.efforts.map((e) => e.mt));
    s.last = s.efforts[s.efforts.length - 1];
  }
  return idx;
}
function climbIndex(perfs, actsById) {
  const items = [];
  for (const [aid, p] of Object.entries(perfs || {})) {
    const a = actsById[aid];
    if (!a || a.excluded) continue;
    const cl = p && p.sum && p.sum.cl;
    if (!cl) continue;
    for (const c of cl) if (c.a && c.b) items.push({ ...c, act: aid, date: a.date, start: a.start, sport: a.sport, gear: a.gear, ebike: a.ebike, name: a.name });
  }
  items.sort((x, y) => y.g - x.g);
  const groups = [];
  for (const it of items) {
    let G = null;
    for (const g of groups) {
      if (hav(g.a, it.a) > 250 || hav(g.b, it.b) > 250) continue;
      if (Math.abs(g.dist - it.d) / Math.max(1, g.dist) > 0.3) continue;
      G = g;
      break;
    }
    if (!G) {
      G = { a: it.a, b: it.b, dist: it.d, gain: it.g, avg: it.avg, alt: it.alt, sport: it.sport, efforts: [] };
      groups.push(G);
    }
    if (G.efforts.some((e) => e.act === it.act)) continue;
    G.efforts.push({ act: it.act, date: it.date, start: it.start, mt: it.t, vam: it.vam, dist: it.d, gain: it.g, gear: it.gear, ebike: it.ebike, sport: it.sport, name: it.name });
  }
  for (const G of groups) {
    G.efforts.sort((x, y) => (x.start || x.date) < (y.start || y.date) ? -1 : 1);
    G.n = G.efforts.length;
    const times = G.efforts.map((e) => e.mt).filter((t) => t > 0);
    G.best = G.efforts.reduce((b, e) => e.mt > 0 && (!b || e.mt < b.mt) ? e : b, null);
    G.median = times.length ? median(times) : null;
    G.last = G.efforts[G.efforts.length - 1];
    G.dist = Math.round(median(G.efforts.map((e) => e.dist)));
    G.gain = Math.round(median(G.efforts.map((e) => e.gain)));
    G.grade = G.dist ? G.gain / G.dist : 0;
    G.id = "c" + Math.round(G.a[0] * 2e3) + "_" + Math.round(G.a[1] * 2e3) + "_" + Math.round(G.dist / 100);
  }
  return groups;
}

// src/store.js
var COLLS = ["acts", "edits", "manual", "gym", "gymtpl", "journal", "breaks", "gear", "goals", "routes", "reviews", "settings", "meta", "perf", "strength", "health"];
var state = {
  streams: {},
  status: {
    boot: true,
    db: "loading",
    mcp: "unknown",
    online: typeof navigator !== "undefined" ? navigator.onLine : true,
    syncing: false,
    progress: null,
    analysis: null,
    error: null,
    pending: 0,
    fromCache: true,
    localOnly: false
  },
  toast: null
};
for (const c of COLLS) state[c] = {};
var version = 0;
var listeners = /* @__PURE__ */ new Set();
var getState = () => state;
var emitQueued = false;
function emit2() {
  version++;
  if (emitQueued) return;
  emitQueued = true;
  queueMicrotask(() => {
    emitQueued = false;
    listeners.forEach((f) => f());
  });
}
function setStatus(p) {
  Object.assign(state.status, p);
  emit2();
}
var toastTimer = null;
function toast(text, kind = "info") {
  if (headless) return;
  state.toast = { text, kind, at: Date.now() };
  emit2();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    state.toast = null;
    emit2();
  }, kind === "error" ? 6e3 : 3200);
}
var cacheTimer = null;
function saveCache() {
  if (headless) return;
  clearTimeout(cacheTimer);
  cacheTimer = setTimeout(() => {
    const snap = {};
    for (const c of COLLS) snap[c] = state[c];
    kvSet("snapshot", { at: Date.now(), data: snap });
  }, 800);
}
var db = null;
var pending = /* @__PURE__ */ new Map();
var running = /* @__PURE__ */ new Set();
var outbox = {};
async function runPath(path) {
  if (running.has(path)) return;
  running.add(path);
  try {
    while (pending.has(path)) {
      const op = pending.get(path);
      pending.delete(path);
      try {
        if (!db) throw { code: "local" };
        if (op.op === "del") await db.doc(path).delete();
        else await db.doc(path).set(op.data);
        if (outbox[path]) {
          delete outbox[path];
          kvSet("outbox", outbox);
        }
      } catch (e) {
        if (e && e.code === "local") {
        } else if (isTransient(e)) {
          outbox[path] = op;
          kvSet("outbox", outbox);
        } else if (e && e.code === "quota_exceeded") toast("Speicher voll: " + (e.message || "Bitte alte Daten l\xF6schen."), "error");
        else if (e && e.code === "invalid_argument") toast("Speichern abgelehnt (" + path.split("/")[0] + "). " + (e.message || ""), "error");
        else {
          outbox[path] = op;
          kvSet("outbox", outbox);
        }
      }
    }
  } finally {
    running.delete(path);
    state.status.pending = Object.keys(outbox).length;
    emit2();
  }
}
var headless = false;
var collected = /* @__PURE__ */ new Map();
function hydrate(dbo) {
  headless = true;
  collected = /* @__PURE__ */ new Map();
  for (const c of COLLS) state[c] = { ...dbo && dbo.colls && dbo.colls[c] || {} };
  state.status.boot = false;
  state.status.db = "ok";
  version++;
}
function takeOps() {
  const out = [...collected].map(([path, op]) => op.op === "del" ? { path, op: "del" } : { path, op: "set", data: op.data });
  collected = /* @__PURE__ */ new Map();
  return out;
}
function enqueue2(path, op) {
  if (headless) {
    collected.set(path, op);
    return;
  }
  pending.set(path, op);
  runPath(path);
}
var split = (path) => {
  const i = path.indexOf("/");
  return [path.slice(0, i), path.slice(i + 1)];
};
function setDoc(path, data) {
  const [c, id] = split(path);
  state[c] = { ...state[c], [id]: data };
  emit2();
  saveCache();
  enqueue2(path, { op: "set", data });
}
function patchDoc(path, partial) {
  const [c, id] = split(path);
  const cur = state[c][id] || {};
  const next = { ...cur };
  for (const [k, v] of Object.entries(partial)) {
    if (v === void 0) delete next[k];
    else next[k] = v;
  }
  setDoc(path, next);
  return next;
}
var dCache = { v: -1 };
function derived() {
  if (dCache.v === version) return dCache;
  const st2 = state;
  const gearMeta = st2.meta.gear || {};
  const frame = {};
  for (const b of gearMeta.bikes || []) frame[b.id] = b.frame;
  const assign = gearMeta.assign || {};
  const seed = (st2.settings.main || {}).gearSeed || null;
  const list = [];
  const byId = {};
  for (const chunk of Object.values(st2.acts)) {
    for (const a of chunk.items || []) {
      const e = st2.edits[a.id] || {};
      const gearId = e.gearId === "none" ? null : e.gearId || assign[a.id] || a.gear || null;
      const m = mapSport(a.type, { trainer: a.trainer, bikeFrame: frame[gearId] });
      const x = {
        ...a,
        src: "strava",
        origin: a.gid && String(a.id).startsWith("gc") ? "garmin" : "strava",
        sport: e.sport || m.sport,
        autoSport: m.sport,
        sub: e.sport && e.sport !== m.sport ? null : m.sub,
        indoor: e.indoor ?? m.indoor,
        ebike: e.ebike ?? m.ebike,
        derived: e.sport ? null : m.derived,
        gear: gearId,
        rpe: e.rpe ?? null,
        notes: e.notes || "",
        ctx: e.ctx || {},
        media: e.media || [],
        excluded: !!e.excluded,
        edited: Object.keys(e).length > 0,
        hasGps: !!a.poly,
        hasHr: a.re != null || a.hrAvg != null,
        name: e.name || a.name
      };
      if (!x.gear && e.gearId !== "none") {
        const ag = autoGear(seed, x);
        if (ag) {
          x.gear = ag;
          x.gearAuto = true;
        }
      }
      list.push(x);
      byId[x.id] = x;
    }
  }
  for (const m of Object.values(st2.manual)) {
    const e = st2.edits[m.id] || {};
    const x = { ...m, src: "manual", sport: e.sport || m.sport, rpe: e.rpe ?? m.rpe ?? null, notes: e.notes || m.notes || "", ctx: e.ctx || {}, media: e.media || [], excluded: !!e.excluded, hasGps: false, dist: m.dist || 0, gain: m.gain || 0, mov: m.mov || 0, ela: m.mov || 0, gear: e.gearId || m.gear || null };
    list.push(x);
    byId[x.id] = x;
  }
  const gymSessions = Object.values(st2.gym).sort((a, b) => a.date < b.date ? 1 : -1);
  for (const s of gymSessions) {
    if (s.linked && byId[s.linked]) {
      byId[s.linked].gymId = s.id;
      continue;
    }
    const id = "g-" + s.id;
    const e = st2.edits[id] || {};
    const x = { id, src: "gym", gymId: s.id, sport: "gym", name: s.title || "Gym-Einheit", date: s.date, start: s.start || s.date + "T18:00:00", mov: s.dur || estGymDur(s), ela: s.dur || estGymDur(s), dist: 0, gain: 0, rpe: e.rpe ?? s.rpe ?? null, notes: e.notes || s.note || "", ctx: {}, media: e.media || [], excluded: !!e.excluded, hasGps: false };
    list.push(x);
    byId[id] = x;
  }
  list.sort((a, b) => a.start < b.start ? 1 : a.start > b.start ? -1 : 0);
  const dups = {};
  for (let i = 0; i < list.length - 1; i++) {
    const a = list[i], b = list[i + 1];
    if (a.excluded || b.excluded || a.src !== "strava" || b.src !== "strava") continue;
    if (a.sport !== b.sport || a.indoor !== b.indoor) continue;
    const dt = Math.abs(new Date(a.start) - new Date(b.start)) / 6e4;
    if (dt <= 15 && a.mov && b.mov && Math.abs(a.mov - b.mov) / Math.max(a.mov, b.mov) < 0.35) {
      dups[a.id] = b.id;
      dups[b.id] = a.id;
    }
  }
  const rmain = st2.routes.main || {};
  const { clusters, byAct } = clusterRoutes(list, rmain.overrides || {}, rmain.names || {});
  const segIdx = segmentIndex(st2.perf, byId);
  const climbIdx = climbIndex(st2.perf, byId);
  const journal = {};
  for (const ch of Object.values(st2.journal)) Object.assign(journal, ch.days || {});
  const gearNames = {};
  for (const b of gearMeta.bikes || []) gearNames[b.id] = b.name;
  for (const g of Object.values(st2.gear)) gearNames[g.id] = g.name;
  dCache = { v: version, list, byId, clusters, byAct, segIdx, climbIdx, journal, gymSessions, gearNames, dups };
  return dCache;
}
function estGymDur(s) {
  let n2 = 0;
  for (const e of s.exercises || []) n2 += (e.sets || []).length;
  return Math.max(15, n2 * 3) * 60;
}

// src/web/api.js
var ApiError = class extends Error {
  constructor(code, message, status) {
    super(message || code);
    this.code = code;
    this.status = status;
  }
};
var transport = null;
function setTransport(fn) {
  transport = fn;
}
async function api(url, opts = {}) {
  if (transport) return transport(url, opts);
  let r;
  try {
    r = await fetch(url, { credentials: "same-origin", cache: "no-store", ...opts });
  } catch (e) {
    throw new ApiError("unavailable", "Keine Verbindung zum Server");
  }
  if (r.status === 401) {
    try {
      location.replace("/login.html");
    } catch (e) {
    }
    throw new ApiError("unauthorized", "Bitte anmelden", 401);
  }
  const j = await r.json().catch(() => null);
  if (!r.ok) {
    const e = new ApiError(j && j.error && j.error.code || "http_" + r.status, j && j.error && j.error.message || "Fehler " + r.status, r.status);
    if (j && j.error && j.error.retry) e.retry = j.error.retry;
    throw e;
  }
  return j;
}
function garmin(path, query = {}) {
  const q = new URLSearchParams({ p: path });
  for (const [k, v] of Object.entries(query)) if (v != null && v !== "") q.append(k, String(v));
  return api("/api/garmin?" + q);
}
var fit = (gid, want, extra = {}) => api("/api/fit?" + new URLSearchParams({ id: gid, want, ...extra }));

// src/health.js
var SERVER = "athletedata";
var TZ = "Europe/Rome";
var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
var HealthError = class extends Error {
  constructor(code, msg) {
    super(msg || code);
    this.code = code;
  }
};
function explainHealth(e) {
  const c = e && e.code;
  switch (c) {
    case "no_mcp":
    case "not_granted":
    case "capability_disabled":
    case "capability_removed":
      return "Gesundheitsdaten sind in dieser Ansicht nicht erreichbar. \xD6ffne hansport auf claude.ai.";
    case "server_not_connected":
      return "athletedata ist in Claude nicht verbunden. F\xFCge den Connector unter claude.ai \u2192 Einstellungen \u2192 Connectors hinzu.";
    case "needs_reauth":
      return "Die athletedata-Verbindung ist abgelaufen. Verbinde sie in Claude neu.";
    case "approval_required":
    case "consent_required":
    case "not_in_manifest":
      return "hansport braucht deine Erlaubnis f\xFCr athletedata. Tippe auf Abgleichen und best\xE4tige.";
    case "server_unavailable":
    case "upstream_error":
    case "rate_limited":
      return "athletedata antwortet gerade nicht. Versuch es gleich noch einmal.";
    case "tool_error":
      return "athletedata meldet: " + String(e.message || "").slice(0, 160);
    default:
      return "Gesundheitsdaten konnten nicht geladen werden" + (e && e.message ? ": " + String(e.message).slice(0, 140) : ".");
  }
}
function jsonObjects(text) {
  const out = [];
  for (let i = 0; i < text.length && out.length < 8; i++) {
    const c0 = text[i];
    if (c0 !== "{" && c0 !== "[") continue;
    let depth = 0, inStr = false, esc = false, j = i;
    for (; j < text.length; j++) {
      const c = text[j];
      if (inStr) {
        if (esc) esc = false;
        else if (c === "\\") esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') inStr = true;
      else if (c === "{" || c === "[") depth++;
      else if (c === "}" || c === "]") {
        depth--;
        if (depth === 0) break;
      }
    }
    if (depth === 0 && j < text.length) {
      try {
        out.push(JSON.parse(text.slice(i, j + 1)));
        i = j;
        continue;
      } catch (e) {
      }
    }
  }
  return out;
}
function fromResult(r, key) {
  if (!r) return null;
  const cands = [];
  if (r.structuredContent && typeof r.structuredContent === "object") cands.push(r.structuredContent);
  if (r.payload && typeof r.payload === "object") cands.push(r.payload);
  const texts = Array.isArray(r.content) ? r.content.filter((c) => c && c.type === "text" && typeof c.text === "string").map((c) => c.text) : [];
  if (typeof r.payload === "string") texts.push(r.payload);
  for (const t of texts) for (const o of jsonObjects(t)) cands.push(o);
  const isObj = (o) => o && typeof o === "object" && !Array.isArray(o);
  const isList = (o) => Array.isArray(o) && (o.length === 0 || o[0] && typeof o[0] === "object");
  return key && cands.find((o) => isObj(o) && Array.isArray(o[key])) || cands.find((o) => isList(o) && o.length) || cands.find(isObj) || cands.find(isList) || (texts.length ? { _text: texts.join("\n") } : null);
}
var KEY = { get_daily_metrics: "rows", garmin_get_sleep: "records", garmin_get_daily_summaries: "records", garmin_get_user_metrics: "records", withings_get_measurements: "measurements" };
async function call(tool, input, retry = true) {
  const cp = await caps();
  if (!cp.mcp) throw new HealthError("no_mcp");
  try {
    const r = await cp.mcp.callTool(SERVER, tool, input || {}, { cache: false });
    return fromResult(r, KEY[tool]);
  } catch (e) {
    if (retry && e && e.retryable) {
      await sleep(Math.min(e.retryAfterMs || 1500, 15e3));
      return call(tool, input, false);
    }
    throw new HealthError(e && e.code ? e.code : "unknown", e && e.message);
  }
}
function arr(r, key) {
  if (!r || typeof r !== "object") return [];
  if (Array.isArray(r)) return r;
  if (Array.isArray(r[key])) return r[key];
  for (const v of Object.values(r)) if (Array.isArray(v) && v.length && v[0] && typeof v[0] === "object" && ("calendarDate" in v[0] || "date" in v[0])) return v;
  return [];
}
var iso = (d) => d.toISOString().slice(0, 10);
var todayLocal = () => new Intl.DateTimeFormat("sv-SE", { timeZone: TZ }).format(/* @__PURE__ */ new Date());
var localDate = (ts, tz) => new Intl.DateTimeFormat("sv-SE", { timeZone: tz || TZ }).format(new Date(ts));
var addDays = (s, n2) => {
  const d = /* @__PURE__ */ new Date(s + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n2);
  return iso(d);
};
var clockOf = (sec, off) => {
  const d = new Date((sec + (off || 0)) * 1e3);
  return String(d.getUTCHours()).padStart(2, "0") + ":" + String(d.getUTCMinutes()).padStart(2, "0");
};
var clean = (o) => {
  for (const k of Object.keys(o)) {
    const v = o[k];
    if (v == null || typeof v === "number" && !isFinite(v) || typeof v === "object" && !Array.isArray(v) && !Object.keys(clean(v)).length) delete o[k];
  }
  return o;
};
var r1 = (v) => v == null ? null : Math.round(v * 10) / 10;
var running2 = null;
var STAGE = { deep: "d", light: "l", rem: "r", awake: "a" };
function timeline(x) {
  const map = x && x.sleepLevelsMap;
  if (!map || x.startTimeInSeconds == null) return null;
  const t0 = x.startTimeInSeconds, off = x.startTimeOffsetInSeconds || 0;
  const segs = [];
  for (const k of Object.keys(STAGE)) for (const r of map[k] || []) {
    if (r && r.startTimeInSeconds != null && r.endTimeInSeconds > r.startTimeInSeconds) segs.push([STAGE[k], Math.round((r.startTimeInSeconds - t0) / 60), Math.round((r.endTimeInSeconds - t0) / 60)]);
  }
  if (!segs.length) return null;
  segs.sort((a, b) => a[1] - b[1]);
  const d = new Date((t0 + off) * 1e3);
  return { s0: d.getUTCHours() * 60 + d.getUTCMinutes(), seg: segs };
}
function syncHealth(opts = {}) {
  if (running2) return running2;
  running2 = doSync(opts).finally(() => {
    running2 = null;
  });
  return running2;
}
async function doSync({ full = false } = {}) {
  const S = getState();
  const meta = S.meta && S.meta.health || {};
  const today2 = todayLocal();
  const first = full || !meta.lastSync || meta.v !== 5;
  const from = first ? addDays(today2, -365) : addDays(meta.lastDay || today2, -4);
  const gFrom = first ? addDays(today2, -60) : addDays(meta.lastDay || today2, -4);
  setStatus({ healthSyncing: true, healthError: null });
  const days = {};
  const put = (d, patch) => {
    const x = days[d] || (days[d] = {});
    for (const [k, v] of Object.entries(patch)) if (v != null) x[k] = v;
  };
  const notes = [];
  try {
    let cursor, pages = 0, firstErr = null;
    const msg = (err) => err && err.code && err.code !== "unknown" ? explainHealth(err) : String(err && err.message || err);
    try {
      do {
        const r = await call("get_daily_metrics", cursor ? { start: from, end: today2, cursor } : { start: from, end: today2 });
        for (const x of arr(r, "rows")) {
          if (!x || !x.date) continue;
          const b = x.baselineSpread || {};
          put(x.date, clean({
            ctl: x.ctl,
            atl: x.atl,
            tsb: x.tsb,
            load: x.dailyLoad,
            rhr: x.restingHr,
            hrv: x.hrv,
            steps: x.steps,
            resp: r1(x.respiratoryRate),
            weight: x.weight,
            fat: x.bodyFat,
            slMin: x.sleepDurationMin,
            slScore: x.sleepScore,
            need: x.sleepNeedMin,
            debt: x.sleepDebtMin,
            rec: x.recoveryScore,
            ready: x.readinessScoreV2,
            verdict: x.readinessVerdict,
            bmr: x.bmrKcal,
            act: x.activeKcal,
            burn: x.burnPartial ? null : x.burnKcal,
            base: clean({ hrv: b.hrv && [r1(b.hrv.mean), r1(b.hrv.sd), b.hrv.n], rhr: b.restingHr && [r1(b.restingHr.mean), r1(b.restingHr.sd), b.restingHr.n], resp: b.respiratoryRate && [r1(b.respiratoryRate.mean), r1(b.respiratoryRate.sd), b.respiratoryRate.n] }),
            src: clean({ rhr: x.restingHrSource, hrv: x.hrvSource, sleep: x.sleepSource, steps: x.stepsSource, weight: x.weightSource, resp: x.respiratoryRateSource, pmc: x.pmcSource && "athletedata" }),
            night: x.night_of || null
          }));
        }
        cursor = r && r.next_cursor;
        pages++;
        setStatus({ healthProgress: "Tageswerte " + Object.keys(days).length });
      } while (cursor && pages < 30);
    } catch (err) {
      firstErr = firstErr || err;
      notes.push("Tageswerte: " + msg(err));
    }
    for (let s = gFrom; s <= today2; s = addDays(s, 7)) {
      const e = addDays(s, 6) > today2 ? today2 : addDays(s, 6);
      try {
        const [sl, ds, um] = await Promise.all([
          call("garmin_get_sleep", { start_date: s, end_date: e, limit: 100, include_stage_timeline: true }).catch((err) => {
            notes.push("Schlafphasen: " + explainHealth(err));
            return null;
          }),
          call("garmin_get_daily_summaries", { start_date: s, end_date: e, limit: 100 }).catch((err) => {
            notes.push("Tageswerte Garmin: " + explainHealth(err));
            return null;
          }),
          call("garmin_get_user_metrics", { start_date: s, end_date: e, limit: 100 }).catch(() => null)
        ]);
        for (const x of arr(sl, "records")) {
          if (!x || !x.calendarDate || x.deepSleepDurationInSeconds == null && x.lightSleepDurationInSeconds == null) continue;
          const m = (v) => v == null ? null : Math.round(v / 60);
          put(x.calendarDate, { sl: clean({ deep: m(x.deepSleepDurationInSeconds), light: m(x.lightSleepDurationInSeconds), rem: m(x.remSleepInSeconds), awake: m(x.awakeDurationInSeconds), total: m(x.durationInSeconds), score: x.overallSleepScore && x.overallSleepScore.value, start: x.startTimeInSeconds != null ? clockOf(x.startTimeInSeconds, x.startTimeOffsetInSeconds) : null, end: x.startTimeInSeconds != null && x.durationInSeconds ? clockOf(x.startTimeInSeconds + x.durationInSeconds + (x.awakeDurationInSeconds || 0), x.startTimeOffsetInSeconds) : null, respA: x.sleepRespirationSummary && r1(x.sleepRespirationSummary.avg), spo2: x.sleepSpo2Summary && r1(x.sleepSpo2Summary.avg), spo2Min: x.sleepSpo2Summary && x.sleepSpo2Summary.min, tl: timeline(x) }) });
        }
        for (const x of arr(ds, "records")) {
          if (!x || !x.calendarDate) continue;
          put(x.calendarDate, { g: clean({
            steps: x.steps,
            stepsGoal: x.stepsGoal,
            floors: x.floorsClimbed,
            stress: x.averageStressLevel > 0 ? x.averageStressLevel : null,
            stressMax: x.maxStressLevel,
            stressMin: clean({ rest: m60(x.restStressDurationInSeconds), low: m60(x.lowStressDurationInSeconds), med: m60(x.mediumStressDurationInSeconds), high: m60(x.highStressDurationInSeconds) }),
            bbWake: x.bodyBatteryAtWakeTime,
            bbHi: x.is_partial_day ? null : x.bodyBatteryHighestValue,
            bbLo: x.is_partial_day ? null : x.bodyBatteryLowestValue,
            bbLast: x.bodyBatteryLatestValue,
            bbCh: x.bodyBatteryChargedValue,
            bbDr: x.bodyBatteryDrainedValue,
            im: x.intensity_minutes,
            imGoal: x.intensityDurationGoalInSeconds ? Math.round(x.intensityDurationGoalInSeconds / 60) : null,
            hrMax: x.maxHeartRateInBeatsPerMinute,
            hrMin: x.minHeartRateInBeatsPerMinute,
            rhrG: x.restingHeartRateInBeatsPerMinute,
            hrAvg: x.averageHeartRateInBeatsPerMinute,
            act: x.activeKilocalories,
            partial: x.is_partial_day || null
          }) });
        }
        for (const x of arr(um, "records")) if (x && x.calendarDate) put(x.calendarDate, clean({ vo2: x.vo2MaxCycling || x.vo2Max, vo2Run: x.vo2MaxCycling && x.vo2Max && x.vo2Max !== x.vo2MaxCycling ? x.vo2Max : null, fitAge: x.fitnessAge }));
      } catch (err) {
        firstErr = firstErr || err;
        notes.push("Garmin " + s + ": " + msg(err));
      }
      setStatus({ healthProgress: "Garmin bis " + e });
    }
    const wFrom = first ? addDays(today2, -730) : addDays(meta.lastDay || today2, -10);
    for (let ws = wFrom; ws <= today2; ws = addDays(ws, 92)) try {
      const we = addDays(ws, 92) > today2 ? addDays(today2, 1) : addDays(ws, 92);
      let w;
      try {
        w = await call("withings_get_measurements", { startdate: ws, enddate: we });
      } catch (err) {
        if (err && (err.code === "tool_error" || err.code === "server_unavailable")) {
          await sleep(2500);
          w = await call("withings_get_measurements", { startdate: ws, enddate: we });
        } else throw err;
      }
      setStatus({ healthProgress: "Withings bis " + we });
      for (const x of arr(w, "measurements")) {
        if (!x || !x.date) continue;
        const d = localDate(x.date, x.timezone);
        const o = clean({ weight: r1(x.weight_kg), fatPct: r1(x.fat_ratio_pct), fatKg: r1(x.fat_mass_kg), muscle: r1(x.muscle_mass_kg), bone: r1(x.bone_mass_kg), water: r1(x.hydration_kg), visceral: r1(x.visceral_fat_index), bmr: x.basal_metabolic_rate, pwv: r1(x.pulse_wave_velocity), vasc: r1(x.vascular_age), pulse: x.heart_pulse, sys: x.systolic_blood_pressure, dia: x.diastolic_blood_pressure });
        if (Object.keys(o).length) put(d, { wi: { ...days[d] && days[d].wi || {}, ...o, t: x.date } });
      }
    } catch (err) {
      firstErr = firstErr || err;
      notes.push("Withings: " + msg(err));
    }
    let pmc = null;
    try {
      pmc = await call("get_pmc_status", {});
    } catch (err) {
    }
    if (!Object.keys(days).length && firstErr) throw new HealthError(firstErr.code || "unknown", notes.join(" \xB7 "));
    const byMonth = {};
    for (const [d, v] of Object.entries(days)) (byMonth[d.slice(0, 7)] || (byMonth[d.slice(0, 7)] = {}))[d] = v;
    for (const [ym, add] of Object.entries(byMonth)) {
      const cur = getState().health[ym] && getState().health[ym].days || {};
      const merged = { ...cur };
      for (const [d, v] of Object.entries(add)) merged[d] = { ...cur[d] || {}, ...v };
      await setDoc("health/" + ym, { days: merged });
    }
    const allDays = Object.keys(days).sort();
    await setDoc("meta/health", clean({
      v: 5,
      lastSync: Date.now(),
      lastDay: allDays.length ? allDays[allDays.length - 1] : today2,
      pmc: pmc && pmc.available !== false ? clean({ ctl: pmc.ctl, atl: pmc.atl, tsb: pmc.tsb, form: pmc.form_status, trend: pmc.fitness_trend, ramp: pmc.ramp_rate, date: pmc.date, conf: pmc.data_confidence && pmc.data_confidence.overall, since: pmc.data_confidence && pmc.data_confidence.history_start }) : meta.pmc || null,
      notes: notes.length ? notes.slice(0, 5) : null
    }));
    setStatus({ healthSyncing: false, healthProgress: null });
    return { days: allDays.length };
  } catch (e) {
    setStatus({ healthSyncing: false, healthProgress: null, healthError: explainHealth(e) });
    throw e;
  }
}
function m60(v) {
  return v == null ? null : Math.round(v / 60);
}
var cache2 = { v: null, list: [], map: {} };
function healthDays() {
  const H = getState().health;
  if (cache2.v === H) return cache2;
  const map = {};
  for (const doc of Object.values(H)) Object.assign(map, doc && doc.days || {});
  const list = Object.keys(map).sort().map((d) => ({ date: d, ...map[d] }));
  cache2 = { v: H, list, map };
  return cache2;
}

// src/viz-data.js
var DAY = 864e5;
var tOf = (iso3) => Date.parse(iso3 + "T12:00:00Z");
var isoOf = (t) => new Date(t).toISOString().slice(0, 10);
var addD = (iso3, n2) => isoOf(tOf(iso3) + n2 * DAY);
var hmm = (m) => m == null ? "\u2013" : Math.floor(m / 60) + ":" + String(Math.round(m % 60)).padStart(2, "0");

// src/env.js
var WEB = true;

// src/metrics.js
var hm2 = (m) => m == null ? "\u2013" : Math.floor(m / 60) + ":" + String(Math.round(m % 60)).padStart(2, "0");
var pmcSrc = (r) => WEB || r && r.src && r.src.pmc === "hansport" ? "hansport" : "athletedata";
var band = (b) => b && b[0] != null && b[1] != null ? [b[0] - b[1], b[0] + b[1]] : null;
var M = {
  rec: {
    label: "Bereitschaft",
    icon: "battery-full",
    unit: "/100",
    src: (r) => WEB || r && r.rec == null && r.rdy != null ? "hansport" : "athletedata",
    get: (r) => WEB ? r.rdy : r.rec != null ? r.rec : r.rdy,
    fmt: (v) => int(v),
    max: 100,
    better: "up",
    explain: WEB ? "Von hansport berechnet (0\u2013100) aus f\xFCnf Faktoren, jeweils verglichen mit deiner eigenen Basis der letzten 60 Tage: HRV 25 %, Schlaf 25 % (Dauer zum Bedarf und Schlafschuld der letzten 3 N\xE4chte), Ruhepuls 15 %, Trainingsbelastung 20 % (7 zu 28 Tagen) und Body Battery beim Aufwachen 15 %. Fehlt ein Faktor, werden die Gewichte auf die \xFCbrigen verteilt. Ist der Ruhepuls oder die Atemfrequenz deutlich erh\xF6ht, ist h\xF6chstens \u201Elocker\u201C m\xF6glich. Ab 75 intensiv, 55\u201374 normal, 40\u201354 locker, darunter Ruhe. Eine Sch\xE4tzung, keine medizinische Bewertung." : "Wert von athletedata (0\u2013100): vergleicht HRV und Ruhepuls der letzten Nacht mit deinem eigenen Normalbereich der letzten 60 Tage und ber\xFCcksichtigt Schlaf und Schlafschuld. Er beantwortet eine Frage: wie intensiv du heute trainieren kannst. Er ist nicht derselbe Wert wie in der Garmin-App.",
    say: (v, r) => v == null ? null : { go_hard: "Bereit f\xFCr eine intensive Einheit.", steady: "Normales Training passt.", easy: "Heute eher locker.", rest: "Heute eher Erholung." }[WEB ? null : r.verdict] || { intensiv: "Bereit f\xFCr eine intensive Einheit.", hart: "Bereit f\xFCr eine intensive Einheit.", normal: "Normales Training passt.", locker: "Heute eher locker.", ruhe: "Heute eher Erholung." }[r.rdyK] || null
  },
  slScore: {
    label: "Schlafscore",
    icon: "half-moon",
    unit: "/100",
    src: (r) => r.src && r.src.sleep || "garmin",
    get: (r) => r.slScore,
    fmt: (v) => int(v),
    max: 100,
    better: "up",
    explain: "Garmins Bewertung der Nacht (0\u2013100) aus Dauer, Tiefschlaf, REM, Unruhe und Stress im Schlaf. Ab 80 gilt die Nacht bei Garmin als gut, unter 60 als schwach.",
    say: (v) => v == null ? null : v >= 80 ? "Gute Nacht." : v >= 60 ? "Ordentliche Nacht." : "Schwache Nacht."
  },
  sleep: {
    label: "Schlafdauer",
    icon: "half-moon",
    unit: "h",
    src: (r) => r.src && r.src.sleep || "garmin",
    get: (r) => r.slMin,
    fmt: hm2,
    better: "up",
    normal: (r) => r.need ? [r.need - 30, r.need + 30] : null,
    explain: "Gemessene Schlafzeit der Nacht vor dem Datum (das Datum ist der Aufwachtag). Der Schlafbedarf ist " + (WEB ? "Garmins" : "athletedatas") + " Sch\xE4tzung aus deinen eigenen N\xE4chten, die Schlafschuld die Summe der Fehlzeit der letzten 3 N\xE4chte.",
    say: (v, r) => v == null ? null : r.debt != null && r.debt > 60 ? "Schlafschuld " + hm2(r.debt) + " h." : r.need ? v >= r.need ? "Bedarf (" + hm2(r.need) + " h) gedeckt." : hm2(r.need - v) + " h unter deinem Bedarf." : null
  },
  hrv: {
    label: "HRV",
    icon: "activity",
    unit: "ms",
    src: (r) => r.src && r.src.hrv || "garmin",
    get: (r) => r.hrv,
    fmt: (v) => int(v),
    better: "up",
    normal: (r) => band(r.base && r.base.hrv),
    explain: "Herzfrequenzvariabilit\xE4t: Schwankung der Abst\xE4nde zwischen Herzschl\xE4gen, gemessen nachts von deiner Garmin-Uhr (Durchschnitt der Nacht). H\xF6her als dein Normalbereich spricht f\xFCr gute Erholung, deutlich darunter f\xFCr Belastung, Stress, Alkohol oder beginnende Krankheit. Vergleichen l\xE4sst sich nur mit dir selbst.",
    say: (v, r) => {
      const b = band(r.base && r.base.hrv);
      if (v == null || !b) return null;
      return v < b[0] ? "Unter deinem Normalbereich." : v > b[1] ? "\xDCber deinem Normalbereich." : "In deinem Normalbereich.";
    }
  },
  rhr: {
    label: "Ruhepuls",
    icon: "heart",
    unit: "bpm",
    src: (r) => r.src && r.src.rhr || "garmin",
    get: (r) => r.rhr,
    fmt: (v) => int(v),
    better: "down",
    normal: (r) => band(r.base && r.base.rhr),
    explain: "Niedrigster stabiler Puls des Tages laut Garmin. Steigt er mehrere Tage \xFCber deinen Normalbereich, deutet das auf Erm\xFCdung, Stress oder eine Erk\xE4ltung hin; sinkt er langfristig, oft auf bessere Ausdauer.",
    say: (v, r) => {
      const b = band(r.base && r.base.rhr);
      if (v == null || !b) return null;
      return v > b[1] ? "\xDCber deinem Normalbereich." : v < b[0] ? "Unter deinem Normalbereich." : "In deinem Normalbereich.";
    }
  },
  resp: {
    label: "Atemfrequenz",
    icon: "droplet",
    unit: "/min",
    src: (r) => r.src && r.src.resp || "garmin",
    get: (r) => r.resp,
    fmt: (v) => num(v, 1),
    better: null,
    normal: (r) => band(r.base && r.base.resp),
    explain: "Atemz\xFCge pro Minute im Schlaf. Ein Anstieg um mehr als 1\u20132 \xFCber deinen Normalbereich ist oft ein fr\xFChes Zeichen f\xFCr Infekte oder hohe Belastung.",
    say: (v, r) => {
      const b = band(r.base && r.base.resp);
      if (v == null || !b) return null;
      return v > b[1] ? "Erh\xF6ht gegen\xFCber deinem Normalbereich." : "Im \xFCblichen Bereich.";
    }
  },
  bb: {
    label: "Body Battery",
    icon: "flash",
    unit: "/100",
    src: () => "garmin",
    get: (r) => r.g && r.g.bbWake,
    fmt: (v) => int(v),
    max: 100,
    better: "up",
    explain: "Garmins Energiewert (0\u2013100) beim Aufwachen. Schlaf und Ruhe laden ihn, Belastung und Stress verbrauchen ihn. Unter 25 beim Aufwachen hei\xDFt: kaum erholt.",
    say: (v, r) => v == null ? null : (v >= 75 ? "Gut geladen aufgewacht." : v >= 50 ? "Mittel geladen." : v >= 25 ? "Wenig geladen." : "Kaum erholt.") + (r.g && r.g.bbLast != null ? " Zuletzt " + r.g.bbLast + "." : "")
  },
  stress: {
    label: "Stress",
    icon: "brain",
    unit: "/100",
    src: () => "garmin",
    get: (r) => r.g && !r.g.partial ? r.g.stress : null,
    fmt: (v) => int(v),
    max: 100,
    better: "down",
    explain: "Garmins Tagesdurchschnitt aus der Herzfrequenzvariabilit\xE4t im Wachzustand (0\u2013100). 0\u201325 Ruhe, 26\u201350 niedrig, 51\u201375 mittel, 76\u2013100 hoch. Training z\xE4hlt Garmin nicht mit.",
    say: (v) => v == null ? null : v <= 25 ? "Ruhiger Tag." : v <= 50 ? "Niedriger Stress." : v <= 75 ? "Mittlerer Stress." : "Hoher Stress."
  },
  steps: {
    label: "Schritte",
    icon: "walking",
    unit: "",
    src: (r) => r.src && r.src.steps || "garmin",
    get: (r) => r.g && !r.g.partial ? r.g.steps : r.steps,
    fmt: (v) => int(v),
    better: "up",
    explain: "Schritte des ganzen Tages laut Garmin. Das Ziel passt Garmin automatisch an deine letzten Tage an.",
    say: (v, r) => v == null ? null : r.g && r.g.stepsGoal ? v >= r.g.stepsGoal ? "Tagesziel erreicht." : "Ziel " + int(r.g.stepsGoal) + "." : null
  },
  akcal: {
    label: "Kalorien",
    icon: "fire-flame",
    unit: "kcal",
    src: () => "acts",
    get: (r) => r.akcal,
    fmt: (v) => int(v),
    better: null,
    explain: "Summe der Kalorien deiner Aktivit\xE4ten an diesem Tag, wie sie Garmin (fr\xFCher Strava) f\xFCr jede Einheit angibt. Der Ruheumsatz ist nicht enthalten; ihn zeigt hansport nur, wenn Garmin einen Wert liefert. Kalorienangaben sind Sch\xE4tzungen der Ger\xE4te."
  },
  kcal: {
    label: "Aktive Kalorien (Garmin)",
    icon: "fire-flame",
    unit: "kcal",
    src: () => "garmin",
    get: (r) => r.g && !r.g.partial ? r.g.act : null,
    fmt: (v) => int(v),
    better: null,
    explain: "Kalorien, die du \xFCber den Grundumsatz hinaus verbrauchst \u2013 laut Garmin aus Bewegung und Training. Der Grundumsatz ist nicht enthalten, deshalb ist die Summe kleiner als dein Tagesverbrauch."
  },
  im: {
    label: "Intensit\xE4tsminuten",
    icon: "timer",
    unit: "min",
    src: () => "garmin",
    get: (r) => r.g && !r.g.partial ? r.g.im : null,
    fmt: (v) => int(v),
    better: "up",
    explain: "Garmins Intensit\xE4tsminuten: mittlere Belastung z\xE4hlt einfach, hohe doppelt. Die WHO empfiehlt mindestens 150 pro Woche; Garmin setzt dein Wochenziel entsprechend."
  },
  vo2: {
    label: "VO2max",
    icon: "graph-up",
    unit: "ml/kg/min",
    src: () => "garmin",
    get: (r) => r.vo2,
    fmt: (v) => int(v),
    better: "up",
    sparse: true,
    explain: "Maximale Sauerstoffaufnahme, von Garmin aus Rad-Einheiten mit Puls und Leistung gesch\xE4tzt (kein Labormesswert). H\xF6her hei\xDFt mehr aerobe Kapazit\xE4t. Aussagekr\xE4ftig ist vor allem der eigene Verlauf \xFCber Wochen.",
    say: (v, r) => v == null ? null : r.fitAge ? "Fitnessalter laut Garmin: " + r.fitAge + "." : null
  },
  weight: {
    label: "Gewicht",
    icon: "weight",
    unit: "kg",
    src: () => "withings",
    get: (r) => r.wi && r.wi.weight,
    fmt: (v) => num(v, 1),
    better: null,
    sparse: true,
    explain: "Gemessen mit deiner Withings-Waage. Tageswerte schwanken durch Wasser und Mahlzeiten um 0,5\u20131 kg; aussagekr\xE4ftig ist der Trend \xFCber Wochen."
  },
  fatPct: {
    label: "K\xF6rperfett",
    icon: "percentage-circle",
    unit: "%",
    src: () => "withings",
    get: (r) => r.wi && r.wi.fatPct,
    fmt: (v) => num(v, 1),
    better: "down",
    sparse: true,
    explain: "Von der Withings-Waage per Bioimpedanz gesch\xE4tzt. Der Absolutwert ist ungenau, Ver\xE4nderungen \xFCber Wochen sind brauchbar, wenn du unter gleichen Bedingungen misst (morgens, n\xFCchtern)."
  },
  muscle: {
    label: "Muskelmasse",
    icon: "gym",
    unit: "kg",
    src: () => "withings",
    get: (r) => r.wi && r.wi.muscle,
    fmt: (v) => num(v, 1),
    better: "up",
    sparse: true,
    explain: "Von der Withings-Waage gesch\xE4tzt (Bioimpedanz). Gut f\xFCr den Trend, nicht als exakter Wert."
  },
  visceral: {
    label: "Viszerales Fett",
    icon: "stats-report",
    unit: "Index",
    src: () => "withings",
    get: (r) => r.wi && r.wi.visceral,
    fmt: (v) => num(v, 1),
    better: "down",
    sparse: true,
    explain: "Index f\xFCr Fett im Bauchraum, von der Withings-Waage gesch\xE4tzt. Aussagekr\xE4ftig ist der Verlauf bei gleichen Messbedingungen."
  },
  vasc: {
    label: "Gef\xE4\xDFalter",
    icon: "heart",
    unit: "Jahre",
    src: () => "withings",
    get: (r) => r.wi && r.wi.vasc,
    fmt: (v) => num(v, 1),
    better: "down",
    sparse: true,
    explain: "Von Withings aus der Pulswellengeschwindigkeit abgeleitet: wie elastisch deine Arterien im Vergleich zu Gleichaltrigen sind. Eine Sch\xE4tzung, keine Diagnose."
  },
  pwv: {
    label: "Pulswellengeschw.",
    icon: "activity",
    unit: "m/s",
    src: () => "withings",
    get: (r) => r.wi && r.wi.pwv,
    fmt: (v) => num(v, 1),
    better: "down",
    sparse: true,
    explain: "Wie schnell sich die Pulswelle in den Arterien ausbreitet, gemessen von der Withings-Waage. Niedriger hei\xDFt elastischere Gef\xE4\xDFe."
  },
  ctl: {
    label: "Fitness",
    icon: "graph-up",
    unit: "CTL",
    src: pmcSrc,
    get: (r) => r.ctl,
    fmt: (v) => num(v, 1),
    better: "up",
    explain: "Chronische Trainingsbelastung: gewichteter Schnitt deiner Belastung der letzten 42 Tage, " + (WEB ? "von hansport selbst berechnet. Belastung je Einheit: Strava Relative Effort; wo er fehlt, pulsbasiert (Dauer und Durchschnittspuls zwischen Ruhe- und Maximalpuls), auf die Relative-Effort-Skala geeicht." : "von athletedata aus deinen Strava-Einheiten berechnet.") + " Kein Prozentwert, nur mit dir selbst vergleichbar."
  },
  atl: {
    label: "Erm\xFCdung",
    icon: "fire-flame",
    unit: "ATL",
    src: pmcSrc,
    get: (r) => r.atl,
    fmt: (v) => num(v, 1),
    better: null,
    explain: "Akute Belastung (Erm\xFCdung): gewichteter Schnitt der letzten 7 Tage. Liegt sie deutlich \xFCber der Fitness, bist du erm\xFCdet."
  },
  tsb: {
    label: "Form",
    icon: "compass",
    unit: "TSB",
    src: pmcSrc,
    get: (r) => r.tsb,
    fmt: (v) => (v > 0 ? "+" : "") + num(v, 1),
    better: null,
    explain: "Fitness minus Erm\xFCdung. Positiv hei\xDFt ausgeruht, um 0 neutral, unter \u221210 produktiv erm\xFCdet, unter \u221230 sehr hohe Belastung. Die Werte stabilisieren sich erst nach rund 42 Tagen Daten."
  }
};

// src/coach-logic.js
var clamp = (v) => Math.max(0, Math.min(100, v));
var n0 = (v) => num(v, 0).replace("-", "\u2212");
var n1 = (v) => num(v, 1).replace("-", "\u2212");
var WEIGHTS = { hrv: 0.25, sleep: 0.25, rhr: 0.15, load: 0.2, bb: 0.15 };
var FACTOR_LABEL = { hrv: "HRV", sleep: "Schlaf", rhr: "Ruhepuls", load: "Belastung", bb: "Body Battery" };
var LEVELS = [
  { min: 75, k: "intensiv", name: "Intensiv", label: "intensiv m\xF6glich" },
  { min: 55, k: "normal", name: "Normal", label: "normales Training" },
  { min: 40, k: "locker", name: "Locker", label: "locker" },
  { min: 0, k: "ruhe", name: "Ruhe", label: "Ruhe / aktive Erholung" }
];
var levelOf = (v) => LEVELS.find((l) => v >= l.min);
var sdTxt = (z) => Math.abs(z) < 0.05 ? "\xB10,0 SD" : (z > 0 ? "+" : "\u2212") + num(Math.abs(z), 1) + " SD";
var devOf = (pts) => Math.max(-1, Math.min(1, (pts - 60) / 40));
function rowFor(H, date) {
  const has = (r2) => r2 && (r2.hrv != null || r2.rhr != null || r2.sl && r2.sl.total || r2.slMin != null || r2.g && r2.g.bbWake != null);
  const r = H.map[date];
  if (has(r)) return { r, date };
  const y = H.map[addD(date, -1)];
  return has(y) ? { r: y, date: addD(date, -1) } : null;
}
function loadRatio(H, date) {
  let a = 0, c = 0, nc = 0;
  for (let i = 0; i < 28; i++) {
    const r = H.map[addD(date, -i)];
    const l = r && r.load != null ? r.load : null;
    if (l == null) continue;
    c += l;
    nc++;
    if (i < 7) a += l;
  }
  if (nc < 21) return null;
  const acute = a / 7, chronic = c / 28;
  if (chronic < 3) return null;
  return { acute, chronic, ratio: acute / chronic };
}
function readiness(H, date) {
  const x = rowFor(H, date);
  if (!x) return null;
  const r = x.r, parts = [], caps2 = [];
  const b = r.rb || r.base || {};
  if (r.hrv != null && b.hrv && b.hrv[1]) {
    const z = (r.hrv - b.hrv[0]) / b.hrv[1];
    parts.push({ k: "hrv", val: n0(r.hrv) + " ms", base: `Basis ${n0(b.hrv[0])} \xB1 ${n0(b.hrv[1])}`, formula: `60 + 20 \xD7 ${n1(z)}`, pts: clamp(60 + 20 * z), z, dTxt: sdTxt(z) });
  }
  const sl = r.sl || {}, tot = sl.total != null ? sl.total : r.slMin, need = r.need;
  if (tot != null && need) {
    let debt = 0;
    for (let i = 0; i < 3; i++) {
      const q = H.map[addD(x.date, -i)] || (i === 0 ? r : null);
      const t = q && (q.sl && q.sl.total != null ? q.sl.total : q.slMin);
      if (q && t != null && q.need) debt += Math.max(0, q.need - t);
    }
    const dur2 = Math.min(1, tot / need) * 100, dPts = Math.max(0, 100 - debt / 3);
    parts.push({ k: "sleep", val: hmm(tot) + " h", base: "Bedarf " + hmm(need) + (debt ? " \xB7 Schuld " + n0(debt) + " min" : ""), formula: `0,7 \xD7 ${n0(dur2)} + 0,3 \xD7 ${n0(dPts)}`, pts: clamp(0.7 * dur2 + 0.3 * dPts), short: tot < need ? need - tot : 0, debt, dTxt: n0(Math.min(100, tot / need * 100)) + " %" });
  }
  if (r.rhr != null && b.rhr && b.rhr[1]) {
    const z = (b.rhr[0] - r.rhr) / b.rhr[1];
    parts.push({ k: "rhr", val: n0(r.rhr) + " bpm", base: `Basis ${n0(b.rhr[0])} \xB1 ${n0(b.rhr[1])}`, formula: `60 + 20 \xD7 ${n1(z)}`, pts: clamp(60 + 20 * z), z, dTxt: sdTxt(-z) });
    if (-z > 2) caps2.push("Ruhepuls deutlich \xFCber deiner Basis (" + sdTxt(-z) + ")");
  }
  const lr = loadRatio(H, x.date);
  if (lr) {
    const q = lr.ratio;
    const pts = q <= 1 ? Math.min(90, 70 + 40 * (1 - q)) : clamp(70 - 80 * (q - 1));
    parts.push({ k: "load", val: "\xD8 " + n0(lr.acute) + " pro Tag in 7 Tagen", base: "\xD8 28 Tage " + n0(lr.chronic), formula: q <= 1 ? `70 + 40 \xD7 (1 \u2212 ${num(q, 2)})` : `70 \u2212 80 \xD7 (${num(q, 2)} \u2212 1)`, pts, ratio: q, dTxt: num(q, 2) });
  }
  const bbw = r.g && r.g.bbWake;
  if (bbw != null) {
    const bz = b.bb && b.bb[1] ? (bbw - b.bb[0]) / b.bb[1] : null;
    parts.push({ k: "bb", val: n0(bbw) + " beim Aufwachen", base: bz != null ? `Basis ${n0(b.bb[0])} \xB1 ${n0(b.bb[1])}` : "noch keine Basis, Wert direkt", formula: bz != null ? `60 + 20 \xD7 ${n1(bz)}` : `${n0(bbw)} (direkt)`, pts: bz != null ? clamp(60 + 20 * bz) : clamp(bbw), z: bz, dTxt: bz != null ? sdTxt(bz) : n0(bbw) });
  }
  if (r.resp != null && b.resp && b.resp[1] && r.resp - b.resp[0] > 2 * b.resp[1] && r.resp - b.resp[0] >= 1) caps2.push("Atemfrequenz deutlich erh\xF6ht (" + num(r.resp, 1) + " statt " + num(b.resp[0], 1) + ")");
  if (!parts.some((p) => p.k !== "load") || parts.length < 2) return null;
  const wsum = parts.reduce((t, p) => t + WEIGHTS[p.k], 0);
  for (const p of parts) {
    p.w = WEIGHTS[p.k] / wsum;
    p.label = FACTOR_LABEL[p.k];
    p.dev = devOf(p.pts);
  }
  let score100 = Math.round(parts.reduce((t, p) => t + p.w * p.pts, 0));
  const raw = score100;
  if (caps2.length && score100 > 45) score100 = 45;
  const level = levelOf(score100);
  const missing = Object.keys(WEIGHTS).filter((k) => !parts.some((p) => p.k === k)).map((k) => FACTOR_LABEL[k]);
  return { score: score100, raw, capped: caps2, level, parts, missing, date: x.date, r };
}
var REC = {
  ruhe: { title: "Heute: Ruhe oder sehr locker", detail: "H\xF6chstens 30\u201345 min in Zone 1, sonst Pause.", head: "Heute Ruhe", line: "Pause oder h\xF6chstens 30\u201345 min ganz locker in Zone 1." },
  locker: { title: "Heute: locker, 45\u201375 min Zone 2", detail: "Ruhig rollen, keine Intervalle, Puls unter der Zone-2-Obergrenze.", head: "Heute locker", line: "45\u201375 min in Zone 1\u20132, keine Intervalle." },
  normal: { title: "Heute: normal, 60\u2013120 min Zone 2", detail: "Ausdauer in Zone 2, kurze Tempoabschnitte sind m\xF6glich.", head: "Heute normal", line: "60\u2013120 min in Zone 2, kurze Tempoabschnitte sind m\xF6glich." },
  intensiv: { title: "Heute: intensiv oder lang m\xF6glich", detail: "Intervalle oder eine lange Ausfahrt passen.", head: "Heute intensiv m\xF6glich", line: "Intervalle oder eine lange Ausfahrt passen." }
};
REC.hart = REC.intensiv;
function recommendation(R2, H, date, plan) {
  if (!R2) return null;
  let lk = R2.level.k;
  const notes = [];
  const tsb = R2.r.tsb != null ? R2.r.tsb : (H.map[addD(R2.date, -1)] || {}).tsb;
  if (tsb != null && tsb < -20 && (lk === "intensiv" || lk === "hart" || lk === "normal")) {
    lk = "locker";
    notes.push("Form unter \u221220: trotz guter Einzelwerte lieber locker.");
  }
  for (const c of R2.capped || []) notes.push(c + ": heute h\xF6chstens locker. Bleibt das so oder f\xFChlst du dich krank, \xE4rztlich abkl\xE4ren lassen.");
  const dir = R2.score >= 55 ? -1 : 1;
  const reasons = [...R2.parts].sort((a, b) => dir * (a.pts - b.pts)).slice(0, 3).map((p) => {
    if (p.k === "sleep") return p.short ? `Schlaf ${p.val}, ${hmm(p.short)} h unter deinem Bedarf` : `Schlaf ${p.val}, Bedarf gedeckt`;
    if (p.k === "hrv") return `HRV ${p.val} \u2013 ${p.z < -1.2 ? "deutlich unter" : p.z < -0.3 ? "unter" : p.z > 1.2 ? "deutlich \xFCber" : p.z > 0.3 ? "\xFCber" : "nahe"} deiner Basis`;
    if (p.k === "rhr") return `Ruhepuls ${p.val} \u2013 ${p.z < -1.2 ? "deutlich h\xF6her" : p.z < -0.3 ? "h\xF6her" : p.z > 0.3 ? "niedriger" : "nahe"} als \xFCblich`;
    if (p.k === "load") return `Belastung der letzten 7 Tage ${p.ratio > 1.3 ? "deutlich \xFCber" : p.ratio > 1.05 ? "\xFCber" : p.ratio < 0.8 ? "unter" : "nahe"} deinem 28-Tage-Schnitt`;
    if (p.k === "bb") return `Body Battery ${p.val}${p.z != null ? p.z < -0.5 ? ", weniger als \xFCblich" : p.z > 0.5 ? ", mehr als \xFCblich" : ", wie \xFCblich" : ""}`;
    return `${p.val} (${p.base})`;
  });
  const today2 = plan && plan.days ? plan.days.find((d) => d.date === date) : null;
  let planNote = null;
  if (today2) {
    const hardPlan = ["intervalle", "lang"].includes(today2.art);
    planNote = hardPlan && (lk === "locker" || lk === "ruhe") ? `Geplant war \u201E${today2.titel}\u201C \u2013 heute lieber verschieben.` : `Geplant: \u201E${today2.titel}\u201C \u2013 passt zur Bereitschaft.`;
  }
  return { ...REC[lk], k: lk, reasons, notes, planNote };
}

// src/web/health.js
var TZ2 = "Europe/Rome";
var HealthError2 = class extends Error {
  constructor(code, msg) {
    super(msg || code);
    this.code = code;
  }
};
function explainHealth2(e) {
  const c = e && e.code;
  switch (c) {
    case "garmin_not_configured":
      return "Garmin ist noch nicht eingerichtet: GARMIN_API_KEY fehlt in Vercel.";
    case "garmin_key_invalid":
      return "Garmin lehnt den API-Schl\xFCssel ab. Erzeuge im Garmin-Entwicklerportal einen neuen und trage ihn in Vercel als GARMIN_API_KEY ein.";
    case "garmin_token_unavailable":
      return "Garmin gibt gerade kein Zugriffstoken aus (St\xF6rung bei Garmin). Der Abgleich holt die Werte beim n\xE4chsten Versuch nach; h\xE4lt es \xFCber Stunden an, ist eher der Schl\xFCssel abgelaufen.";
    case "garmin_token_failed":
      return "Der Tokenabruf bei Garmin ist fehlgeschlagen. Pr\xFCfe GARMIN_API_KEY in Vercel.";
    case "garmin_unavailable":
      return "Garmin ist gerade nicht erreichbar.";
    case "garmin_rate_limited":
      return "Garmin drosselt gerade. Versuch es gleich noch einmal.";
    case "withings_not_configured":
      return "Withings ist nicht eingerichtet (WITHINGS_CLIENT_ID/SECRET in Vercel).";
    case "withings_not_connected":
      return "Withings ist noch nicht verbunden (Mehr \u2192 Einstellungen).";
    case "unavailable":
      return "Keine Verbindung zum Server.";
    case "no_mcp":
      return "Diese Funktion gibt es in der Web-Version nicht.";
    case "athletedata_key_invalid":
      return "athletedata lehnt den Schl\xFCssel ab. Ist das Abo aktiv? Neuen Schl\xFCssel unter athletedata.health/dashboard/mcp erzeugen und in Vercel eintragen.";
    case "athletedata_not_configured":
      return "athletedata ist nicht eingerichtet (ATHLETEDATA_API_KEY in Vercel).";
    case "athletedata_unavailable":
      return "athletedata ist gerade nicht erreichbar.";
    default:
      return "Gesundheitsdaten konnten nicht geladen werden" + (e && e.message ? ": " + String(e.message).slice(0, 140) : ".");
  }
}
var adOn = null;
var athletedataWanted = () => !!(((getState().settings || {}).main || {}).sources || {}).athletedata;
async function athletedataOn() {
  if (!athletedataWanted()) {
    globalThis.__hsFlags = { ...globalThis.__hsFlags || {}, athletedata: false };
    return false;
  }
  if (adOn != null) return adOn;
  try {
    const s = await api("/api/status");
    adOn = !!(s.athletedata && s.athletedata.configured);
  } catch (e) {
    return false;
  }
  globalThis.__hsFlags = { ...globalThis.__hsFlags || {}, athletedata: adOn };
  return adOn;
}
var iso2 = (d) => d.toISOString().slice(0, 10);
var addDays2 = (s, n2) => {
  const d = /* @__PURE__ */ new Date(s + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n2);
  return iso2(d);
};
var localDate2 = (ts, tz) => new Intl.DateTimeFormat("sv-SE", { timeZone: tz || TZ2 }).format(new Date(ts));
var r12 = (v) => v == null || !isFinite(v) ? null : Math.round(v * 10) / 10;
var n = (v) => typeof v === "number" && isFinite(v) ? v : null;
var pos = (v) => n(v) != null && v > 0 ? v : null;
var m602 = (ms) => n(ms) == null ? null : Math.round(ms / 6e4);
var clean2 = (o) => {
  for (const k of Object.keys(o)) {
    const v = o[k];
    if (v == null || typeof v === "number" && !isFinite(v) || typeof v === "object" && !Array.isArray(v) && !Object.keys(clean2(v)).length) delete o[k];
  }
  return o;
};
var clockLocal = (ms) => {
  if (n(ms) == null) return null;
  const d = new Date(ms);
  return String(d.getUTCHours()).padStart(2, "0") + ":" + String(d.getUTCMinutes()).padStart(2, "0");
};
var valOf = (o) => o && typeof o === "object" ? n(o.value) : n(o);
function* windows(from, to, len) {
  for (let s = from; s <= to; s = addDays2(s, len)) {
    const e = addDays2(s, len - 1);
    yield [s, e > to ? to : e];
  }
}
var running3 = null;
function syncHealth2(opts = {}) {
  if (running3) return running3;
  running3 = athletedataOn().then(async (on) => {
    if (!on) return doSync2(opts);
    try {
      return await syncHealth(opts);
    } catch (e) {
      if (/^athletedata|^unauthorized_ad/.test(e && e.code || "")) {
        adOn = false;
        globalThis.__hsFlags = { ...globalThis.__hsFlags || {}, athletedata: false };
        return doSync2(opts);
      }
      throw e;
    }
  }).finally(() => {
    running3 = null;
  });
  return running3;
}
async function doSync2({ full = false } = {}) {
  const S = getState();
  const meta = S.meta && S.meta.health || {};
  const today2 = todayLocal();
  const fresh = full || !meta.lastSync;
  const from = fresh ? addDays2(today2, -364) : addDays2(meta.lastDay || today2, -4);
  setStatus({ healthSyncing: true, healthError: null });
  const days = {};
  const put = (d, patch) => {
    if (!d) return;
    const x = days[d] || (days[d] = {});
    for (const [k, v] of Object.entries(patch)) if (v != null) x[k] = v && typeof v === "object" && !Array.isArray(v) && x[k] && typeof x[k] === "object" ? { ...x[k], ...v } : v;
  };
  const notes = [];
  let firstErr = null, garminDown = null, bbDone = false, slProbe = null, ecgDone = null;
  const step = async (label, fn, src = "garmin") => {
    if (src === "garmin" && garminDown) return;
    try {
      await fn();
    } catch (e) {
      const c = e && e.code;
      if (c === "unauthorized" || c === "garmin_not_configured") throw e;
      if (c === "garmin_key_invalid" || c === "garmin_token_unavailable" || c === "garmin_token_failed") garminDown = e;
      firstErr = firstErr || e;
      const m = explainHealth2(e);
      if (!notes.some((x) => x.endsWith(m))) notes.push(label + ": " + m);
    }
  };
  const prog = (t) => setStatus({ healthProgress: t });
  try {
    await step("Tageswerte", async () => {
      for (const [s, e] of windows(from, today2, 360)) {
        const r = await garmin("/usersummary-service/v2/dailysummaries", { startDate: s, endDate: e });
        for (const x of r && r.data || []) {
          const d = x && x.calendarDate;
          if (!d) continue;
          const mv = x.movement || {}, hr = x.heartRate || {}, im = x.intensityMinutes || {}, stv = x.stress || {}, bb = x.bodyBattery || {}, cal = x.calories || {}, rp = x.respiration || {};
          const partial = d === today2;
          const imv = n(im.moderate) != null || n(im.vigorous) != null ? (im.moderate || 0) + 2 * (im.vigorous || 0) : null;
          put(d, clean2({
            rhr: pos(hr.restingValue),
            steps: valOf(mv.steps),
            bmr: pos(cal.burnedResting),
            act: n(cal.burnedActive),
            burn: partial ? null : pos(cal.burnedTotal),
            respDay: r12(pos(rp.avgValue)),
            g: clean2({
              steps: valOf(mv.steps),
              stepsGoal: mv.steps && n(mv.steps.goal),
              floors: valOf(mv.floorsAscended),
              stress: pos(stv.avgLevel),
              stressMax: pos(stv.maxLevel),
              stressMin: clean2({ rest: m602(stv.restDurationInMillis), low: m602(stv.lowStressDurationInMillis), med: m602(stv.mediumStressDurationInMillis), high: m602(stv.highStressDurationInMillis) }),
              bbHi: partial ? null : n(bb.maxValue),
              bbLo: partial ? null : n(bb.minValue),
              bbLast: n(bb.latestValue) ?? n(bb.endOfDayValue),
              bbCh: n(bb.chargedValue),
              bbDr: n(bb.drainedValue),
              im: imv,
              imGoal: n(im.goal),
              hrMax: pos(hr.maxValue),
              hrMin: pos(hr.minValue),
              rhrG: pos(hr.restingValue),
              act: n(cal.burnedActive),
              partial: partial || null
            }),
            src: { rhr: "garmin", steps: "garmin" }
          }));
        }
      }
      prog("Tageswerte");
    });
    await step("Schlaf", async () => {
      for (const [s, e] of windows(from, today2, 28)) {
        const r = await garmin("/sleep-service/sleep/dailySleepSummariesByDate", { startDate: s, endDate: e });
        const list = Array.isArray(r) ? r : r && (r.dailySleepDTOList || r.data) || [];
        for (const x of list) {
          if (!x || !x.calendarDate || !pos(x.sleepTimeSeconds)) continue;
          const m = (v) => n(v) == null ? null : Math.round(v / 60);
          const sc = x.sleepScores && x.sleepScores.overall;
          const total = m(x.sleepTimeSeconds);
          put(x.calendarDate, clean2({
            slMin: total,
            slScore: sc ? n(sc.value) : null,
            need: x.sleepNeed ? pos(x.sleepNeed.actual) ?? pos(x.sleepNeed.baseline) : null,
            resp: r12(pos(x.averageRespirationValue)),
            sl: clean2({ deep: m(x.deepSleepSeconds), light: m(x.lightSleepSeconds), rem: m(x.remSleepSeconds), awake: m(x.awakeSleepSeconds), total, score: sc ? n(sc.value) : null, start: clockLocal(x.sleepStartTimestampLocal), end: clockLocal(x.sleepEndTimestampLocal), respA: r12(pos(x.averageRespirationValue)), spo2: r12(pos(x.averageSpO2Value)), spo2Min: pos(x.lowestSpO2Value), hr: pos(x.avgHeartRate) }),
            src: { sleep: "garmin", resp: "garmin" }
          }));
        }
        prog("Schlaf bis " + e);
      }
    });
    await step("Schlafphasen", async () => {
      const pr = meta.slProbe || {};
      if (pr.at && !pr.has && Date.now() - pr.at < 30 * 864e5) return;
      const nights = Object.keys(days).filter((d) => days[d].sl && days[d].sl.total).sort().slice(-3).reverse();
      let has = false;
      for (const d of nights) {
        const x = await garmin("/sleep-service/sleep/dailySleep", { date: d });
        const tl = levelsTimeline(x);
        if (tl) {
          put(d, { sl: { ...days[d].sl || {}, tl } });
          has = true;
        } else if (!has) break;
      }
      slProbe = { at: Date.now(), has };
    });
    await step("HRV", async () => {
      for (const [s, e] of windows(from, today2, 28)) {
        const r = await garmin("/hrv-service/hrv/daily/" + s + "/" + e);
        for (const x of r && r.hrvSummaries || []) {
          if (!x || !x.calendarDate) continue;
          const b = x.baseline || {};
          put(x.calendarDate, clean2({ hrv: pos(x.lastNightAvg), hrvG: clean2({ wk: pos(x.weeklyAvg), lo: pos(b.balancedLow), hi: pos(b.balancedUpper), st: x.status || null }), src: { hrv: "garmin" } }));
        }
        prog("HRV bis " + e);
      }
    });
    await step("VO2max", async () => {
      for (const [s, e] of windows(from, today2, 90)) {
        const r = await garmin("/metrics-service/metrics/maxmet/daily/" + s + "/" + e);
        for (const x of Array.isArray(r) ? r : []) {
          const cy = x && x.cycling, ge = x && x.generic;
          const d = cy && cy.calendarDate || ge && ge.calendarDate;
          if (!d) continue;
          const vc = cy ? pos(cy.vo2MaxPreciseValue) ?? pos(cy.vo2MaxValue) : null, vg = ge ? pos(ge.vo2MaxPreciseValue) ?? pos(ge.vo2MaxValue) : null;
          put(d, clean2({ vo2: r12(vc ?? vg), vo2Run: vc != null && vg != null && Math.abs(vc - vg) > 0.05 ? r12(vg) : null }));
        }
      }
      const fa = await garmin("/fitnessage-service/fitnessage/v2/" + today2);
      if (fa && pos(fa.fitnessAge)) put(today2, { fitAge: r12(fa.fitnessAge) });
    });
    await step("Body Battery", async () => {
      const bFrom = fresh || !meta.bb30 ? addDays2(today2, -29) : from;
      for (let d = bFrom; d <= today2; d = addDays2(d, 1)) {
        const x = await garmin("/usersummary-service/usersummary/daily", { calendarDate: d });
        if (x && !x._empty) put(d, { g: clean2({ bbWake: n(x.bodyBatteryAtWakeTime), bbHi: d === today2 ? null : n(x.bodyBatteryHighestValue), bbLo: d === today2 ? null : n(x.bodyBatteryLowestValue) }) });
      }
      bbDone = true;
    });
    await step("Gewicht Garmin", async () => {
      const r = await garmin("/weight-service/weight/range/" + from + "/" + today2, { includeAll: true });
      for (const x of r && r.dailyWeightSummaries || []) {
        const w = x && x.latestWeight;
        if (!w || !pos(w.weight)) continue;
        const d = x.summaryDate || w.calendarDate;
        const kg = (g) => pos(g) ? r12(g > 1e3 ? g / 1e3 : g) : null;
        put(d, { gw: clean2({ weight: kg(w.weight), fatPct: r12(pos(w.bodyFat)), muscle: kg(w.muscleMass), bone: kg(w.boneMass), water: r12(pos(w.bodyWater)), src: w.sourceType || null }) });
      }
    });
    await step("Withings", async () => {
      const ws = await api("/api/withings?a=status");
      if (!ws.configured || !ws.connected) return;
      const wFrom = fresh ? addDays2(today2, -730) : addDays2(meta.lastDay || today2, -10);
      const toTs = Math.floor(Date.now() / 1e3) + 3600;
      const r = await api("/api/withings?a=meas&from=" + Math.floor((/* @__PURE__ */ new Date(wFrom + "T00:00:00Z")).getTime() / 1e3) + "&to=" + toTs);
      const T = { 1: "weight", 6: "fatPct", 8: "fatKg", 76: "muscle", 88: "bone", 77: "water", 170: "visceral", 226: "bmr", 91: "pwv", 155: "vasc", 11: "pulse", 10: "sys", 9: "dia" };
      const groups = (r && r.groups || []).slice().sort((a, b) => a.date - b.date);
      for (const g of groups) {
        const d = localDate2(g.date * 1e3, g.tz || TZ2);
        const o = {};
        for (const m of g.measures) if (T[m.type]) o[T[m.type]] = ["bmr", "pulse", "sys", "dia"].includes(T[m.type]) ? Math.round(m.v) : r12(m.v);
        if (Object.keys(o).length) put(d, { wi: { ...days[d] && days[d].wi || {}, ...o, t: new Date(g.date * 1e3).toISOString() } });
      }
      prog("Withings");
    }, "withings");
    await step("Withings EKG", async () => {
      const ws = await api("/api/withings?a=status");
      if (!ws.configured || !ws.connected) return;
      const eFrom = fresh || !meta.ecg ? addDays2(today2, -730) : addDays2(meta.lastDay || today2, -10);
      const toTs = Math.floor(Date.now() / 1e3) + 3600;
      const r = await api("/api/withings?a=heart&from=" + Math.floor((/* @__PURE__ */ new Date(eFrom + "T00:00:00Z")).getTime() / 1e3) + "&to=" + toTs);
      const E = {};
      for (const x of (r && r.records || []).slice().sort((a, b) => a.t - b.t)) {
        const d = localDate2(x.t * 1e3, x.tz || TZ2);
        const prev = E[d];
        E[d] = { t: new Date(x.t * 1e3).toISOString(), afib: x.afib, hr: x.hr != null ? Math.round(x.hr) : null, sid: x.sid, n: (prev ? prev.n : 0) + 1 };
      }
      const IV = { 135: "qrs", 136: "pr", 137: "qt", 138: "qtc" };
      for (const g of r && r.intervals || []) {
        const d = localDate2(g.date * 1e3, g.tz || TZ2);
        for (const m of g.measures) if (IV[m.type] && m.v > 0) (E[d] = E[d] || { n: 0 })[IV[m.type]] = Math.round(m.v < 5 ? m.v * 1e3 : m.v);
      }
      for (const [d, e] of Object.entries(E)) put(d, { wi: { ...days[d] && days[d].wi || {}, ecg: e } });
      ecgDone = { at: Date.now(), n: Object.keys(E).length, iv: r && r.note ? 0 : 1 };
      prog("Withings EKG");
    }, "withings");
    if (!Object.keys(days).length && firstErr) throw new HealthError2(firstErr.code || "unknown", notes.join(" \xB7 "));
    const merged = mergeDays(days);
    for (const d of Object.keys(days)) {
      const x = merged[d];
      const wi = x.wi, gw = x.gw;
      if (wi && wi.weight != null) {
        x.weight = wi.weight;
        if (wi.fatPct != null) x.fat = wi.fatPct;
        x.src = { ...x.src || {}, weight: "withings" };
      } else if (gw && gw.weight != null) {
        x.weight = gw.weight;
        if (gw.fatPct != null) x.fat = gw.fatPct;
        x.src = { ...x.src || {}, weight: "garmin" };
      }
      if (x.resp == null && x.respDay != null) x.resp = x.respDay;
    }
    const pmc = deriveAll(merged, today2);
    writeDirty(merged);
    const allDays = Object.keys(days).sort();
    setDoc("meta/health", clean2({
      v: 8,
      src: "garmin",
      lastSync: Date.now(),
      lastDay: allDays.length ? allDays[allDays.length - 1] : meta.lastDay || today2,
      pmc: pmc || meta.pmc || null,
      bb30: meta.bb30 || bbDone || null,
      ecg: ecgDone || meta.ecg || null,
      slProbe: slProbe || meta.slProbe || null,
      notes: notes.length ? notes.slice(0, 5) : null
    }));
    setStatus({ healthSyncing: false, healthProgress: null });
    return { days: allDays.length };
  } catch (e) {
    setStatus({ healthSyncing: false, healthProgress: null, healthError: explainHealth2(e) });
    throw e;
  }
}
function mergeDays(add) {
  const H = healthDays().map;
  const out = {};
  for (const [d, row] of Object.entries(H)) {
    const { date, ...rest } = row;
    out[d] = { ...rest };
  }
  for (const [d, v] of Object.entries(add)) {
    const cur = out[d] || {};
    const next = { ...cur };
    for (const [k, val] of Object.entries(v)) next[k] = val && typeof val === "object" && !Array.isArray(val) && cur[k] && typeof cur[k] === "object" ? { ...cur[k], ...val } : val;
    next.__dirty = true;
    out[d] = next;
  }
  return out;
}
function levelsTimeline(x) {
  if (!x || typeof x !== "object") return null;
  const lv = Array.isArray(x.sleepLevels) ? x.sleepLevels : null;
  if (!lv || lv.length < 2) return null;
  const dto = x.dailySleepDTO || x;
  const t = (v) => typeof v === "number" ? v : v ? Date.parse(String(v).replace(" ", "T") + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(v)) ? "" : "Z")) : NaN;
  const off = isFinite(t(dto.sleepStartTimestampLocal)) && isFinite(t(dto.sleepStartTimestampGMT)) ? t(dto.sleepStartTimestampLocal) - t(dto.sleepStartTimestampGMT) : 0;
  const ST = { 0: "d", 1: "l", 2: "r", 3: "a" };
  const segs = lv.map((q) => [ST[Math.round(q.activityLevel)], t(q.startGMT), t(q.endGMT)]).filter((q) => q[0] && isFinite(q[1]) && q[2] > q[1]).sort((a, b) => a[1] - b[1]);
  if (segs.length < 2) return null;
  const t0 = segs[0][1];
  const d = new Date(t0 + off);
  return { s0: d.getUTCHours() * 60 + d.getUTCMinutes(), seg: segs.map((q) => [q[0], Math.round((q[1] - t0) / 6e4), Math.round((q[2] - t0) / 6e4)]) };
}
function writeDirty(merged) {
  const byMonth = {};
  for (const d of Object.keys(merged)) if (merged[d].__dirty) (byMonth[d.slice(0, 7)] || (byMonth[d.slice(0, 7)] = {}))[d] = merged[d];
  for (const [ym, add] of Object.entries(byMonth)) {
    const cur = getState().health[ym] && getState().health[ym].days || {};
    const next = { ...cur };
    for (const [d, v] of Object.entries(add)) {
      const { __dirty, ...rest } = v;
      next[d] = rest;
    }
    setDoc("health/" + ym, { days: next });
  }
}
function deriveAll(all, today2) {
  migrateAthletedata(all);
  computeBaselines(all);
  const pmc = computePmc(all, today2);
  for (const d of Object.keys(all)) {
    const x = all[d];
    const R2 = readiness({ map: all }, d);
    const v = R2 && R2.date === d ? R2.score : null, k = R2 && R2.date === d ? R2.level.k : null;
    if ((x.rdy ?? null) !== v || (x.rdyK ?? null) !== k) {
      if (v == null) {
        delete x.rdy;
        delete x.rdyK;
      } else {
        x.rdy = v;
        x.rdyK = k;
      }
      x.__dirty = true;
    }
  }
  return pmc;
}
function migrateAthletedata(all) {
  for (const x of Object.values(all)) {
    if (x.base && !x.baseOwn && !x.adBase) {
      x.adBase = x.base;
      x.__dirty = true;
    }
    if (x.ctl != null && !(x.src && x.src.pmc === "hansport") && !x.adPmc) {
      x.adPmc = { ctl: x.ctl, atl: x.atl, tsb: x.tsb, load: x.load ?? null };
      x.__dirty = true;
    }
  }
}
var BKEYS = { hrv: (r) => r.hrv, rhr: (r) => r.rhr, resp: (r) => r.resp, bb: (r) => r.g ? r.g.bbWake : null };
var dayNo = (s) => Math.round(Date.parse(s + "T12:00:00Z") / 864e5);
function computeBaselines(all) {
  const dates = Object.keys(all).sort();
  if (!dates.length) return;
  const n02 = dayNo(dates[0]), N2 = dayNo(dates[dates.length - 1]) - n02 + 1;
  const vals = {};
  for (const [k, get] of Object.entries(BKEYS)) {
    const a = new Array(N2).fill(null);
    for (const d of dates) {
      const q = get(all[d]);
      if (q != null && isFinite(q)) a[dayNo(d) - n02] = q;
    }
    vals[k] = a;
  }
  const stat = (a, i, n2) => {
    let c = 0, s1 = 0, s2 = 0;
    for (let j = Math.max(0, i - n2); j < i; j++) {
      const q = a[j];
      if (q != null) {
        c++;
        s1 += q;
        s2 += q * q;
      }
    }
    if (c < 10) return null;
    const mu = s1 / c;
    const sd = Math.sqrt(Math.max(0, (s2 - c * mu * mu) / (c - 1)));
    return [r12(mu), r12(sd), c];
  };
  for (const d of dates) {
    const x = all[d], i = dayNo(d) - n02;
    const base = {}, rb = {};
    for (const k of Object.keys(BKEYS)) {
      if (k !== "bb") {
        const b = stat(vals[k], i, 90);
        if (b) base[k] = b;
      }
      const q = stat(vals[k], i, 60);
      if (q) rb[k] = q;
    }
    const nb = Object.keys(base).length ? base : null, nr = Object.keys(rb).length ? rb : null;
    if (JSON.stringify(x.base || null) !== JSON.stringify(nb) || !x.baseOwn) {
      if (nb) x.base = nb;
      else delete x.base;
      x.baseOwn = 1;
      x.__dirty = true;
    }
    if (JSON.stringify(x.rb || null) !== JSON.stringify(nr)) {
      if (nr) x.rb = nr;
      else delete x.rb;
      x.__dirty = true;
    }
  }
}
function activityLoads(acts, all) {
  const z = ((getState().meta.zones || {}).hist || []).slice(-1)[0] || {};
  const rhrs = Object.values(all).map((r) => r.rhr).filter((v) => v != null).sort((a, b) => a - b);
  const rest = z.rest || (rhrs.length ? rhrs[Math.floor(rhrs.length / 2)] : 50);
  const hmax = z.max || Math.max(185, ...acts.map((a) => a.hrMax || 0).filter((v) => v < 230));
  const trimp = (a) => {
    if (a.hrAvg == null || !(a.mov > 300)) return null;
    const f = Math.max(0, Math.min(1, (a.hrAvg - rest) / (hmax - rest)));
    return a.mov / 60 * f * 0.64 * Math.exp(1.92 * f);
  };
  const med = (v) => {
    v.sort((a, b) => a - b);
    return v[Math.floor(v.length / 2)];
  };
  const rT = [], rG = [];
  for (const a of acts) {
    if (a.re > 3) {
      const t = trimp(a);
      if (t > 3) rT.push(a.re / t);
      if (a.load > 3) rG.push(a.re / a.load);
    }
  }
  const kT = rT.length >= 8 ? Math.min(4, Math.max(0.25, med(rT))) : 1, kG = rG.length >= 8 ? Math.min(4, Math.max(0.1, med(rG))) : 1;
  const out = {}, kcal = {};
  let nRe = 0, nHr = 0, nG = 0;
  for (const a of acts) {
    if (a.excluded || !a.date) continue;
    if (a.cal > 0) kcal[a.date] = (kcal[a.date] || 0) + a.cal;
    let l = null;
    if (a.re != null) {
      l = a.re;
      nRe++;
    } else {
      const t = trimp(a);
      if (t != null) {
        l = t * kT;
        nHr++;
      } else if (a.load != null) {
        l = a.load * kG;
        nG++;
      }
    }
    if (l != null) out[a.date] = (out[a.date] || 0) + l;
  }
  return { byDay: out, kcal, kT: Math.round(kT * 100) / 100, kG: Math.round(kG * 100) / 100, nRe, nHr, nG, calib: rT.length, rest, hmax };
}
function computePmc(all, today2) {
  const acts = derived().list.filter((a) => a.src === "strava");
  const L = activityLoads(acts, all);
  const days = Object.keys(L.byDay).sort();
  if (!days.length) return null;
  let d = days[0] < addDays2(today2, -730) ? addDays2(today2, -730) : days[0];
  let ctl = 0, atl = 0;
  const hist = [];
  for (; d <= today2; d = addDays2(d, 1)) {
    const l = L.byDay[d] || 0;
    ctl += (l - ctl) / 42;
    atl += (l - atl) / 7;
    const x = all[d] || (all[d] = {});
    const nv = { ctl: r12(ctl), atl: r12(atl), tsb: r12(ctl - atl), load: r12(l), akcal: Math.round(L.kcal[d] || 0) };
    if (x.ctl !== nv.ctl || x.atl !== nv.atl || x.tsb !== nv.tsb || x.load !== nv.load || x.akcal !== nv.akcal || !(x.src && x.src.pmc === "hansport")) {
      Object.assign(x, nv);
      x.src = { ...x.src || {}, pmc: "hansport" };
      x.__dirty = true;
    }
    hist.push(ctl);
  }
  const c7 = hist.length > 7 ? hist[hist.length - 8] : null;
  const tsb = ctl - atl;
  const form = tsb > 15 ? "fresh" : tsb > 5 ? "rested" : tsb > -10 ? "neutral" : tsb > -30 ? "optimal" : "overreached";
  return clean2({
    ctl: r12(ctl),
    atl: r12(atl),
    tsb: r12(tsb),
    form,
    ramp: c7 != null ? r12(ctl - c7) : null,
    trend: c7 == null ? null : ctl - c7 > 1 ? "rising" : ctl - c7 < -1 ? "falling" : "stable",
    date: today2,
    conf: hist.length >= 42 ? "medium" : "low",
    since: days[0],
    src: "hansport",
    n: clean2({ re: L.nRe, hr: L.nHr, garmin: L.nG }),
    k: L.kT,
    calib: L.calib
  });
}

// src/web/acts.js
var sleep2 = (ms) => new Promise((r) => setTimeout(r, ms));
var TYPE = {
  road_biking: "Ride",
  cycling: "Ride",
  gravel_cycling: "GravelRide",
  cyclocross: "GravelRide",
  recumbent_cycling: "Ride",
  track_cycling: "Ride",
  bmx: "Ride",
  mountain_biking: "MountainBikeRide",
  downhill_biking: "MountainBikeRide",
  enduro_mtb: "MountainBikeRide",
  e_bike_fitness: "EBikeRide",
  e_bike_mountain: "EMountainBikeRide",
  e_mountain_biking: "EMountainBikeRide",
  virtual_ride: "VirtualRide",
  indoor_cycling: "Ride",
  spinning: "Ride",
  running: "Run",
  street_running: "Run",
  treadmill_running: "Run",
  indoor_running: "Run",
  track_running: "Run",
  trail_running: "TrailRun",
  virtual_run: "Run",
  ultra_run: "TrailRun",
  hiking: "Hike",
  mountaineering: "Hike",
  walking: "Walk",
  casual_walking: "Walk",
  speed_walking: "Walk",
  rucking: "Hike",
  backcountry_skiing: "BackcountrySki",
  backcountry_snowboarding: "BackcountrySki",
  skate_skiing_ws: "NordicSki",
  cross_country_skiing_ws: "NordicSki",
  resort_skiing_snowboarding_ws: "Snowboard",
  resort_snowboarding: "Snowboard",
  snowboarding_ws: "Snowboard",
  resort_skiing: "AlpineSki",
  skiing_ws: "AlpineSki",
  strength_training: "WeightTraining",
  fitness_equipment: "Workout",
  hiit: "HighIntensityIntervalTraining",
  cardio: "Workout",
  indoor_cardio: "Workout",
  pilates: "Pilates",
  elliptical: "Elliptical",
  stair_climbing: "StairStepper",
  floor_climbing: "StairStepper",
  yoga: "Yoga",
  lap_swimming: "Swim",
  open_water_swimming: "Swim",
  swimming: "Swim",
  indoor_rowing: "Rowing",
  rowing: "Rowing",
  stand_up_paddleboarding: "StandUpPaddling",
  rock_climbing: "RockClimbing",
  bouldering: "RockClimbing",
  indoor_climbing: "RockClimbing"
};
var INDOOR = /* @__PURE__ */ new Set(["indoor_cycling", "spinning", "treadmill_running", "indoor_running", "indoor_rowing"]);
var r13 = (v) => v == null ? null : Math.round(v * 10) / 10;
var numOr = (v, d = null) => typeof v === "number" && isFinite(v) ? v : d;
function normalizeGarmin(x) {
  const tk = x.activityType && x.activityType.typeKey || "other";
  const start = String(x.startTimeLocal || "").replace(" ", "T").slice(0, 19);
  const z = [1, 2, 3, 4, 5].map((i) => numOr(x["hrTimeInZone_" + i]));
  return {
    id: "gc" + x.activityId,
    gid: String(x.activityId),
    name: x.activityName || "Aktivit\xE4t",
    desc: x.description || "",
    type: TYPE[tk] || "Workout",
    gtype: tk,
    start,
    date: start.slice(0, 10),
    place: x.locationName || "",
    trainer: INDOOR.has(tk),
    commute: false,
    tags: [],
    gear: null,
    dist: numOr(x.distance, 0),
    mov: Math.round(numOr(x.movingDuration) ?? numOr(x.duration, 0)),
    ela: Math.round(numOr(x.elapsedDuration) ?? numOr(x.duration, 0)),
    gain: numOr(x.elevationGain, 0),
    avgSpd: numOr(x.averageSpeed, 0),
    maxSpd: numOr(x.maxSpeed, 0),
    cad: numOr(x.averageBikingCadenceInRevPerMinute) ?? numOr(x.averageRunningCadenceInStepsPerMinute),
    cal: numOr(x.calories),
    re: null,
    kudos: 0,
    ach: 0,
    pr: 0,
    poly: null,
    wx: null,
    ...garminExtras(x),
    hasPoly: !!x.hasPolyline
  };
}
function garminExtras(x) {
  const z = [1, 2, 3, 4, 5].map((i) => numOr(x["hrTimeInZone_" + i]));
  const o = {
    gid: String(x.activityId),
    hrAvg: numOr(x.averageHR),
    hrMax: numOr(x.maxHR),
    wAvg: numOr(x.avgPower),
    np: numOr(x.normPower),
    tss: r13(numOr(x.trainingStressScore)),
    load: r13(numOr(x.activityTrainingLoad)),
    te: r13(numOr(x.aerobicTrainingEffect)),
    teAn: r13(numOr(x.anaerobicTrainingEffect)),
    vo2: numOr(x.vO2MaxValue),
    hrz: z.some((v) => v != null) ? z.map((v) => v == null ? 0 : Math.round(v)) : null
  };
  for (const k of Object.keys(o)) if (o[k] == null) delete o[k];
  return o;
}
var NO_GPS = /* @__PURE__ */ new Set(["WeightTraining", "Workout", "Yoga", "Pilates", "Elliptical", "StairStepper", "Rowing", "HighIntensityIntervalTraining", "VirtualRide"]);
function wantsPoly(a) {
  if (!a || a.id !== "gc" + a.gid || a.poly || a.noGps || a.trainer || NO_GPS.has(a.type)) return false;
  if (a.hasPoly === false && !(a.dist > 0)) return false;
  const n2 = a.polyTry || 0;
  return !n2 || Date.now() - (a.polyAt || 0) > Math.min(7, 2 ** n2) * 36e5;
}
var naive = (s) => {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)/.exec(s || "");
  return m ? Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : NaN;
};
var monthOf = (a) => (a.date || "0000-00").slice(0, 7);
var same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
var addDays3 = (s, n2) => {
  const d = /* @__PURE__ */ new Date(s + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n2);
  return d.toISOString().slice(0, 10);
};
var todayIso = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(/* @__PURE__ */ new Date());
async function listGarmin(from, to, progress) {
  const out = [];
  for (let start = 0, page = 0; page < 80; page++, start += 100) {
    const q = { start, limit: 100, sortOrder: "asc" };
    if (from) q.startDate = from;
    if (to) q.endDate = to;
    const r = await garmin("/activitylist-service/activities/search/activities", q);
    const items = Array.isArray(r) ? r : [];
    out.push(...items);
    progress("Aktivit\xE4ten laden", out.length, null);
    if (items.length < 100) break;
  }
  return out;
}
async function syncActivities(full, progress, { fit: fit2 = true } = {}) {
  const st2 = getState();
  const gmeta = st2.meta.garmin || {};
  const all = [];
  for (const ch of Object.values(st2.acts)) for (const a of ch.items || []) all.push(a);
  let latestG = null;
  for (const a of all) if (a.gid && (!latestG || a.start > latestG)) latestG = a.start;
  const first = full || !gmeta.linkedAt;
  const from = first ? null : addDays3((latestG || gmeta.last || todayIso()).slice(0, 10), -4);
  const raw = await listGarmin(from, null, progress);
  const byStart = all.filter((a) => !a.gid || a.id === "gc" + a.gid).map((a) => ({ a, t: naive(a.start) })).filter((x) => isFinite(x.t)).sort((p, q) => p.t - q.t);
  const byGid = new Map(all.filter((a) => a.gid).map((a) => [a.gid, a]));
  const changes = /* @__PURE__ */ new Map();
  const touched = /* @__PURE__ */ new Set();
  let added = 0, updated = 0, linked = 0;
  const needPoly = [];
  for (const x of raw) {
    if (!x || x.activityId == null) continue;
    const g = normalizeGarmin(x);
    const known = byGid.get(g.gid);
    if (known && known.id !== g.id) {
      const next = { ...known, ...garminExtras(x) };
      if (!same(next, known)) {
        changes.set(known.id, next);
        touched.add(monthOf(known));
        updated++;
      }
      continue;
    }
    if (known) {
      const next = { ...g, poly: known.poly || null, seen: known.seen || Date.now() };
      for (const k of ["noGps", "polyTry", "polyAt"]) if (known[k] != null) next[k] = known[k];
      if (!same(next, known)) {
        changes.set(g.id, next);
        touched.add(monthOf(g));
        updated++;
      }
      if (wantsPoly(next)) needPoly.push(g.id);
      continue;
    }
    const t = naive(g.start);
    let match = null, best = 1e9;
    for (const c of byStart) {
      if (c.a.gid) continue;
      const dt = Math.abs(c.t - t);
      if (dt > 18e4 || dt >= best) continue;
      const dd = Math.max(c.a.dist || 0, g.dist || 0);
      if (dd > 500 && Math.abs((c.a.dist || 0) - (g.dist || 0)) / dd > 0.2) continue;
      match = c.a;
      best = dt;
    }
    if (match) {
      const next = { ...match, ...garminExtras(x) };
      match.gid = g.gid;
      changes.set(match.id, next);
      touched.add(monthOf(match));
      linked++;
      continue;
    }
    const item = { ...g, seen: Date.now() };
    changes.set(item.id, item);
    touched.add(monthOf(item));
    added++;
    byGid.set(g.gid, item);
    if (wantsPoly(item)) needPoly.push(item.id);
  }
  writeMonths(changes, touched);
  needPoly.sort((p, q) => {
    const a = findAct(p), b = findAct(q);
    return a && b && a.start < b.start ? 1 : -1;
  });
  if (fit2) await fillFromFit(needPoly, progress, 25);
  patchDoc("meta/garmin", { linkedAt: gmeta.linkedAt || Date.now(), last: todayIso(), n: (gmeta.n || 0) + added });
  return { fetched: raw.length, added, updated, linked };
}
function writeMonths(changes, touched) {
  if (!changes.size) return;
  const st2 = getState();
  const months = new Set(touched);
  for (const m of months) {
    const old = st2.acts[m] && st2.acts[m].items || [];
    const map = new Map(old.map((a) => [a.id, a]));
    for (const [id, a] of changes) if (monthOf(a) === m) map.set(id, a);
    const items = [...map.values()].sort((a, b) => a.start < b.start ? -1 : 1);
    if (!same(items, old)) setDoc("acts/" + m, { items });
  }
}
function findAct(id) {
  for (const ch of Object.values(getState().acts)) for (const a of ch.items || []) if (a.id === id) return a;
  return null;
}
function perfFromSummary(a, s) {
  const laps = s && s.laps || [];
  return {
    hasHr: a.hrAvg != null,
    hasW: a.wAvg != null,
    avgHr: a.hrAvg ?? null,
    maxHr: a.hrMax ?? null,
    avgW: a.wAvg ?? null,
    cad: a.cad ?? null,
    rpe: null,
    seg: [],
    best: [],
    laps: laps.length,
    lapList: laps.slice(0, 200),
    src: "garmin",
    at: Date.now()
  };
}
var fitPauseUntil = 0;
var fitPaused = () => fitPauseUntil > Date.now();
async function fillFromFit(ids, progress, max = 40) {
  if (fitPaused()) return;
  const list = ids.slice(0, max);
  const changes = /* @__PURE__ */ new Map(), touched = /* @__PURE__ */ new Set();
  let n2 = 0;
  for (const id of list) {
    const a = findAct(id);
    if (!a || !a.gid) continue;
    progress("Strecken laden", ++n2, list.length);
    try {
      const s = await fit(a.gid, "summary");
      const next = { ...a, poly: s.poly || null };
      delete next.polyTried;
      delete next.polyTry;
      delete next.polyAt;
      if (!s.poly) next.noGps = true;
      changes.set(id, next);
      touched.add(monthOf(a));
      if (!getState().perf[id]) setDoc("perf/" + id, perfFromSummary(a, s));
      if (s.sets && s.sets.length && !getState().strength[id]) setDoc("strength/" + id, { sets: s.sets, src: "garmin", at: Date.now() });
    } catch (e) {
      if (e && (e.code === "unauthorized" || e.code === "garmin_not_configured" || e.code === "garmin_key_invalid")) break;
      if (e && (e.code === "garmin_rate_limited" || e.status === 429)) {
        fitPauseUntil = Date.now() + Math.max(60, e.retry || 0) * 1e3;
        break;
      }
      changes.set(id, { ...a, polyTry: (a.polyTry || 0) + 1, polyAt: Date.now() });
      touched.add(monthOf(a));
    }
    await sleep2(700);
  }
  writeMonths(changes, touched);
}
async function syncZones() {
  const prev = getState().meta.zones || { hist: [] };
  if (prev.gAt && Date.now() - prev.gAt < 7 * 864e5) return;
  const r = await garmin("/biometric-service/heartRateZones/v2");
  const arr2 = Array.isArray(r) ? r : [];
  const z = arr2.find((x) => x && /cycl/i.test(x.sport || "")) || arr2.find((x) => x && /default/i.test(x.sport || "")) || arr2[0];
  if (!z || z.zone2Floor == null) {
    patchDoc("meta/zones", { ...prev, gAt: Date.now() });
    return;
  }
  const hr = [z.zone2Floor, z.zone3Floor, z.zone4Floor, z.zone5Floor].map((v) => Math.round(v));
  const hist = (prev.hist || []).slice();
  const last = hist[hist.length - 1];
  if (!last || JSON.stringify(last.hr) !== JSON.stringify(hr)) {
    hist.push({ from: todayIso(), hr, power: last ? last.power : null, ftp: last ? last.ftp : null, ftpEst: last ? last.ftpEst : false, hrSrc: "garmin", pwSrc: last ? last.pwSrc : "", src: "garmin", max: z.maxHeartRateUsed || null, rest: z.restingHeartRateUsed || null });
    if (hist.length === 1) hist[0].from = "2000-01-01";
  }
  setDoc("meta/zones", { ...prev, hist, at: prev.at || Date.now(), gAt: Date.now() });
}

// src/core/entry.js
var readinessFor = (H, date) => readiness(H, date);
var recommendationFor = (R2, H, date, plan) => recommendation(R2, H, date, plan);
var busy = null;
async function runCoreSync({ dbo, transport: transport2 }) {
  while (busy) await busy.catch(() => {
  });
  let release;
  busy = new Promise((r) => {
    release = r;
  });
  try {
    hydrate(dbo);
    setTransport(transport2);
    const S = getState();
    const settings = S.settings.main || null;
    S.settings = { ...S.settings, main: { ...settings || {}, sources: { ...settings && settings.sources || {}, athletedata: false } } };
    await syncActivities(false, () => {
    }, { fit: false });
    try {
      await syncZones();
    } catch (e) {
    }
    await syncHealth2({});
    const ops = takeOps().filter((o) => o.path !== "settings/main");
    return { ops, health: healthDays(), plan: S.meta && S.meta["coach-plan"] || null, settings };
  } finally {
    setTransport(null);
    busy = null;
    release();
  }
}
export {
  LEVELS,
  readinessFor,
  recommendationFor,
  runCoreSync
};
