'use strict';

const path = require('path');
const { loadEnvFile } = require('./env');

const ROOT = path.resolve(__dirname, '..');
const GB = 1024 ** 3;

// プロジェクト直下の .env を読む。以降の process.env への参照より前に行うこと
loadEnvFile(path.join(ROOT, '.env'));

// 保存先 (OUTPUT_DIR) を指定すると、ブラウザを経由せずそのフォルダへ直接保存する。
// 作業フォルダは起動時・終了時に中身を消すので、必ず専用のサブフォルダにする。
// 保存先の配下に置けば、完了後の移動が同一ボリュームの rename だけで済む。
const OUTPUT_DIR = process.env.OUTPUT_DIR ? path.resolve(process.env.OUTPUT_DIR) : '';
const TMP_DIR = OUTPUT_DIR
  ? path.join(OUTPUT_DIR, '.downloader-tmp')
  : path.join(process.env.TMP_DIR ? path.resolve(process.env.TMP_DIR) : ROOT, process.env.TMP_DIR ? 'youtube-downloader-tmp' : 'tmp');

// 環境変数の数値。不正または 0 以下なら既定値 (toFloat は 0 を許可)
const toInt = (value, fallback) => {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};
const toFloat = (value, fallback) => {
  const n = Number.parseFloat(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

module.exports = {
  // ローカル専用。外部に公開しない (security.js の検証もこの前提)
  HOST: '127.0.0.1',
  PORT: toInt(process.env.PORT, 3020),

  // 外部ツール (PATH 上にあれば指定不要)
  YTDLP_PATH: process.env.YTDLP_PATH || 'yt-dlp',
  FFMPEG_PATH: process.env.FFMPEG_PATH || '',
  COOKIES_PATH: process.env.COOKIES_PATH || path.join(ROOT, 'cookie.txt'),
  NO_CHECK_CERTIFICATES: process.env.NO_CHECK_CERTIFICATES === 'true',

  // true で YouTube 以外の URL を拒否する
  YOUTUBE_ONLY: process.env.YOUTUBE_ONLY === 'true',

  PUBLIC_DIR: path.join(ROOT, 'public'),
  OUTPUT_DIR,
  TMP_DIR,

  // 速度まわり。FRAGMENTS は断片形式のみ有効、aria2c は単一ファイル向け
  FRAGMENTS: toInt(process.env.FRAGMENTS, 4),               // 断片形式 (HLS/DASH) の並列取得数
  // aria2c を使うのは、DOWNLOADER=aria2c か、ARIA2C_PATH の指定があるとき
  DOWNLOADER: process.env.DOWNLOADER === 'aria2c' || process.env.ARIA2C_PATH ? 'aria2c' : '',
  // PATH に無い場合 (Windows の winget など) はフルパスで指定する
  ARIA2C_PATH: process.env.ARIA2C_PATH || 'aria2c',
  ARIA2C_CONNECTIONS: Math.min(toInt(process.env.ARIA2C_CONNECTIONS, 8), 16),
  EXTRA_ARGS: (process.env.YTDLP_EXTRA_ARGS || '').split(/\s+/).filter(Boolean), // 実験用: yt-dlp へそのまま渡す
  LOG_TIMING: process.env.LOG_TIMING === 'true',

  // ダウンロード制御
  MAX_CONCURRENT_DOWNLOADS: toInt(process.env.MAX_WORKERS, 4),
  // 全接続を合わせた待機ジョブの上限
  MAX_QUEUE_SIZE: 300,
  // 空き容量がこれ未満の間は新しいダウンロードを待機させる
  RESERVED_SPACE_BYTES: toFloat(process.env.RESERVED_SPACE_GB, 5) * GB,
  // ブラウザ経由モードで、完了ファイルを残す時間
  FILE_TTL_MS: 30 * 60 * 1000,
  DISK_RETRY_INTERVAL_MS: 5000,

  // メタデータ取得 (プレイリスト・動画情報)
  // yt-dlp をメタデータ取得で同時に起動する上限
  METADATA_CONCURRENCY: 4,
  METADATA_TIMEOUT_MS: 60 * 1000,
  // YouTube 以外のサイトは展開に時間がかかることがある
  RESOLVE_TIMEOUT_MS: 90 * 1000,
  MAX_PLAYLIST_ITEMS: 500,
  MAX_CHANNEL_PLAYLISTS: 100,
  VIDEO_INFO_CACHE_TTL_MS: 10 * 60 * 1000,
  VIDEO_INFO_CACHE_MAX: 200,

  // 受け付けるメッセージは小さな JSON だけなので上限を絞る
  WS_MAX_PAYLOAD: 16 * 1024,
  // 応答のない接続を検出する間隔
  WS_HEARTBEAT_MS: 30 * 1000,
};
