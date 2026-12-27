// 純邏輯：里程、保養狀態、停車判斷。不碰畫面，方便測試。
export const DEFAULT_ITEMS = [
  { id: 'oil',   name: '機油',       km: 1000,  months: 3 },
  { id: 'gear',  name: '齒輪油',     km: 5000,  months: 12 },
  { id: 'air',   name: '空氣濾清器', km: 5000,  months: null },
  { id: 'plug',  name: '火星塞',     km: 10000, months: null },
  { id: 'belt',  name: '傳動皮帶',   km: 20000, months: null },
  { id: 'brake', name: '煞車油',     km: null,  months: 12 },
];

/* ---------- 日期 ---------- */
const pad = n => String(n).padStart(2, '0');
export const ymd = d => { d = new Date(d); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
export const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
export function addMonths(s, n) {
  const d = parse(s), day = d.getDate();
  d.setDate(1); d.setMonth(d.getMonth() + n);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return ymd(d);
}

/* ---------- 資料 ---------- */
export function initialState(odo, now = Date.now()) {
  const today = ymd(now);
  return {
    v: 1,
    readings: [{ t: now, odo }],
    items: DEFAULT_ITEMS.map(i => {
      const on = i.id === 'oil' || i.id === 'gear';
      return { ...i, lastKm: on ? odo : null, lastDate: on ? today : null };
    }),
    records: [], trips: [], tracker: null, lastBackup: null,
  };
}

const num = x => typeof x === 'number' && Number.isFinite(x) && x >= 0;
const numOrNull = x => x === null || num(x);
const dateOk = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
export function isValidState(s) {
  return !!s && s.v === 1
    && Array.isArray(s.readings) && s.readings.length > 0 && s.readings.every(r => num(r?.t) && num(r.odo))
    && Array.isArray(s.items) && s.items.length > 0 && s.items.every(i =>
      typeof i?.id === 'string' && typeof i.name === 'string' && numOrNull(i.km) && numOrNull(i.months)
      && (i.km || i.months) && numOrNull(i.lastKm) && (i.lastDate === null || dateOk(i.lastDate)))
    && Array.isArray(s.records) && s.records.every(r => typeof r?.id === 'string' && typeof r.name === 'string'
      && dateOk(r.date) && num(r.odo) && numOrNull(r.cost) && typeof r.note === 'string')
    && Array.isArray(s.trips) && s.trips.every(t => typeof t?.id === 'string' && num(t.start) && num(t.end) && num(t.km) && num(t.gapKm))
    && (s.asks === undefined || (Array.isArray(s.asks) && s.asks.every(a => typeof a?.id === 'string' && num(a.start) && num(a.end) && num(a.km))));
}

/* ---------- 車庫：多部機車 ---------- */
export const cleanPlate = s => s.normalize('NFKC').toUpperCase().replace(/\s+/g, '');
export const plateOk = s => /^[A-Z0-9-]{2,10}$/.test(s);
export const newGarage = bike => ({ v: 2, current: bike.id, bikes: [bike] });
export const currentBike = g => g?.bikes.find(b => b.id === g.current) ?? null;
// 讀取存檔或備份；第一版只有一部車、沒有車號，自動轉成新格式。不能用就回傳 null。
export function toGarage(x) {
  if (x?.v === 1 && isValidState(x)) return newGarage({ ...x, id: 'first', plate: '' });
  return x?.v === 2 && Array.isArray(x.bikes) && x.bikes.every(b => isValidState(b) && typeof b.id === 'string' && typeof b.plate === 'string')
    && new Set(x.bikes.map(b => b.id)).size === x.bikes.length && currentBike(x) ? x : null;
}
// 自動計算、最後位置和待確認的移動屬於手機，換車時跟著走。
export function switchBike(g, id) {
  const a = currentBike(g), b = g.bikes.find(x => x.id === id);
  if (!b || a === b) return;
  Object.assign(b, { auto: a.auto ?? false, tracker: a.tracker, asks: openAsks(a), lastBackup: a.lastBackup ?? null });
  Object.assign(a, { auto: false, tracker: null, asks: [] });
  g.current = id;
}

export function newerThan(a, b) {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

// 待確認的移動；之後輸入過儀表讀數，里程已包含在內，就不用再問。
export const openAsks = s => (s.asks ?? []).filter(a => a.start >= s.readings.at(-1).t);

// 儀表實際讀數是基準，之後的 GPS 行程往上加。
export function currentOdo(s) {
  const r = s.readings.at(-1);
  const gps = s.trips.filter(t => t.end > r.t).reduce((a, t) => a + t.km, 0);
  return { odo: Math.round(r.odo + gps), gps, reading: r };
}

// 近 60 天的平均日里程；資料不到 3 天就不猜。
export function dailyKm(s, now = Date.now()) {
  const first = s.readings.find(r => r.t >= now - 60 * 864e5) ?? s.readings.at(-1);
  const days = (now - first.t) / 864e5;
  const km = currentOdo(s).odo - first.odo;
  return days >= 3 && km > 0 ? km / days : null;
}

export function itemStatus(item, odo, today, perDay = null) {
  if ((item.km && item.lastKm == null) || (item.months && !item.lastDate)) return { level: 'unset' };
  const kmLeft = item.km ? item.lastKm + item.km - odo : null;
  const timeDate = item.months ? addMonths(item.lastDate, item.months) : null;
  const daysLeft = timeDate ? daysBetween(today, timeDate) : null;
  const kmDate = kmLeft != null && perDay ? addDays(today, Math.max(0, Math.min(3650, Math.floor(kmLeft / perDay)))) : null;
  const dates = [timeDate, kmDate].filter(Boolean).sort();
  const usedKm = item.km ? 1 - kmLeft / item.km : 0;
  const usedTime = timeDate ? 1 - daysLeft / Math.max(1, daysBetween(item.lastDate, timeDate)) : 0;
  let level = 'green';
  if ((kmLeft != null && kmLeft <= 0) || (daysLeft != null && daysLeft <= 0)) level = 'red';
  else if ((kmLeft != null && kmLeft <= item.km * 0.2) || (daysLeft != null && daysLeft <= 14)) level = 'yellow';
  return { level, kmLeft, daysLeft, timeDate, kmDate, dueDate: dates[0] ?? null, used: Math.max(0, Math.min(1, Math.max(usedKm, usedTime))) };
}

/* ---------- GPS 行程與停車判斷 ---------- */
export const GPS = {
  maxAcc: 50,           // 公尺；定位誤差更大就不用
  rideSpeed: 12 / 3.6,  // 高於此速度才算騎車（走路約 4–6 km/h）
  fastFixes: 3,         // 連續幾次高速才確認在騎車
  parkMs: 3 * 60e3,     // 低速持續這麼久＝停車
  stopMs: 10 * 60e3,    // 停車後再等這麼久沒騎就關 GPS
  gapMs: 30e3,          // 定位中斷門檻
  gapMin: 200,          // 中斷前後移動小於此距離視為沒騎
  gapMax: 3 * 3600e3,   // 中斷太久就不補
  askMin: 500,          // 自動模式：App 沒開時移動超過此距離，先問是不是騎車
  detour: 1.3,          // 直線換算道路距離的粗略倍率
  maxSpeed: 150 / 3.6,
};

export function distance(a, b) {
  const R = 6371000, r = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * r / 2) ** 2
    + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export const newTracker = t => ({
  phase: 'waiting', created: t, start: null, m: 0, gapM: 0, pending: 0,
  fast: 0, slowSince: null, parkedAt: null, last: null, anchor: null, win: [],
});

// 自動模式一直待命：重新等下一趟，但記住最後位置。
export const rearm = (k, t) => ({ ...newTracker(t), auto: true, last: k?.last ?? null, anchor: k?.last ?? null, win: k?.last ? [k.last] : [] });

const clearLeg = k => Object.assign(k, { start: null, m: 0, gapM: 0, pending: 0, fast: 0, slowSince: null });

function closeTrip(k, end) {
  const trip = k.m >= 100 ? { start: k.start, end, km: k.m / 1000, gapKm: k.gapM / 1000 } : null;
  clearLeg(k); k.phase = 'parked'; k.parkedAt = end;
  return trip;
}

// 手動結算：未確認的低速距離（多半是走路）不計。
export const finishTracker = (k, t) => k.phase === 'riding' ? closeTrip(k, k.slowSince ?? t) : null;

// 餵入一筆定位 {t, lat, lon, acc, speed}；回傳 {trip?, ask?, stop?}。
export function feed(k, f) {
  const out = {};
  if (!(f.acc <= GPS.maxAcc)) return out;
  if (!k.last) { k.last = k.anchor = f; k.win = [f]; return out; }
  const dt = f.t - k.last.t;
  if (dt <= 0) return out;

  if (dt > GPS.gapMs) {                       // App 被暫停或收訊中斷
    const d = distance(k.last, f), since = k.slowSince ?? k.last.t, from = k.last.t, v = d / (dt / 1000);
    const sure = !k.auto || (k.phase === 'riding' && v >= 8 / 3.6);   // 自動模式只補「騎到一半中斷」
    k.last = k.anchor = f; k.win = [f]; k.fast = 0;
    if (k.auto && (dt > GPS.gapMax || (!sure && d >= GPS.askMin))) {
      if (k.phase === 'riding') out.trip = closeTrip(k, since) ?? undefined;
      clearLeg(k); k.phase = 'waiting'; k.parkedAt = null;
      if (d >= GPS.askMin && v <= GPS.maxSpeed) out.ask = { start: from, end: f.t, km: d * GPS.detour / 1000 };
      return out;
    }
    if (dt > GPS.gapMax) {
      if (k.phase === 'riding') out.trip = closeTrip(k, since) ?? undefined;
      out.stop = true; return out;
    }
    const moved = sure && d >= GPS.gapMin && v <= GPS.maxSpeed && (k.phase !== 'parked' || v >= 8 / 3.6);
    if (moved) {
      if (k.phase !== 'riding') { clearLeg(k); k.start = f.t - dt; k.phase = 'riding'; }
      const add = d * GPS.detour;
      k.m += k.pending + add; k.gapM += add; k.pending = 0; k.slowSince = f.t;
      return out;
    }
    if (k.phase === 'riding') {
      k.slowSince = since;
      if (f.t - since >= GPS.parkMs) out.trip = closeTrip(k, since) ?? undefined;
    }
    if (k.phase === 'parked' && f.t - k.parkedAt >= GPS.stopMs) out.stop = true;
    return out;
  }

  if (distance(k.last, f) / (dt / 1000) > GPS.maxSpeed) return out;   // 定位跳點
  k.last = f;

  // 速度：優先用手機回報值，沒有就看約 8 秒的位移
  k.win.push(f);
  while (k.win.length > 2 && f.t - k.win[1].t >= 8000) k.win.shift();
  let v = f.speed;
  if (v == null || !Number.isFinite(v) || v < 0) {
    const w = k.win[0], span = (f.t - w.t) / 1000, d = distance(w, f);
    v = span >= 5 && d > Math.max(f.acc, w.acc) ? d / span : 0;
  }
  const isFast = v >= GPS.rideSpeed;

  // 位移要超過定位誤差才累計，避免原地飄移灌里程
  let step = 0;
  const d = distance(k.anchor, f);
  if (d >= Math.max(10, f.acc * 0.7)) { step = d; k.anchor = f; }

  if (k.phase === 'riding') {
    k.pending += step;
    k.fast = isFast ? k.fast + 1 : 0;
    if (!isFast && k.slowSince == null) k.slowSince = f.t;
    if (k.slowSince == null || k.fast >= GPS.fastFixes) {   // 還在騎（含塞車後恢復）
      k.m += k.pending; k.pending = 0; k.slowSince = null;
    } else if (f.t - k.slowSince >= GPS.parkMs) {
      out.trip = closeTrip(k, k.slowSince) ?? undefined;
    }
  } else {
    if (isFast) {
      if (k.fast === 0) { k.start = f.t; k.pending = 0; }
      k.fast++; k.pending += step;
      if (k.fast >= GPS.fastFixes) { k.phase = 'riding'; k.m = k.pending; k.pending = 0; k.gapM = 0; k.slowSince = null; }
    } else { k.fast = 0; k.pending = 0; }
    if (k.phase === 'parked' && f.t - k.parkedAt >= GPS.stopMs) out.stop = true;
  }
  return out;
}

/* ---------- 行事曆 ---------- */
export function makeIcs(item, date, now = Date.now()) {
  const c = s => s.replaceAll('-', '');
  const stamp = new Date(now).toISOString().replace(/[-:]|\.\d{3}/g, '');
  const text = s => s.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//moto-care//ZH', 'BEGIN:VEVENT',
    `UID:${item.id}-${c(date)}-${now}@moto-care`, `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${c(date)}`, `DTEND;VALUE=DATE:${c(addDays(date, 1))}`,
    `SUMMARY:機車保養：${text(item.name)}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:PT9H',
    `DESCRIPTION:該更換${text(item.name)}了`, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
}
