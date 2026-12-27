import * as C from './core.js';
import { VERSION, CHANGES } from './version.js';

const KEY = 'moto-care', $ = s => document.querySelector(s);
const view = $('#view'), sheet = $('#sheet'), ride = $('#ride'), toastEl = $('#toast');
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const fmt = n => Math.round(n).toLocaleString('en-US');
const dateText = s => s.replaceAll('-', '/');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const today = () => C.ymd(Date.now());

// garage＝全部機車；state＝目前這部
let garage = load(), state = C.currentBike(garage), tab = 'home', logTab = 'service';

function load() {
  const raw = localStorage.getItem(KEY);
  if (raw) {
    try { const g = C.toGarage(JSON.parse(raw)); if (g) return g; } catch { /* 下面會保留原始內容 */ }
    localStorage.setItem(KEY + '-broken', raw);
  }
  return null;   // 還沒設定，先請使用者輸入里程
}
function save() {
  try { if (garage) localStorage.setItem(KEY, JSON.stringify(garage)); else localStorage.removeItem(KEY); return true; }
  catch { toast('儲存失敗，請先到設定匯出備份'); return false; }
}
function change(fn, message) {
  const before = JSON.stringify(garage);
  fn(); state = C.currentBike(garage); const ok = save(); render(); syncAuto();
  if (ok && message) toast(message, () => {
    const live = state?.tracker ?? null; garage = JSON.parse(before); state = C.currentBike(garage);
    if (state) state.tracker = live;   // 復原資料，不倒退正在進行的定位
    save(); render(); syncAuto();
  });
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

const plateText = b => b.plate || '未填車號';
const worst = b => { const { odo } = C.currentOdo(b), per = C.dailyKm(b), ls = b.items.map(i => C.itemStatus(i, odo, today(), per).level); return ['red', 'yellow', 'green'].find(l => ls.includes(l)) ?? 'unset'; };
const PLATE = `name="plate" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="12" placeholder="例如 ABC-1234"`;

function render() {
  $('nav').hidden = !state;
  if (!state) return setupView();
  view.innerHTML = { home: homeView, log: logView, set: setView }[tab]();
  document.querySelectorAll('nav button').forEach(b => b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
}

function setupView() {
  view.innerHTML = `<h1>機車保養</h1><p class="dim">先輸入儀表上的里程。機油和齒輪油會從現在起算，其他項目之後再設定。</p>
    <form novalidate><label>車號（可不填）<input ${PLATE}></label><label>目前里程（km）<input class="big" name="odo" inputmode="numeric" autocomplete="off" maxlength="7"></label>
    <p class="err" role="alert"></p><button class="primary">開始使用</button><button type="button" data-act="import">匯入備份</button></form>
    <input id="file" type="file" accept=".json,application/json" hidden>`;
  const form = view.querySelector('form');
  form.onsubmit = e => {
    e.preventDefault(); const v = int(form.elements.odo.value);
    if (v == null) { form.querySelector('.err').textContent = '請輸入整數里程。'; return; }
    const plate = C.cleanPlate(form.elements.plate.value);
    if (plate && !C.plateOk(plate)) { form.querySelector('.err').textContent = PLATE_ERR; return; }
    state = newBike(plate, v); garage = C.newGarage(state); save(); render(); scrollTo(0, 0);
  };
}

const PLATE_ERR = '車號請用英文、數字和「-」，2 到 10 個字。';
const newBike = (plate, odo) => ({ ...C.initialState(odo), id: uid(), plate });

function homeView() {
  const { odo, gps, reading } = C.currentOdo(state), rank = { red: 0, yellow: 1, green: 2, unset: 3 };
  const items = state.items.map(i => ({ i, s: statusOf(i) })).sort((a, b) => rank[a.s.level] - rank[b.s.level]);
  const due = garage.bikes.filter(b => b !== state && worst(b) === 'red');
  return `<h1 class="top"><span>機車保養</span><button data-act="bikes" aria-label="切換機車，目前 ${esc(plateText(state))}"><span class="plate">${esc(plateText(state))}</span> ▾</button></h1>
  ${fresh ? `<section class="note"><span>有新版本 ${esc(fresh.VERSION)}</span><button data-act="changes">查看</button></section>` : ''}
  ${due.length ? `<section class="note"><span><span class="red">該換了：</span>${due.map(b => esc(plateText(b))).join('、')}</span><button data-act="bikes">切換</button></section>` : ''}
  <section class="dash" aria-label="目前里程">
    <div class="lcd">${lcd(odo)}<b>km</b></div>
    <p>${dateText(C.ymd(reading.t))} 儀表讀數 ${fmt(reading.odo)}${gps ? `，加上 GPS 推估 ${gps.toFixed(1)} km` : ''}</p>
    <div class="row">${state.auto ? '' : '<button class="primary" data-act="ride">開始騎車</button>'}<button data-act="odo">更新里程</button></div>
    <label class="auto"><span>自動計算<span class="auto-sub" id="auto-status">${autoText()}</span></span><input id="auto" type="checkbox" role="switch" aria-describedby="auto-status" ${state.auto ? 'checked' : ''}></label>
    ${state.auto && paused ? '<button class="wide" data-act="resume">繼續自動計算</button>' : ''}
  </section>
  ${C.openAsks(state).map(a => `<section class="ask"><b>這段是騎機車嗎？</b><p class="dim small">${span(a)}<br>App 沒有定位時移動了約 ${a.km.toFixed(1)} km（推估）</p>
    <div class="row"><button data-act="askno" data-id="${esc(a.id)}">不是</button><button class="primary" data-act="askyes" data-id="${esc(a.id)}">算進里程</button></div></section>`).join('')}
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
  const seg = `<h1>紀錄 <span class="plate">${esc(plateText(state))}</span></h1><div class="seg"><button data-act="logtab" data-id="service" aria-pressed="${logTab === 'service'}">保養</button><button data-act="logtab" data-id="trip" aria-pressed="${logTab === 'trip'}">GPS 行程</button></div>`;
  if (logTab === 'trip') {
    const list = [...state.trips].reverse();
    return seg + (list.length ? `<ul class="log">${list.map(t => `<li><div><b>${t.km.toFixed(1)} km</b><br><span class="dim small">${tripTime(t)}${t.gapKm > 0 ? `<br>其中 ${t.gapKm.toFixed(1)} km 是定位中斷時的推估` : ''}</span></div><button data-act="deltrip" data-id="${esc(t.id)}" aria-label="刪除 ${tripTime(t)} 的行程">刪除</button></li>`).join('')}</ul>`
      : '<div class="empty"><b>還沒有行程</b>出發前在首頁按「開始騎車」，或打開「自動計算」，停車後會記在這裡。</div>');
  }
  const list = [...state.records].sort((a, b) => b.date.localeCompare(a.date) || b.odo - a.odo);
  if (!list.length) return seg + '<div class="empty"><b>還沒有保養紀錄</b>換好後在首頁按「已更換」，就會記在這裡。</div>';
  const years = Map.groupBy ? Map.groupBy(list, r => r.date.slice(0, 4)) : list.reduce((m, r) => m.set(r.date.slice(0, 4), [...(m.get(r.date.slice(0, 4)) ?? []), r]), new Map());
  return seg + [...years].map(([y, rs]) => { const cost = rs.reduce((a, r) => a + (r.cost ?? 0), 0);
    return `<h2>${y} 年${cost ? `<span class="dim small">　共 ${fmt(cost)} 元</span>` : ''}</h2><ul class="log">${rs.map(r => `<li><div><b>${esc(r.name)}</b><br><span class="dim small">${dateText(r.date)}　${fmt(r.odo)} km${r.cost != null ? `　${fmt(r.cost)} 元` : ''}${r.note ? `<br>${esc(r.note)}` : ''}</span></div><button data-act="delrec" data-id="${esc(r.id)}" aria-label="刪除 ${dateText(r.date)} ${esc(r.name)}紀錄">刪除</button></li>`).join('')}</ul>`; }).join('');
}
const hm = t => new Date(t).toTimeString().slice(0, 5);
const span = a => `${dateText(C.ymd(a.start))} ${hm(a.start)} 到 ${C.ymd(a.start) === C.ymd(a.end) ? '' : dateText(C.ymd(a.end)) + ' '}${hm(a.end)}`;
const tripTime = t => `${dateText(C.ymd(t.start))} ${hm(t.start)}–${hm(t.end)}`;

function setView() {
  return `<h1>設定</h1>
  <h2>機車</h2><div class="stack"><button data-act="bikes">切換或管理機車（${garage.bikes.length} 部）</button></div>
  <h2>${esc(plateText(state))} 的保養間隔</h2><ul class="log">${state.items.map(i => `<li><div><b>${esc(i.name)}</b><br><span class="dim small">每 ${intervalText(i)}</span></div><button data-act="edit" data-id="${esc(i.id)}" aria-label="修改${esc(i.name)}間隔">修改</button></li>`).join('')}</ul>
  <p class="dim small" style="margin-top:8px">這些是常見預設值，請依車主手冊調整。</p>
  <h2>備份</h2><p class="dim" style="margin-bottom:12px">資料只存在這支手機。清除瀏覽器資料或移除 App 會一併刪除，請定期匯出。${state.lastBackup ? `上次匯出：${dateText(state.lastBackup)}。` : '目前還沒有匯出過。'}</p>
  <div class="row"><button data-act="export">匯出備份</button><button data-act="import">匯入備份</button></div><input id="file" type="file" accept=".json,application/json" hidden>
  <h2>版本</h2><p style="margin-bottom:12px">目前版本 <b>${VERSION}</b>${fresh ? `，有新版本 <b>${esc(fresh.VERSION)}</b>` : ''}</p>
  <div class="row">${fresh ? '<button class="primary" data-act="update">立即更新</button>' : '<button data-act="check">檢查更新</button>'}<button data-act="changes">更新內容</button></div>
  <h2>GPS 怎麼算里程</h2><div class="stack dim">
    <p>GPS 不需要網路。出發前按「開始騎車」，低速移動滿 3 分鐘就當作停車，自動結算，走路不計。</p>
    <p>打開「自動計算」就不用按開始：App 開著時會自己定位，時速超過 12 公里就開始計算。搭汽車或公車時也會算，可以到「GPS 行程」刪除。</p>
    <p>沒開 App 時無法定位。下次打開如果離上次位置超過 500 公尺，首頁會問你要不要算進里程。出門又騎回同一個地方，中間都沒開 App，就算不出來。</p>
    <p>騎車時要讓 App 保持開啟。螢幕鎖住或切到別的 App，定位會暫停；重新打開後，會用前後兩點的直線距離乘 1.3 推估。</p>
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

function bikesSheet() {
  openSheet(`<h2 id="sheet-title">選擇機車</h2><ul class="bikes">${garage.bikes.map(b => { const l = worst(b), on = b === state;
    return `<li>${lamp(l)}<button class="pick" data-act="pick" data-id="${esc(b.id)}" aria-pressed="${on}"><span class="plate">${esc(plateText(b))}</span>${on ? ' <b>使用中</b>' : ''}<span class="dim small">${fmt(C.currentOdo(b).odo)} km，${LABEL[l]}</span></button><button data-act="bike" data-id="${esc(b.id)}" aria-label="修改 ${esc(plateText(b))}">修改</button></li>`; }).join('')}</ul>
    <div class="stack"><button data-act="bike">新增機車</button><button class="primary" data-act="close">關閉</button></div>`);
}
function bikeSheet(id) {
  const b = garage.bikes.find(x => x.id === id);
  openSheet(`<h2 id="sheet-title">${b ? '修改車號' : '新增機車'}</h2>${b ? '' : '<p class="dim">機油和齒輪油從現在起算，新增後會切換到這部車。</p>'}
    <form><label>車號<input ${PLATE} value="${esc(b?.plate ?? '')}"></label>${b ? '' : '<label>目前里程（km）<input name="odo" inputmode="numeric" autocomplete="off" maxlength="7"></label>'}
    ${b && garage.bikes.length > 1 ? `<button type="button" class="danger" data-act="delbike" data-id="${esc(id)}">刪除這部機車</button>` : ''}${buttons('儲存')}</form>`, el => {
    const plate = C.cleanPlate(el.plate.value);
    if (!C.plateOk(plate)) return PLATE_ERR;
    if (garage.bikes.some(x => x !== b && x.plate === plate)) return '這個車號已經登記過了。';
    if (b) return void change(() => { b.plate = plate; }, `車號已改為 ${plate}`);
    const odo = int(el.odo.value); if (odo == null) return '請輸入整數里程。';
    change(() => { const n = newBike(plate, odo); garage.bikes.push(n); C.switchBike(garage, n.id); }, `已新增 ${plate}`);
  });
}

function odoSheet() {
  const cur = C.currentOdo(state); let confirmed = null;
  openSheet(`<h2 id="sheet-title">更新里程 <span class="plate">${esc(plateText(state))}</span></h2><p class="dim">照儀表上的數字輸入。</p>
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
  const ok = await giveFile(`機車保養備份-${today()}.json`, 'application/json', JSON.stringify({ ...garage, bikes: garage.bikes.map(b => ({ ...b, tracker: null })) }, null, 1));
  if (!ok) state.lastBackup = old;
  save(); render(); if (ok) toast('備份已匯出');
}
async function importData(file) {
  let g = null; try { g = C.toGarage(JSON.parse(await file.text())); } catch { /* 交給下面檢查 */ }
  if (!g) return toast('這不是可用的備份檔，現有資料沒有變動');
  openSheet(`<h2 id="sheet-title">匯入這份備份？</h2><p>${g.bikes.map(b => `${esc(plateText(b))}：${fmt(C.currentOdo(b).odo)} km，${b.records.length} 筆保養紀錄`).join('<br>')}</p><p>手機上現有的資料會被取代。</p><form>${buttons('匯入')}</form>`,
    () => { change(() => { garage = { ...g, bikes: g.bikes.map(b => ({ ...b, tracker: null })) }; }, '備份已匯入'); });
}

/* ---------- 騎車 ---------- */
let watchId = null, lock = null, lastSave = 0, tick = null, lastTrip = null, gpsNote = '';
let paused = false, awakeUntil = 0;   // 自動模式：暫停中、螢幕保持亮到何時
const wantAwake = () => !!state?.tracker && (!state.tracker.auto || (!paused && Date.now() < awakeUntil));
const letSleep = () => { lock?.release(); lock = null; };
async function keepAwake() {
  if (!wantAwake() || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
  try { lock = await navigator.wakeLock.request('screen'); if (!wantAwake()) letSleep(); } catch { lock = null; }
  drawRide();
}
function startRide() {
  if (!navigator.geolocation) return toast('這個瀏覽器不支援定位');
  state.tracker ??= C.newTracker(Date.now()); lastTrip = null; gpsNote = ''; save();
  openRide(); watch(); keepAwake(); startTick();
}
function startTick() { clearInterval(tick); tick = setInterval(drawRide, 1000); drawRide(); }
function openRide() {
  ride.innerHTML = `<p><span class="plate">${esc(plateText(state))}</span></p><h2 id="ride-title" role="status"></h2><p class="dim" id="ride-sub"></p><p class="dist"><b>0.0</b>km</p><p class="dim small" id="ride-lock"></p>
    <button class="hold" id="ride-end">按住 1 秒結束</button>`;
  bindHold($('#ride-end'), () => stopRide(true));
  if (!ride.open) ride.showModal();
}
/* 自動計算：App 開著就定位，偵測到騎車才切到騎車畫面 */
function syncAuto() {
  if (state?.auto && !paused && navigator.geolocation) {
    if (!state.tracker?.auto) state.tracker = C.rearm(state.tracker, Date.now());
    if (watchId == null) { gpsNote = ''; awakeUntil = Date.now() + C.GPS.stopMs; watch(); }
    if (state.tracker.phase === 'riding' && !ride.open) openRide();
    keepAwake(); startTick();
  } else if (watchId != null && (!state?.tracker || state.tracker.auto)) stopWatch();
}
function setAuto(on) {
  if (on && !navigator.geolocation) { render(); return toast('這個瀏覽器不支援定位'); }
  state.auto = on; paused = false; if (!on) state.tracker = null;
  save(); syncAuto(); render(); $('#auto')?.focus();
}
function pauseAuto() {
  const t = C.finishTracker(state.tracker, state.tracker.last?.t ?? Date.now()); if (t) addTrip(t);
  state.tracker = C.rearm(state.tracker, Date.now()); paused = true; save();
  stopWatch(); if (ride.open) ride.close(); render();
  toast(t ? `已記錄 ${t.km.toFixed(1)} km，自動計算先暫停` : '自動計算已暫停');
}
function autoText() {
  if (!state.auto) return 'App 開著時自動定位，不用按開始';
  if (paused) return '已暫停，下次打開 App 會繼續';
  return gpsNote || (state.tracker?.last && Date.now() - state.tracker.last.t < C.GPS.gapMs ? '定位中，騎起來就會開始計算' : '正在找 GPS');
}
function watch() {
  if (watchId != null) navigator.geolocation.clearWatch(watchId);
  watchId = navigator.geolocation.watchPosition(onFix, e => {
    if (e.code === 1) { if (state?.tracker?.auto) setAuto(false); else stopRide(true); toast('定位權限沒開，請到手機設定允許後再試'); }
    else { gpsNote = '收不到 GPS，到空曠處會自動恢復'; drawRide(); }
  }, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
}
function onFix(p) {
  if (!state?.tracker) return;
  const c = p.coords; gpsNote = c.accuracy > C.GPS.maxAcc ? 'GPS 訊號弱，暫時不計距離' : '';
  const r = C.feed(state.tracker, { t: p.timestamp, lat: c.latitude, lon: c.longitude, acc: c.accuracy, speed: c.speed });
  if (r.trip) addTrip(r.trip);
  if (r.ask) { (state.asks ??= []).push({ id: uid(), ...r.ask }); save(); render(); }
  const k = state.tracker;
  if (k.auto) {
    if (r.stop) state.tracker = C.rearm(k, Date.now());
    if (k.phase === 'riding') { awakeUntil = Date.now() + C.GPS.stopMs; if (!ride.open) openRide(); keepAwake(); }
    else if (ride.open) { ride.close(); render(); if (r.trip) toast(`已記錄 ${r.trip.km.toFixed(1)} km，目前約 ${fmt(C.currentOdo(state).odo)} km`); }
  } else if (r.stop) return stopRide(false);
  if (r.trip || Date.now() - lastSave > 5000) { lastSave = Date.now(); save(); }
  drawRide();
}
function addTrip(t) { lastTrip = { id: uid(), ...t }; state.trips.push(lastTrip); save(); render(); }
function stopWatch() {
  if (watchId != null) navigator.geolocation.clearWatch(watchId); watchId = null;
  clearInterval(tick); letSleep();
}
function stopRide(manual) {
  if (state.tracker?.auto) return pauseAuto();
  const k = state.tracker; if (!k) return;
  const t = manual && C.finishTracker(k, k.last?.t ?? Date.now()); if (t) addTrip(t);
  state.tracker = null; save(); stopWatch(); ride.close(); render();
  toast(lastTrip ? `已記錄 ${lastTrip.km.toFixed(1)} km，目前約 ${fmt(C.currentOdo(state).odo)} km` : '這次沒有偵測到騎車，里程不變');
}
function drawRide() {
  const k = state?.tracker; if (!k) return;
  if (lock && !wantAwake()) letSleep();
  const live = $('#auto-status'); if (live && k.auto && live.textContent !== autoText()) live.textContent = autoText();
  if (!ride.open) return;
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

/* ---------- 版本 ---------- */
let fresh = null, busy = false;   // fresh＝網站上較新的 version.js
async function checkUpdate(quiet) {
  if (!quiet) toast('正在檢查更新');
  try {
    const m = await import(`./version.js?fresh=${Date.now()}`);
    fresh = C.newerThan(m.VERSION, VERSION) ? m : null;
    if (fresh && !sheet.open) render();
    if (!quiet) toast(fresh ? `有新版本 ${fresh.VERSION}，可以更新了` : `已經是最新版本 ${VERSION}`);
  } catch { if (!quiet) toast('連不上網路，有 Wi-Fi 時再檢查'); }
}
async function runUpdate() {
  if (busy) return; busy = true; toast('正在下載新版本');
  try {
    const reg = await navigator.serviceWorker.getRegistration(); await reg.update();
    const w = reg.waiting ?? reg.installing;
    if (!w) return toast('新版本還在發布，請過幾分鐘再試');
    if (w.state === 'installing') await new Promise((ok, no) => { w.addEventListener('statechange', () => w.state === 'installed' ? ok() : w.state === 'redundant' && no()); setTimeout(no, 30000); });
    save(); navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
    w.postMessage('update');
  } catch { toast('更新沒有成功，請確認網路後再試'); } finally { busy = false; }
}
function changesSheet() {
  openSheet(`<h2 id="sheet-title">更新內容</h2><p class="dim">目前版本 ${VERSION}</p>${(fresh?.CHANGES ?? CHANGES).map(c =>
    `<h3>${esc(c.version)} <span class="dim small">${dateText(esc(c.date))}${C.newerThan(c.version, VERSION) ? '，尚未安裝' : c.version === VERSION ? '，使用中' : ''}</span></h3><ul class="changes">${c.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul>`).join('')}
    <div class="stack">${fresh ? '<button class="primary" data-act="update">立即更新</button>' : ''}<button ${fresh ? '' : 'class="primary"'} data-act="close">關閉</button></div>`);
}

/* ---------- 操作 ---------- */
const acts = {
  bikes: bikesSheet, bike: bikeSheet, check: () => checkUpdate(), changes: changesSheet, update: () => { sheet.close(); runUpdate(); },
  pick: id => { sheet.close(); if (id !== garage.current) change(() => C.switchBike(garage, id), `已切換到 ${plateText(garage.bikes.find(b => b.id === id))}`); },
  delbike: id => { const b = garage.bikes.find(x => x.id === id); sheet.close();
    change(() => { if (b === state) C.switchBike(garage, garage.bikes.find(x => x !== b).id); garage.bikes = garage.bikes.filter(x => x !== b); }, `已刪除 ${plateText(b)} 和它的紀錄`); },
  resume: () => { paused = false; syncAuto(); render(); },
  askyes: id => change(() => { const a = state.asks.find(x => x.id === id); state.asks = state.asks.filter(x => x !== a); state.trips.push({ id: a.id, start: a.start, end: a.end, km: a.km, gapKm: a.km }); }, '已算進里程'),
  askno: id => change(() => { state.asks = state.asks.filter(x => x.id !== id); }, '這段不計入'),
  ride: startRide, odo: odoSheet, close: () => sheet.close(),
  item: itemSheet, done: id => doneSheet(id), base: id => doneSheet(id, true), edit: editSheet,
  logtab: id => { logTab = id; render(); }, export: exportData, import: () => $('#file').click(),
  ics: async id => { const i = findItem(id), s = statusOf(i), d = s.dueDate < today() ? today() : s.dueDate;
    if (await giveFile(`${i.name}保養.ics`, 'text/calendar', C.makeIcs({ ...i, name: `${state.plate} ${i.name}`.trim() }, d))) { sheet.close(); toast('請在行事曆 App 確認加入'); } },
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
document.addEventListener('change', e => { if (e.target.id === 'auto') return setAuto(e.target.checked); if (e.target.id === 'file' && e.target.files[0]) importData(e.target.files[0]); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { if (state?.tracker) save(); return; }
  if (state?.auto) { paused = false; stopWatch(); syncAuto(); if (!sheet.open) render(); }
  else if (state?.tracker) { watch(); keepAwake(); } else if (state && !sheet.open) render();
});

render();
if (state?.auto) syncAuto(); else if (state?.tracker) startRide();
navigator.storage?.persist?.();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
if (navigator.onLine) checkUpdate(true);
