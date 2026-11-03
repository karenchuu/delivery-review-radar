// 把 Google 的相對時間（「3 週前」「a year ago」）或 ISO 時間轉成天數。認不出來回傳 null。
const UNIT = { 分鐘: 0, 小時: 0, 天: 1, 日: 1, 週: 7, 周: 7, 星期: 7, 個月: 30, 月: 30, 年: 365, minute: 0, hour: 0, day: 1, week: 7, month: 30, year: 365 };

export function ageDays(date, now = Date.now()) {
  if (!date) return null;
  if (/^\d{4}-\d{2}-\d{2}T/.test(date)) return Math.floor((now - Date.parse(date)) / 86400e3);
  const zh = date.match(/(\d+|一|兩|半)?\s*(分鐘|小時|天|日|週|周|星期|個月|月|年)前/);
  if (zh) { const n = zh[1] === '一' || !zh[1] ? 1 : zh[1] === '兩' ? 2 : zh[1] === '半' ? 0.5 : +zh[1]; return Math.round(n * UNIT[zh[2]]); }
  const en = date.match(/(\d+|a|an)\s+(minute|hour|day|week|month|year)s?\s+ago/i);
  if (en) return (/^an?$/i.test(en[1]) ? 1 : +en[1]) * UNIT[en[2].toLowerCase()];
  return null;
}

// Google 顯示「1 年前」代表已滿 12 個月，所以「N 個月」上限用 months*30 判斷，年用 >= 365 排除
export const withinMonths = (days, months) => !months || days == null || days < months * 30.4;
