// リストの描画。store の変更を購読し、行 (<li>) を更新する。
// 状態は持たず DOM だけを扱う。ボタン操作は main.js へ委譲する。
import { $, formatDuration, formatStats } from './utils.js';
import { showToast } from './toast.js';
import { fillFormatSelect } from './formats.js';
import { subscribe, getItem, allItems, isActive, size } from './store.js';

// 状態ごとの表示文言と色のクラス (色は style.css の .status-*)
const STATUS_VIEW = {
  idle:        { text: '待機中',     css: 'status-waiting' },
  queued:      { text: '順番待ち',   css: 'status-waiting' },
  waiting:     { text: '容量待ち',   css: 'status-waiting' },
  downloading: { text: (item) => `${item.progress}%`, css: 'status-downloading' },
  processing:  { text: '変換中',     css: 'status-downloading' },
  complete:    { text: '完了',       css: 'status-complete' },
  error:       { text: 'エラー',     css: 'status-error' },
  stopped:     { text: '停止',       css: 'status-error' },
};

// 件数チップの絞り込み条件 (index.html の data-filter と対応)
const STATUS_FILTERS = {
  all:     () => true,
  waiting: (item) => ['idle', 'queued', 'waiting'].includes(item.status),
  active:  (item) => ['downloading', 'processing'].includes(item.status),
  done:    (item) => item.status === 'complete',
  failed:  (item) => ['error', 'stopped'].includes(item.status),
};

const rows = new Map(); // item.id -> <li>
// 検索語と状態チップ。両方に合う行だけ表示する
let filterQuery = '';
let statusFilter = 'all';

const list = () => $('#request-list');

// index.html の #item-template から行を作る。サムネイルは読み込めなければ隠す
function createRow(item) {
  const row = $('#item-template').content.firstElementChild.cloneNode(true);
  row.dataset.id = String(item.id);

  const thumbnail = $('.item-thumbnail', row);
  const image = $('img', thumbnail);
  if (item.thumbnail) {
    // 画像の配信元へ閲覧元ページを知らせない
    image.referrerPolicy = 'no-referrer';
    image.src = item.thumbnail;
    image.addEventListener('error', () => thumbnail.classList.add('hidden'), { once: true });
  } else {
    thumbnail.classList.add('hidden');
  }

  fillFormatSelect($('.item-format-select', row), item.format, { grouped: false });
  return row;
}

// 保存先モード用の表示: 保存先のパスと、コピーボタン
function savedFileRow(savedPath) {
  const row = document.createElement('div');
  row.className = 'saved-file';

  const text = document.createElement('span');
  text.className = 'saved-path';
  text.textContent = savedPath;

  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'btn btn-sm';
  copy.dataset.action = 'copy-path';
  copy.dataset.path = savedPath;
  copy.textContent = 'パスをコピー';

  row.append(text, copy);
  return row;
}

// 完了なら成果物 (リンクまたは保存先のパス)、失敗・停止ならエラー文を出す
function renderLinks(container, item) {
  container.replaceChildren();

  if (item.status === 'complete') {
    // savedPath: 保存先モード / fileUrl: ブラウザ経由モード (/download/ 以外の URL はリンクにしない)
    for (const file of item.files) {
      if (file.savedPath) {
        container.appendChild(savedFileRow(file.savedPath));
      } else if (file.fileUrl?.startsWith('/download/')) {
        const link = document.createElement('a');
        link.href = file.fileUrl;
        link.download = '';
        link.textContent = file.fileName;
        container.appendChild(link);
      }
    }
  } else if (item.error && (item.status === 'error' || item.status === 'stopped')) {
    const message = document.createElement('span');
    message.className = 'item-error';
    message.textContent = item.error;
    container.appendChild(message);
  }
}

// 状態チップと検索語の両方に合うか
function matchesFilter(item) {
  return STATUS_FILTERS[statusFilter](item)
    && (!filterQuery || item.title.toLowerCase().includes(filterQuery));
}

// 1 項目の表示を現在の状態に合わせる (何度呼んでもよい)
function renderRow(row, item) {
  const view = STATUS_VIEW[item.status];
  const active = isActive(item);

  // CSS は data-status と --p を見て見た目を切り替える。--p はサムネイルの「現像」表現用の進捗
  row.dataset.status = item.status;
  row.style.setProperty('--p', `${item.status === 'complete' ? 100 : item.progress}%`);

  $('.item-title', row).textContent = item.title;
  $('.item-uploader', row).textContent = item.uploader;
  $('.item-duration', row).textContent = formatDuration(item.duration);
  $('.item-duration', row).classList.toggle('hidden', !item.duration);
  $('.item-stats', row).textContent = item.status === 'complete' ? formatStats(item.stats) : '';

  const badge = $('.status-badge', row);
  badge.textContent = typeof view.text === 'function' ? view.text(item) : view.text;
  badge.className = `status-badge ${view.css}`;

  const formatSelect = $('.item-format-select', row);
  formatSelect.value = item.format;
  formatSelect.disabled = active || item.status === 'complete';

  // ダウンロードボタンは「これから押せる」ときだけ表示 (実行中は停止、完了はリンクが主役)
  const downloadButton = $('[data-action="download"]', row);
  downloadButton.classList.toggle('hidden', active || item.status === 'complete');
  $('.btn-label', downloadButton).textContent =
    item.status === 'error' || item.status === 'stopped' ? '再ダウンロード' : 'ダウンロード';

  $('[data-action="stop"]', row).classList.toggle('hidden', !active);

  const bar = $('.progress-bar', row);
  $('.progress', row).style.width = `${item.status === 'complete' ? 100 : item.progress}%`;
  bar.classList.toggle('complete', item.status === 'complete');
  bar.classList.toggle('error', item.status === 'error' || item.status === 'stopped');

  renderLinks($('.link-container', row), item);
  row.classList.toggle('hidden', !matchesFilter(item));
}

// チップの件数と、空表示・「該当なし」表示を更新する
function refreshSummary() {
  const items = allItems();
  for (const chip of document.querySelectorAll('.chip')) {
    $('.chip-count', chip).textContent = String(items.filter(STATUS_FILTERS[chip.dataset.filter]).length);
  }
  $('#empty-message').classList.toggle('hidden', size() > 0);
  $('#no-match-message').classList.toggle('hidden', size() === 0 || items.some(matchesFilter));
}

// 検索・状態チップの変更を全行に反映する
function applyFilters() {
  for (const [id, row] of rows) row.classList.toggle('hidden', !matchesFilter(getItem(id)));
  refreshSummary();
}

export function setFilter(query) {
  filterQuery = query.trim().toLowerCase();
  applyFilters();
}

function setStatusFilter(name) {
  statusFilter = name;
  for (const chip of document.querySelectorAll('.chip')) {
    chip.setAttribute('aria-pressed', String(chip.dataset.filter === name));
  }
  applyFilters();
}

/** リストの描画と操作の受け口。状態は store から購読し、操作は handlers へ委譲する */
export function initListView({ onAction, onFormatChange }) {
  // store の変更 (追加・更新・削除) を行へ反映する
  subscribe((type, item) => {
    if (type === 'add') {
      const row = createRow(item);
      rows.set(item.id, row);
      renderRow(row, item);
      list().appendChild(row);
    } else if (type === 'update') {
      renderRow(rows.get(item.id), item);
    } else if (type === 'remove') {
      rows.get(item.id)?.remove();
      rows.delete(item.id);
    }
    refreshSummary();
  });

  // イベント委譲: 行ごとにハンドラを付けず、リストで一括して受ける
  list().addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    const row = button?.closest('li[data-id]');
    if (!row) return;
    // コピーだけは画面内で完結するので main.js へは渡さない
    if (button.dataset.action === 'copy-path') {
      navigator.clipboard.writeText(button.dataset.path).then(
        () => showToast('保存先のパスをコピーしました', 'success'),
        () => showToast('コピーに失敗しました', 'error'),
      );
      return;
    }
    onAction(button.dataset.action, Number(row.dataset.id));
  });

  list().addEventListener('change', (event) => {
    const row = event.target.closest('li[data-id]');
    if (row && event.target.matches('.item-format-select')) {
      onFormatChange(Number(row.dataset.id), event.target.value);
    }
  });

  $('.chips').addEventListener('click', (event) => {
    const chip = event.target.closest('.chip');
    if (chip) setStatusFilter(chip.dataset.filter);
  });

  refreshSummary();
}
