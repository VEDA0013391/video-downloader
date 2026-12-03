'use strict';

const fs = require('fs');

// ws の readyState: OPEN
const WS_OPEN = 1;

/** 切断済みソケットへ送っても例外にしない (DL 中にタブを閉じても落ちないように) */
function safeSend(ws, message) {
  if (!ws || ws.readyState !== WS_OPEN) return false;
  try {
    ws.send(JSON.stringify(message));
    return true;
  } catch {
    return false;
  }
}

/** ディレクトリを削除する (Windows のロック対策でリトライ付き)。失敗は無視 */
function removeDir(dir) {
  if (!dir) return;
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch (err) {
    console.warn(`削除に失敗しました (${dir}): ${err.message}`);
  }
}

/** ユーザー入力に起因するエラー (HTTP 400 にする) */
class UserError extends Error {}

module.exports = { safeSend, removeDir, UserError };
