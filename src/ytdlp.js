'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const config = require('./config');

// Windowsにはプロセスグループがなく、子プロセスの停止にtaskkillを使う
const IS_WINDOWS = process.platform === 'win32';
// 想定外に巨大な出力からメモリを守る上限
const MAX_STDOUT_BYTES = 50 * 1024 * 1024;

/** 全呼び出しに共通するyt-dlp引数 */
function commonArgs() {
  // YouTubeのプレーヤーJSの解析にNodeを使う (yt-dlpの要件)
  const args = ['--js-runtimes', 'node'];
  if (config.FFMPEG_PATH) args.push('--ffmpeg-location', config.FFMPEG_PATH);
  if (config.NO_CHECK_CERTIFICATES) args.push('--no-check-certificates');
  if (fs.existsSync(config.COOKIES_PATH)) args.push('--cookies', config.COOKIES_PATH);
  return args;
}

/** ダウンロード (本体) にだけ付ける速度関連の引数 */
function downloadTuning() {
  const args = ['--concurrent-fragments', String(config.FRAGMENTS)];
  if (config.DOWNLOADER === 'aria2c') {
    // aria2cの -x: 接続数 / -s: 分割数 / -k: 分割の最小サイズ
    const n = config.ARIA2C_CONNECTIONS;
    // --downloaderにはフルパスも渡せる。--downloader-argsの接頭辞は実行ファイルの名前ではなく "aria2c"
    args.push('--downloader', config.ARIA2C_PATH, '--downloader-args', `aria2c:-x ${n} -s ${n} -k 1M`);
  }
  return [...args, ...config.EXTRA_ARGS];
}

/** 簡易セマフォ: yt-dlpの同時起動数を制限する */
class Semaphore {
  constructor(limit) {
    this.free = limit;
    this.waiters = [];
  }
  async acquire() {
    if (this.free > 0) {
      this.free--;
      return;
    }
    await new Promise((resolve) => this.waiters.push(resolve));
  }
  release() {
    const next = this.waiters.shift();
    if (next) next();
    else this.free++;
  }
}

const metadataSemaphore = new Semaphore(config.METADATA_CONCURRENCY);

// stderrの最後の行 (yt-dlpは原因を最後に出す)
const lastLine = (text) => text.trim().split('\n').filter(Boolean).pop() || '';

// 起動失敗 (コマンドが無い) を利用者向けの文言にする
function friendlySpawnError(err) {
  return err.code === 'ENOENT'
    ? new Error(`yt-dlpが見つかりません (YTDLP_PATHを確認してください: ${config.YTDLP_PATH})`)
    : err;
}

// yt-dlpを実行してstdoutを返す。タイムアウトや出力過多は強制終了して失敗にする
function exec(args, timeoutMs) {
  return new Promise((resolve, reject) => {
    const child = spawn(config.YTDLP_PATH, args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    let settled = false;

    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) {
        child.kill();
        reject(err);
      } else {
        resolve(value);
      }
    };
    const timer = setTimeout(() => finish(new Error('yt-dlpがタイムアウトしました')), timeoutMs);

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
      if (stdout.length > MAX_STDOUT_BYTES) finish(new Error('yt-dlpの出力が大きすぎます'));
    });
    // 読み捨てるとパイプが詰まるので消費する。必要なのは末尾だけ
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk).slice(-4000);
    });
    child.on('error', (err) => finish(friendlySpawnError(err)));
    child.on('close', (code) => {
      if (code === 0) finish(null, stdout);
      else finish(new Error(lastLine(stderr).replace(/^ERROR:\s*/, '') || `yt-dlpが異常終了しました (code ${code})`));
    });
  });
}

/** メタデータ取得用: 同時実行数を制限し、タイムアウトを付けて実行してstdoutを返す */
async function runMetadata(args, timeoutMs = config.METADATA_TIMEOUT_MS) {
  await metadataSemaphore.acquire();
  try {
    return await exec([...commonArgs(), ...args], timeoutMs);
  } finally {
    metadataSemaphore.release();
  }
}

/** ダウンロード用の子プロセスを起動する (プロセスグループごと止められるようdetached) */
function spawnDownload(args) {
  return spawn(config.YTDLP_PATH, [...commonArgs(), ...args], {
    detached: !IS_WINDOWS,
    windowsHide: true,
    // パイプ越しだと出力がまとめて届き、進捗が終了間際にしか見えないため、即時出力にする
    env: { ...process.env, PYTHONUNBUFFERED: '1' },
  });
}

/** 子プロセスを孫プロセス(ffmpeg等)ごと終了させる */
function killTree(child) {
  if (!child || !child.pid) return;
  if (IS_WINDOWS) {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    return;
  }
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    try { child.kill('SIGTERM'); } catch { /* 既に終了 */ }
  }
}

// コマンドを実行して出力の先頭行を返す。実行できなければnull
function probe(command, args) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { windowsHide: true });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.on('error', () => resolve(null));
    child.on('close', (code) => resolve(code === 0 ? out.trim().split('\n')[0] : null));
  });
}

// ffmpegの実行ファイル。FFMPEG_PATHはフォルダでも実行ファイルでもよい (yt-dlpの--ffmpeg-locationと同じ)
function ffmpegCommand() {
  const location = config.FFMPEG_PATH;
  if (!location) return 'ffmpeg';
  try {
    if (fs.statSync(location).isDirectory()) return path.join(location, IS_WINDOWS ? 'ffmpeg.exe' : 'ffmpeg');
  } catch { /* 存在しないパスは、そのまま起動に失敗させる */ }
  return location;
}

/** 起動時に必要ツールの有無を確認する */
async function checkTools() {
  const [ytdlp, ffmpeg, aria2c] = await Promise.all([
    probe(config.YTDLP_PATH, ['--version']),
    probe(ffmpegCommand(), ['-version']),
    probe(config.ARIA2C_PATH, ['--version']),
  ]);
  return { ytdlp, ffmpeg: Boolean(ffmpeg), aria2c: Boolean(aria2c) };
}

module.exports = { commonArgs, downloadTuning, runMetadata, spawnDownload, ffmpegCommand, killTree, checkTools };