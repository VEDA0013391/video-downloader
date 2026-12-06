// ダウンロードリストの状態。DOMには触れず、変更を購読者 (list-view.js) へ通知するだけ。
// statusの流れ:
//   idle -> queued (-> waiting) -> downloading -> processing -> complete | error | stopped
// サーバーからのメッセージ (main.jsのSERVER_EVENTS) がこのstatusを更新する
const items = new Map();
const listeners = new Set();
let nextId = 1;

// サーバー側で処理中とみなす状態 (停止・削除のときにサーバーへ止めるよう伝える)
export const ACTIVE_STATUSES = new Set(['queued', 'waiting', 'downloading', 'processing']);
export const isActive = (item) => ACTIVE_STATUSES.has(item.status);

// typeは 'add' | 'update' | 'remove'
const emit = (type, item) => listeners.forEach((fn) => fn(type, item));

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// thumbnailは画面に出す画像のURL (無ければnull)
export function addItem({ url, title, format, uploader = '', duration = null, thumbnail = null }) {
  const item = {
    id: nextId++, // WebSocketのジョブIDとしても使う (接続内で一意)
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
// 同じURL・同じ形式の重複追加を防ぐ判定
export const hasItem = (url, format) =>
  allItems().some((i) => i.url === url && i.format === format);