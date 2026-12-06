// JSONを返すAPIを呼ぶ。失敗時はサーバーのerrorメッセージを例外にする
async function request(path) {
  const response = await fetch(path);
  let body = null;
  try {
    body = await response.json();
  } catch { /* JSON以外のエラー応答 */ }
  if (!response.ok) throw new Error(body?.error || `サーバーエラー (HTTP ${response.status})`);
  return body;
}

export const getConfig = () => request('/api/config');
export const resolveUrl = (url) => request(`/api/resolve?url=${encodeURIComponent(url)}`);

// 動画情報の取得はyt-dlpを起動する重い処理なので、クライアント側でも同時数を絞る
const INFO_CONCURRENCY = 2;
let activeInfoRequests = 0;
const infoWaiters = [];

// 同時に走らせる数をINFO_CONCURRENCYまでにする (超えた分は順番待ち)
async function withInfoSlot(task) {
  if (activeInfoRequests >= INFO_CONCURRENCY) {
    await new Promise((resolve) => infoWaiters.push(resolve));
  }
  activeInfoRequests++;
  try {
    return await task();
  } finally {
    activeInfoRequests--;
    infoWaiters.shift()?.();
  }
}

export const getVideoInfo = (url) =>
  withInfoSlot(() => request(`/api/video-info?url=${encodeURIComponent(url)}`));