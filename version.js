// 版本號與更新內容。改版時新增一筆在最前面，並把 sw.js 的 VERSION 改成一樣。
export const CHANGES = [
  { version: '1.1.0', date: '2026-12-27', items: [
    '新增「自動計算」：App 開著就會偵測騎車並計算里程，不用按開始',
    '新增車號，可以登記多部機車並切換，里程和保養紀錄分開計算',
    '新增版本號、「檢查更新」和「更新內容」',
  ] },
  { version: '1.0.0', date: '2026-12-27', items: [
    '第一版：紅黃綠燈提醒、更新里程、保養紀錄、GPS 行程、備份',
  ] },
];
export const VERSION = CHANGES[0].version;
