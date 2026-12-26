import * as C from './core.js';

const KEY = 'moto-care', $ = s => document.querySelector(s);
const view = $('#view'), sheet = $('#sheet'), ride = $('#ride'), toastEl = $('#toast');
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const fmt = n => Math.round(n).toLocaleString('en-US');
const dateText = s => s.replaceAll('-', '/');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const today = () => C.ymd(Date.now());

let state = load(), tab = 'home', logTab = 'service';

function load() {
  const raw = localStorage.getItem(KEY);
  if (raw) {
    try { const s = JSON.parse(raw); if (C.isValidState(s)) return s; } catch { /* 下面會保留原始內容 */ }
    localStorage.setItem(KEY + '-broken', raw);
  }
  return null;   // 還沒設定，先請使用者輸入里程
}
function save() {
  try { if (state) localStorage.setItem(KEY, JSON.stringify(state)); else localStorage.removeItem(KEY); return true; }
  catch { toast('儲存失敗，請先到設定匯出備份'); return false; }
}
function change(fn, message) {
  const before = JSON.stringify(state);
  fn(); const ok = save(); render();
  if (ok && message) toast(message, () => { state = JSON.parse(before); save(); render(); });
}

let toastTimer;
function toast(msg, undo) {
  clearTimeout(toastTimer);
  toastEl.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button>復原</button>' : ''}`;
  if (undo) toastEl.querySelector('button').onclick = () => { toastEl.hidePopover(); undo(); };
  if (toastEl.matches(':popover-open')) toastEl.hidePopover();
  toastEl.showPopover();
  toastTimer = setTimeout(() => toastEl.hidePopover(), undo ? 8000 : 5000);
}

/* ---------- 七段數字 ---------- */
const SEG = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgedc', 'abc', 'abcdefg', 'abcdfg'];
const PATH = { a: 'M7 3H29L25 8H11Z', b: 'M31 5V29L26 26V10Z', c: 'M31 33V57L26 52V36Z', d: 'M7 59H29L25 54H11Z', e: 'M5 33V57L10 52V36Z', f: 'M5 5V29L10 26V10Z', g: 'M8 31L11 28H25L28 31L25 34H11Z' };
function lcd(n) {
  const s = String(n).padStart(5, '0');
  return `<svg viewBox="0 0 ${s.length * 38} 62" role="img" aria-label="${fmt(n)} 公里" fill="currentColor">${[...s].map((c, i) =>
    `<g transform="translate(${i * 38})">${Object.entries(PATH).map(([k, d]) => `<path d="${d}"${SEG[c].includes(k) ? '' : ' class="off"'}/>`).join('')}</g>`).join('')}</svg>`;
}

/* ---------- 畫面 ---------- */
const LABEL = { green: '良好', yellow: '快到了', red: '該換了', unset: '未設定' };
const lamp = l => `<span class="lamp ${l}" aria-hidden="true"><i></i><i></i><i></i></span>`;
const statusOf = i => C.itemStatus(i, C.currentOdo(state).odo, today(), C.dailyKm(state));
const kmText = k => k > 0 ? `還可騎 ${fmt(k)} km` : k === 0 ? '里程已到' : `已超過 ${fmt(-k)} km`;
const intervalText = i => [i.km && `${fmt(i.km)} km`, i.months && `${i.months} 個月`].filter(Boolean).join('或 ').replace('km或', 'km 或');

function render() {
  $('nav').hidden = !state;
  if (!state) return setupView();
  view.innerHTML = { home: homeView, log: logView, set: setView }[tab]();
  document.querySelectorAll('nav button').forEach(b => b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
}

function setupView() {
  view.innerHTML = `<h1>機車保養</h1><p class="dim">先輸入儀表上的里程。機油和齒輪油會從現在起算，其他項目之後再設定。</p>
    <form novalidate><label>目前里程（km）<input class="big" name="odo" inputmode="numeric" autocomplete="off" maxlength="7"></label>
    <p class="err" role="alert"></p><button class="primary">開始使用</button><button type="button" data-act="import">匯入備份</button></form>
    <input id="file" type="file" accept=".json,application/json" hidden>`;
  const form = view.querySelector('form');
  form.onsubmit = e => {
    e.preventDefault(); const v = int(form.elements.odo.value);
    if (v == null) { form.querySelector('.err').textContent = '請輸入整數里程。'; return; }
    state = C.initialState(v); save(); render(); scrollTo(0, 0);
  };
}

function homeView() {
  const { odo, gps, reading } = C.currentOdo(state), rank = { red: 0, yellow: 1, green: 2, unset: 3 };
  const items = state.items.map(i => ({ i, s: statusOf(i) })).sort((a, b) => rank[a.s.level] - rank[b.s.level]);
  return `<h1>機車保養</h1>
  <section class="dash" aria-label="目前里程">
    <div class="lcd">${lcd(odo)}<b>km</b></div>
    <p>${dateText(C.ymd(reading.t))} 儀表讀數 ${fmt(reading.odo)}${gps ? `，加上 GPS 推估 ${gps.toFixed(1)} km` : ''}</p>
    <div class="row"><button class="primary" data-act="ride">開始騎車</button><button data-act="odo">更新里程</button></div>
  </section>
  <h2>保養項目</h2>
  <ul class="items">${items.map(({ i, s }) => {
    const sub = s.level === 'unset' ? '不知道上次何時更換' :
      [s.kmLeft != null && kmText(s.kmLeft), s.dueDate && (s.level === 'red' ? s.daysLeft != null && s.daysLeft <= 0 && `${dateText(s.timeDate)} 到期` : `${s.dueDate === s.timeDate ? '最晚' : '預估'} ${dateText(s.dueDate)}`)]
        .filter(Boolean).map(x => `<span class="sub">${x}</span>`).join('');
    return `<li class="item">${lamp(s.level)}
      <button class="open" data-act="item" data-id="${esc(i.id)}"><span class="name">${esc(i.name)} <span class="tag ${s.level}">${LABEL[s.level]}</span></span>${s.level === 'unset' ? `<span class="sub">${sub}</span>` : sub}</button>
      ${s.level === 'unset' ? `<button data-act="base" data-id="${esc(i.id)}" aria-label="設定${esc(i.name)}">設定</button>` : `<button data-act="done" data-id="${esc(i.id)}" aria-label="${esc(i.name)}已更換" ${s.level === 'red' ? 'class="primary"' : ''}>已更換</button>`}</li>`;
  }).join('')}</ul>`;
}

function logView() {
  const seg = `<h1>紀錄</h1><div class="seg"><button data-act="logtab" data-id="service" aria-pressed="${logTab === 'service'}">保養</button><button data-act="logtab" data-id="trip" aria-pressed="${logTab === 'trip'}">GPS 行程</button></div>`;
  if (logTab === 'trip') {
    const list = [...state.trips].reverse();
    return seg + (list.length ? `<ul class="log">${list.map(t => `<li><div><b>${t.km.toFixed(1)} km</b><br><span class="dim small">${tripTime(t)}${t.gapKm > 0 ? `<br>其中 ${t.gapKm.toFixed(1)} km 是定位中斷時的推估` : ''}</span></div><button data-act="deltrip" data-id="${esc(t.id)}" aria-label="刪除 ${tripTime(t)} 的行程">刪除</button></li>`).join('')}</ul>`
      : '<div class="empty"><b>還沒有行程</b>出發前在首頁按「開始騎車」，停車後會自動記在這裡。</div>');
  }
  const list = [...state.records].sort((a, b) => b.date.localeCompare(a.date) || b.odo - a.odo);
  if (!list.length) return seg + '<div class="empty"><b>還沒有保養紀錄</b>換好後在首頁按「已更換」，就會記在這裡。</div>';
  const years = Map.groupBy ? Map.groupBy(list, r => r.date.slice(0, 4)) : list.reduce((m, r) => m.set(r.date.slice(0, 4), [...(m.get(r.date.slice(0, 4)) ?? []), r]), new Map());
  return seg + [...years].map(([y, rs]) => { const cost = rs.reduce((a, r) => a + (r.cost ?? 0), 0);
    return `<h2>${y} 年${cost ? `<span class="dim small">　共 ${fmt(cost)} 元</span>` : ''}</h2><ul class="log">${rs.map(r => `<li><div><b>${esc(r.name)}</b><br><span class="dim small">${dateText(r.date)}　${fmt(r.odo)} km${r.cost != null ? `　${fmt(r.cost)} 元` : ''}${r.note ? `<br>${esc(r.note)}` : ''}</span></div><button data-act="delrec" data-id="${esc(r.id)}" aria-label="刪除 ${dateText(r.date)} ${esc(r.name)}紀錄">刪除</button></li>`).join('')}</ul>`; }).join('');
}
const hm = t => new Date(t).toTimeString().slice(0, 5);
const tripTime = t => `${dateText(C.ymd(t.start))} ${hm(t.start)}–${hm(t.end)}`;

function setView() {
  return `<h1>設定</h1>
  <h2>保養間隔</h2><ul class="log">${state.items.map(i => `<li><div><b>${esc(i.name)}</b><br><span class="dim small">每 ${intervalText(i)}</span></div><button data-act="edit" data-id="${esc(i.id)}" aria-label="修改${esc(i.name)}間隔">修改</button></li>`).join('')}</ul>
  <p class="dim small" style="margin-top:8px">這些是常見預設值，請依車主手冊調整。</p>
  <h2>備份</h2><p class="dim" style="margin-bottom:12px">資料只存在這支手機。清除瀏覽器資料或移除 App 會一併刪除，請定期匯出。${state.lastBackup ? `上次匯出：${dateText(state.lastBackup)}。` : '目前還沒有匯出過。'}</p>
  <div class="row"><button data-act="export">匯出備份</button><button data-act="import">匯入備份</button></div><input id="file" type="file" accept=".json,application/json" hidden>
  <h2>GPS 怎麼算里程</h2><div class="stack dim">
    <p>GPS 不需要網路。出發前按「開始騎車」，低速移動滿 3 分鐘就當作停車，自動結算，走路不計。</p>
    <p>騎車時要讓這個畫面保持開啟。螢幕鎖住或切到別的 App，定位會暫停；重新打開後，會用前後兩點的直線距離乘 1.3 推估。</p>
    <p>推估會有誤差，加油時順手更新一次儀表里程，就會校正回來。</p></div>`;
}

/* ---------- 底部表單 ---------- */
function openSheet(html, onSubmit) {
  sheet.innerHTML = html;
  const form = sheet.querySelector('form');
  if (form) { form.noValidate = true; form.onsubmit = e => { e.preventDefault(); const err = onSubmit(form.elements, form); form.querySelector('.err').textContent = err ?? ''; if (!err) sheet.close(); }; }
  if (!sheet.open) sheet.showModal();
}
const buttons = ok => `<p class="err" role="alert"></p><div class="row"><button type="button" data-act="close">取消</button><button class="primary">${ok}</button></div>`;
const int = s => /^\d{1,7}$/.test(s.trim()) ? Number(s) : null;
const findItem = id => state.items.find(i => i.id === id);

function odoSheet() {
  const cur = C.currentOdo(state); let confirmed = null;
  openSheet(`<h2 id="sheet-title">更新里程</h2><p class="dim">照儀表上的數字輸入。</p>
    <form><label>目前里程（km）<input class="big" name="odo" inputmode="numeric" autocomplete="off" maxlength="7" value="${cur.odo}"></label>${buttons('儲存')}</form>`, el => {
    const v = int(el.odo.value);
    if (v == null) return '請輸入整數里程。';
    if (confirmed !== v) {
      if (v < cur.reading.odo) { confirmed = v; return `比上次的 ${fmt(cur.reading.odo)} km 少。如果是上次輸入錯，再按一次儲存就會改用這次的數字。`; }
      if (v > cur.odo + 2000) { confirmed = v; return `比目前多了 ${fmt(v - cur.odo)} km。確定沒打錯，再按一次儲存。`; }
    }
    change(() => { state.readings = state.readings.filter(r => r.odo <= v); state.readings.push({ t: Date.now(), odo: v }); }, `里程已更新為 ${fmt(v)} km`);
  });
  sheet.querySelector('input').select();
}

function doneSheet(id, baseOnly) {
  const i = findItem(id), cur = C.currentOdo(state);
  openSheet(`<h2 id="sheet-title">${esc(i.name)}${baseOnly ? '上次更換' : '已更換'}</h2>
    <p class="dim">${baseOnly ? '填上次更換的里程和日期。不記得的話，直接儲存就從現在起算，但實際上可能已經該換了。' : '儲存後會從這次重新起算。'}</p>
    <form><label>更換時里程（km）<input name="odo" inputmode="numeric" autocomplete="off" maxlength="7" value="${cur.odo}"></label>
    <label>日期<input name="date" type="date" max="${today()}" value="${today()}"></label>
    ${baseOnly ? '' : `<label>費用（元，可不填）<input name="cost" inputmode="numeric" autocomplete="off" maxlength="7"></label><label>備註（可不填）<input name="note" maxlength="200" placeholder="例如機油型號、車行"></label>`}
    ${buttons('儲存')}</form>`, el => {
    const odo = int(el.odo.value), date = el.date.value;
    if (odo == null) return '請輸入整數里程。';
    if (!date || date > today()) return '請選今天或更早的日期。';
    if (odo > cur.odo + 2000) return `比目前里程多了 ${fmt(odo - cur.odo)} km。如果沒打錯，請先更新里程。`;
    if (odo > cur.odo && date < today()) return '過去的更換里程不能比目前里程多，請先更新里程。';
    const cost = baseOnly || !el.cost.value.trim() ? null : int(el.cost.value);
    if (!baseOnly && el.cost.value.trim() && cost == null) return '費用請輸入整數。';
    change(() => {
      if (!baseOnly) state.records.push({ id: uid(), itemId: i.id, name: i.name, date, odo, cost, note: el.note.value.trim(), prev: { lastKm: i.lastKm, lastDate: i.lastDate } });
      // 補登較舊的紀錄時，不蓋掉較新的起算點
      if (baseOnly || !i.lastDate || date > i.lastDate || (date === i.lastDate && odo >= (i.lastKm ?? 0))) { i.lastKm = odo; i.lastDate = date; }
      if (odo > cur.odo) state.readings.push({ t: Date.now(), odo });
    }, baseOnly ? `${i.name}已設定` : `已記錄更換${i.name}`);
  });
}

function editSheet(id) {
  const i = findItem(id);
  openSheet(`<h2 id="sheet-title">${esc(i.name)}保養間隔</h2><p class="dim">兩個都填時，先到的先提醒。不用的留空。</p>
    <form><label>每幾公里<input name="km" inputmode="numeric" autocomplete="off" maxlength="6" value="${i.km ?? ''}"></label>
    <label>每幾個月<input name="months" inputmode="numeric" autocomplete="off" maxlength="3" value="${i.months ?? ''}"></label>${buttons('儲存')}</form>`, el => {
    const val = x => x.value.trim() ? int(x.value) : null, km = val(el.km), months = val(el.months);
    if ((el.km.value.trim() && !km) || (el.months.value.trim() && !months)) return '請輸入大於 0 的整數。';
    if (!km && !months) return '公里和月份至少要填一個。';
    if (months > 120) return '月份最多 120。';
    change(() => Object.assign(i, { km, months }), `${i.name}間隔已更新`);
  });
}

function itemSheet(id) {
  const i = findItem(id), s = statusOf(i), row = (a, b) => `<dt>${a}</dt><dd>${b}</dd>`;
  openSheet(`<h2 id="sheet-title">${esc(i.name)} <span class="${s.level}">${LABEL[s.level]}</span></h2><dl>
    ${row('保養間隔', intervalText(i))}${s.level === 'unset' ? '' : row('上次更換或起算', `${dateText(i.lastDate)}<br>${fmt(i.lastKm)} km`)}
    ${s.kmLeft != null ? row('里程', kmText(s.kmLeft)) : ''}${s.timeDate ? row('時間期限', dateText(s.timeDate)) : ''}
    ${s.level !== 'unset' && i.km ? row('依里程預估', s.kmDate ? dateText(s.kmDate) : '滿 3 天並更新里程後估算') : ''}</dl>
    <div class="stack">${s.dueDate ? `<button data-act="ics" data-id="${esc(id)}">把 ${dateText(s.dueDate < today() ? today() : s.dueDate)} 加入行事曆</button>` : ''}
    <button data-act="base" data-id="${esc(id)}">修改起算點</button><button data-act="edit" data-id="${esc(id)}">修改間隔</button><button class="primary" data-act="close">關閉</button></div>`);
}

/* ---------- 檔案 ---------- */
async function giveFile(name, type, text) {
  const file = new File([text], name, { type });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; }
    catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return true;
}
async function exportData() {
  const old = state.lastBackup; state.lastBackup = today();
  const ok = await giveFile(`機車保養備份-${today()}.json`, 'application/json', JSON.stringify({ ...state, tracker: null }, null, 1));
  if (!ok) state.lastBackup = old;
  save(); render(); if (ok) toast('備份已匯出');
}
async function importData(file) {
  let s; try { s = JSON.parse(await file.text()); } catch { /* 交給下面檢查 */ }
  if (!C.isValidState(s)) return toast('這不是可用的備份檔，現有資料沒有變動');
  const { odo } = C.currentOdo(s);
  openSheet(`<h2 id="sheet-title">匯入這份備份？</h2><p>里程 ${fmt(odo)} km，${s.records.length} 筆保養紀錄。手機上現有的資料會被取代。</p><form>${buttons('匯入')}</form>`,
    () => { change(() => { state = { ...s, tracker: null }; }, '備份已匯入'); });
}

/* ---------- 騎車 ---------- */
let watchId = null, lock = null, lastSave = 0, tick = null, lastTrip = null, gpsNote = '';
async function keepAwake() {
  if (!state.tracker || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
  try { lock = await navigator.wakeLock.request('screen'); if (!state.tracker) { lock.release(); lock = null; } } catch { lock = null; }
  drawRide();
}
function startRide() {
  if (!navigator.geolocation) return toast('這個瀏覽器不支援定位');
  state.tracker ??= C.newTracker(Date.now()); lastTrip = null; gpsNote = ''; save();
  ride.innerHTML = `<h2 id="ride-title" role="status"></h2><p class="dim" id="ride-sub"></p><p class="dist"><b>0.0</b>km</p><p class="dim small" id="ride-lock"></p>
    <button class="hold" id="ride-end">按住 1 秒結束</button>`;
  bindHold($('#ride-end'), () => stopRide(true));
  if (!ride.open) ride.showModal();
  watch(); keepAwake(); clearInterval(tick); tick = setInterval(drawRide, 1000); drawRide();
}
function watch() {
  if (watchId != null) navigator.geolocation.clearWatch(watchId);
  watchId = navigator.geolocation.watchPosition(onFix, e => {
    if (e.code === 1) { stopRide(true); toast('定位權限沒開，請到手機設定允許後再試'); }
    else { gpsNote = '收不到 GPS，到空曠處會自動恢復'; drawRide(); }
  }, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
}
function onFix(p) {
  if (!state.tracker) return;
  const c = p.coords; gpsNote = c.accuracy > C.GPS.maxAcc ? 'GPS 訊號弱，暫時不計距離' : '';
  const r = C.feed(state.tracker, { t: p.timestamp, lat: c.latitude, lon: c.longitude, acc: c.accuracy, speed: c.speed });
  if (r.trip) addTrip(r.trip);
  if (r.stop) return stopRide(false);
  if (r.trip || Date.now() - lastSave > 5000) { lastSave = Date.now(); save(); }
  drawRide();
}
function addTrip(t) { lastTrip = { id: uid(), ...t }; state.trips.push(lastTrip); save(); render(); }
function stopRide(manual) {
  const k = state.tracker; if (!k) return;
  const t = manual && C.finishTracker(k, k.last?.t ?? Date.now()); if (t) addTrip(t);
  state.tracker = null; save();
  if (watchId != null) navigator.geolocation.clearWatch(watchId); watchId = null;
  clearInterval(tick); lock?.release(); lock = null; ride.close(); render();
  toast(lastTrip ? `已記錄 ${lastTrip.km.toFixed(1)} km，目前約 ${fmt(C.currentOdo(state).odo)} km` : '這次沒有偵測到騎車，里程不變');
}
function drawRide() {
  const k = state.tracker; if (!k || !ride.open) return;
  const slow = k.phase === 'riding' && k.slowSince != null && k.last ? k.last.t - k.slowSince : 0;
  const [a, b] = !k.last ? ['正在找 GPS', '不需要網路，請到看得到天空的地方'] :
    k.phase === 'waiting' ? ['準備好了', '騎起來就會開始計算'] :
    k.phase === 'parked' ? ['已停車，里程已記錄', '再騎會自動算下一趟，10 分鐘沒騎就關閉 GPS'] :
    slow > 20000 ? ['好像停下來了', `再 ${Math.max(1, Math.ceil((C.GPS.parkMs - slow) / 60000))} 分鐘沒騎就自動結算`] : ['騎車中', '到達後會自動結算'];
  const set = (s, v) => { const e = $(s); if (e.textContent !== v) e.textContent = v; };
  set('#ride-title', a); set('#ride-sub', gpsNote || b);
  set('#ride .dist b', (k.phase === 'parked' ? lastTrip?.km ?? 0 : k.m / 1000).toFixed(1));
  set('#ride-lock', lock && !lock.released ? '螢幕會保持亮著，請不要按電源鍵。騎車時不要操作手機。' : '這支手機可能會自動鎖螢幕，請先把自動鎖定設為永不。騎車時不要操作手機。');
}
function bindHold(b, fn) {
  let timer; const off = () => { clearTimeout(timer); b.classList.remove('on'); };
  const on = () => { off(); b.classList.add('on'); timer = setTimeout(() => { off(); fn(); }, 1000); };
  b.onpointerdown = on; b.onpointerup = b.onpointerleave = b.onpointercancel = b.onblur = off;
  b.onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) on(); }; b.onkeyup = off;
  b.oncontextmenu = e => e.preventDefault();
}
ride.addEventListener('cancel', e => e.preventDefault());

/* ---------- 操作 ---------- */
const acts = {
  ride: startRide, odo: odoSheet, close: () => sheet.close(),
  item: itemSheet, done: id => doneSheet(id), base: id => doneSheet(id, true), edit: editSheet,
  logtab: id => { logTab = id; render(); }, export: exportData, import: () => $('#file').click(),
  ics: async id => { const i = findItem(id), s = statusOf(i), d = s.dueDate < today() ? today() : s.dueDate;
    if (await giveFile(`${i.name}保養.ics`, 'text/calendar', C.makeIcs(i, d))) { sheet.close(); toast('請在行事曆 App 確認加入'); } },
  deltrip: id => change(() => { state.trips = state.trips.filter(t => t.id !== id); }, '行程已刪除，里程已扣回'),
  delrec: id => change(() => {
    const r = state.records.find(x => x.id === id), i = findItem(r.itemId);
    state.records = state.records.filter(x => x !== r);
    if (i && r.prev && i.lastKm === r.odo && i.lastDate === r.date) Object.assign(i, r.prev);
    else { const next = state.records.find(x => x.itemId === r.itemId && x.prev?.lastKm === r.odo && x.prev?.lastDate === r.date); if (next && r.prev) next.prev = r.prev; }
  }, '紀錄已刪除'),
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act],[data-tab]'); if (!b) return;
  if (b.dataset.tab) { tab = b.dataset.tab; render(); scrollTo(0, 0); view.focus(); } else acts[b.dataset.act](b.dataset.id);
});
document.addEventListener('change', e => { if (e.target.id === 'file' && e.target.files[0]) importData(e.target.files[0]); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { if (state?.tracker) save(); return; }
  if (state?.tracker) { watch(); keepAwake(); } else if (state && !sheet.open) render();
});

render();
if (state?.tracker) startRide();
navigator.storage?.persist?.();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
