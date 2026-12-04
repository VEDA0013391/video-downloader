'use strict';

const http = require('http');
const config = require('./src/config');
const { createApp } = require('./src/http');
const { attachWebSocket } = require('./src/websocket');
const { DownloadManager } = require('./src/downloadManager');
const { checkTools } = require('./src/ytdlp');

const manager = new DownloadManager();

// 保存先・作業フォルダを用意できないなら起動しない
try {
  manager.init();
} catch (err) {
  console.error(`保存先・作業フォルダを用意できません (${config.OUTPUT_DIR || config.TMP_DIR}): ${err.message}`);
  process.exit(1);
}

// 外部ツールの有無は起動時に確認する。画面にも /api/config 経由で伝える
const toolsStatus = checkTools();
toolsStatus.then(({ ytdlp, ffmpeg, aria2c }) => {
  // aria2c が指定されていても無ければ標準のダウンローダーに戻す
  if (config.DOWNLOADER === 'aria2c' && !aria2c) {
    console.warn(`⚠ aria2c が見つかりません (${config.ARIA2C_PATH})。標準のダウンローダーを使います`);
    config.DOWNLOADER = '';
  }
  console.log(`保存先: ${config.OUTPUT_DIR || 'ブラウザ経由 (一時フォルダ)'} / 並列動画数 ${config.MAX_CONCURRENT_DOWNLOADS} / 並列断片 ${config.FRAGMENTS} / ダウンローダー ${config.DOWNLOADER ? `aria2c (${config.ARIA2C_PATH})` : '標準'}`);
  if (ytdlp) console.log(`yt-dlp ${ytdlp}`);
  else console.warn(`⚠ yt-dlp が見つかりません (YTDLP_PATH=${config.YTDLP_PATH})`);
  if (!ffmpeg) console.warn('⚠ ffmpeg が見つかりません。動画の結合・音声変換ができません');
});

// HTTP と WebSocket (/ws) は同じサーバーで受ける
const server = http.createServer(createApp({ toolsStatus }));
attachWebSocket(server, manager);

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') console.error(`ポート ${config.PORT} は既に使用されています (PORT 環境変数で変更できます)`);
  else console.error('サーバーエラー:', err);
  process.exit(1);
});

server.listen(config.PORT, config.HOST, () => {
  console.log(`起動しました: http://${config.HOST}:${config.PORT}`);
});

// 終了時は yt-dlp の子プロセスと作業フォルダを片付ける (二重実行は防ぐ)
let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  manager.shutdown();
  server.close();
  process.exit(code);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
// Promise の拒否はログだけ残して継続、想定外の例外は後始末して終了する
process.on('unhandledRejection', (reason) => console.error('unhandledRejection:', reason));
process.on('uncaughtException', (err) => {
  console.error('uncaughtException:', err);
  shutdown(1);
});
