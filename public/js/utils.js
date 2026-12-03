/** 完了後の所要時間の内訳 (準備 / 転送 / 後処理)。速度改善の効果を見比べるための表示 */
export function formatStats(stats) {
  if (!stats) return '';
  const parts = [`準備 ${stats.prepareSec}秒`];
  if (stats.transferSec > 0) {
    const speed = stats.speed ? ` (${(stats.speed / 1048576).toFixed(1)} MB/s)` : '';
    parts.push(`転送 ${stats.transferSec}秒${speed}`);
  }
  if (stats.postSec >= 0.1) parts.push(`後処理 ${stats.postSec}秒`);
  return parts.join(' / ');
}

// querySelector の短縮 (要素が無ければ null)
export const $ = (selector, root = document) => root.querySelector(selector);

// 秒を "m:ss" / "h:mm:ss" にする。値が無ければ空文字 (表示しない)
export function formatDuration(totalSeconds) {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '';
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = Math.floor(totalSeconds % 60);
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  return `${h > 0 ? `${h}:` : ''}${mm}:${String(s).padStart(2, '0')}`;
}

/** localStorage が使えない環境でも落とさない */
export const storage = {
  get(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  set(key, value) {
    try { localStorage.setItem(key, value); } catch { /* 無視 */ }
  },
};
