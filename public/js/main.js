// 画面全体の組み立てと操作の受け口。
// 状態は store.js、描画は list-view.js、通信は connection.js / api.js が持ち、ここはそれらをつなぐ。
import { $, storage } from './utils.js';
import { showToast, showConfirm } from './toast.js';
import { getConfig, resolveUrl, getVideoInfo } from './api.js';
import { setFormats, fillFormatSelect, hasFormat, defaultFormat } from './formats.js';
import { createConnection } from './connection.js';
import { initListView, setFilter } from './list-view.js';
import {
  addItem, updateItem, removeItem, getItem, allItems, hasItem, isActive,
} from './store.js';

// 追加バーで最後に選んだ形式を localStorage に覚えておくキー
const DEFAULT_FORMAT_KEY = 'defaultFormat';

// 接続状態の表示。css は style.css の .status-dot 用
const CONNECTION_VIEW = {
  connecting:   { css: 'status-connecting',   text: '接続中...' },
  connected:    { css: 'status-connected',    text: '接続済み' },
  reconnecting: { css: 'status-reconnecting', text: '再接続中...' },
};

function setConnectionStatus(status) {
  const view = CONNECTION_VIEW[status];
  $('#connection-status .status-dot').className = `status-dot ${view.css}`;
  $('#connection-status .status-text').textContent = view.text;
}

// サーバーのメッセージ type ごとに、項目へ反映する内容を返す (定義は src/websocket.js の冒頭)
const SERVER_EVENTS = {
  queued:     () => ({ status: 'queued', progress: 0, error: '' }),
  waiting:    () => ({ status: 'waiting' }),
  start:      () => ({ status: 'downloading', progress: 0 }),
  progress:   (msg) => ({ status: 'downloading', progress: msg.percentage }),
  processing: () => ({ status: 'processing' }),
  complete:   (msg) => ({ status: 'complete', progress: 100, files: msg.files || [], stats: msg.stats || null, error: '' }),
  stopped:    () => ({ status: 'stopped', error: '' }),
  error:      (msg) => ({ status: 'error', error: msg.message || 'エラーが発生しました' }),
};

// メッセージを id に対応する項目へ反映する。
// 項目が無い (id なし・削除済み) 場合は、エラーのときだけ通知する
function handleServerMessage(msg) {
  const item = getItem(msg.id);
  if (!item) {
    if (msg.type === 'error' && msg.message) showToast(msg.message, 'error');
    return;
  }
  // 停止直後などに遅れて届く進捗は無視する
  if ((msg.type === 'progress' || msg.type === 'processing') && !isActive(item)) return;

  const toPatch = SERVER_EVENTS[msg.type];
  if (toPatch) updateItem(item.id, toPatch(msg));
}

/** 切断されるとサーバー側でジョブが止まるため、実行中だったものを中断扱いにする */
function markInterrupted() {
  for (const item of allItems().filter(isActive)) {
    updateItem(item.id, { status: 'error', error: '接続が切れたため中断されました' });
  }
}

// 通信は 1 本だけ。切断中の操作は startDownload が失敗として返す
const connection = createConnection({
  onMessage: handleServerMessage,
  onStatus: setConnectionStatus,
  onDisconnect: markInterrupted,
});

// サーバーへダウンロードを依頼する。送れなければ false (項目の表示は変えない)
function startDownload(item) {
  if (isActive(item) || item.status === 'complete') return true;
  const sent = connection.send({ type: 'download', id: item.id, url: item.url, format: item.format });
  if (sent) updateItem(item.id, { status: 'queued', progress: 0, files: [], stats: null, error: '' });
  return sent;
}

// 表示は変えず、サーバーからの stopped を待つ
function stopDownload(item) {
  connection.send({ type: 'stop', id: item.id });
}

// 待機中 (idle) の項目をまとめて開始する。同時実行数の制御はサーバーのキューが行う
function handleDownloadAll() {
  const pending = allItems().filter((item) => item.status === 'idle');
  if (pending.length === 0) return showToast('ダウンロード可能なアイテムがありません', 'info');
  if (!connection.isOpen()) return showToast('サーバーに接続されていません。再接続をお待ちください', 'error');
  pending.forEach(startDownload);
}

function handleClearCompleted() {
  allItems().filter((item) => item.status === 'complete').forEach((item) => removeItem(item.id));
}

async function handleClearAll() {
  const items = allItems();
  if (items.length === 0) return;
  if (!(await showConfirm('すべてのアイテムを削除しますか？'))) return;
  for (const item of items) {
    if (isActive(item)) stopDownload(item);
    removeItem(item.id);
  }
}

// 行内のボタン (list-view.js が data-action を見て呼ぶ)
function handleItemAction(action, id) {
  const item = getItem(id);
  if (!item) return;

  if (action === 'download') {
    if (!startDownload(item)) showToast('サーバーに接続されていません。再接続をお待ちください', 'error');
  } else if (action === 'stop') {
    stopDownload(item);
  } else if (action === 'remove') {
    if (isActive(item)) stopDownload(item);
    removeItem(id);
  }
}

function handleItemFormatChange(id, format) {
  updateItem(id, { format });
}

// URL を展開してリストに追加する。同じ URL・形式の重複は除く
async function handleAdd(event) {
  event.preventDefault();
  const input = $('#url-input');
  const button = $('#add-button');
  const format = $('#format-select').value;
  const url = input.value.trim();
  if (!url) return;

  button.disabled = true;
  button.textContent = '取得中...';
  try {
    const { kind, items: found, failed } = await resolveUrl(url);

    let added = 0;
    let skipped = 0;
    for (const entry of found) {
      if (hasItem(entry.url, format)) {
        skipped++;
        continue;
      }
      const item = addItem({ ...entry, format });
      added++;
      if (entry.needsInfo) loadVideoInfo(item);
    }

    input.value = '';
    if (kind !== 'video' || skipped > 0) {
      const notes = [skipped && `${skipped}件は追加済みのため除外`, failed && `${failed}件のプレイリストは取得失敗`]
        .filter(Boolean).join(' / ');
      showToast(`${added}件を追加しました${notes ? ` (${notes})` : ''}`, added > 0 ? 'success' : 'info');
    }
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    button.disabled = false;
    button.textContent = 'リストに追加';
  }
}

// 仮の題名を、実際の題名・長さ・投稿者に置き換える。失敗しても仮のままで使える
function loadVideoInfo(item) {
  getVideoInfo(item.url)
    .then((info) => updateItem(item.id, { title: info.title, uploader: info.uploader, duration: info.duration }))
    .catch((err) => console.warn('動画情報の取得に失敗:', err.message));
}

// 起動: 画面の部品をつなぎ、サーバーの設定 (形式・保存先・外部ツール) を反映する
async function boot() {
  initListView({ onAction: handleItemAction, onFormatChange: handleItemFormatChange });

  $('#add-form').addEventListener('submit', handleAdd);
  $('#download-all-button').addEventListener('click', handleDownloadAll);
  $('#clear-completed-button').addEventListener('click', handleClearCompleted);
  $('#clear-all-button').addEventListener('click', handleClearAll);
  $('#search-box').addEventListener('input', (event) => setFilter(event.target.value));
  $('#format-select').addEventListener('change', (event) => storage.set(DEFAULT_FORMAT_KEY, event.target.value));

  try {
    const { formats, tools, saveMode, outputDir } = await getConfig();
    setFormats(formats);

    if (saveMode === 'folder') {
      const label = $('#save-location');
      label.textContent = `保存先: ${outputDir}`;
      label.classList.remove('hidden');
    }

    // 前回の形式を復元する。サーバーから無くなった形式なら先頭に戻す
    const saved = storage.get(DEFAULT_FORMAT_KEY);
    fillFormatSelect($('#format-select'), hasFormat(saved) ? saved : defaultFormat());

    if (!tools.ytdlp) showToast('yt-dlp が見つかりません。サーバーの設定を確認してください', 'error');
    else if (!tools.ffmpeg) showToast('ffmpeg が見つかりません。動画の結合・音声変換ができません', 'error');
  } catch (err) {
    showToast(`サーバー設定の取得に失敗しました: ${err.message}`, 'error');
  }
}

boot();
