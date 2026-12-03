// ダウンロードリストの状態。DOM には触れず、変更を購読者 (list-view.js) へ通知するだけ。
// status の流れ:
//   idle -> queued (-> waiting) -> downloading -> processing -> complete | error | stopped
// サーバーからのメッセージ (main.js の SERVER_EVENTS) がこの status を更新する
const items = new Map();
const listeners = new Set();
let nextId = 1;

// サーバー側で処理中とみなす状態 (停止・削除のときにサーバーへ止めるよう伝える)
export const ACTIVE_STATUSES = new Set(['queued', 'waiting', 'downloading', 'processing']);
export const isActive = (item) => ACTIVE_STATUSES.has(item.status);

// type は 'add' | 'update' | 'remove'
const emit = (type, item) => listeners.forEach((fn) => fn(type, item));

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// thumbnail は画面に出す画像の URL (無ければ null)
export function addItem({ url, title, format, uploader = '', duration = null, thumbnail = null }) {
  const item = {
    id: nextId++, // WebSocket のジョブIDとしても使う (接続内で一意)
    url, title, format, uploader, duration, thumbnail,
    status: 'idle', progress: 0, files: [], stats: null, error: '',
  };
  items.set(item.id, item);
  emit('add', item);
  return item;
}

export function updateItem(id, patch) {
  const item = items.get(id);
  if (!item) return null;
  Object.assign(item, patch);
  emit('update', item);
  return item;
}

export function removeItem(id) {
  const item = items.get(id);
  if (!item) return;
  items.delete(id);
  emit('remove', item);
}

export const getItem = (id) => items.get(id);
export const allItems = () => [...items.values()];
export const size = () => items.size;
// 同じ URL・同じ形式の重複追加を防ぐ判定
export const hasItem = (url, format) =>
  allItems().some((i) => i.url === url && i.format === format);
