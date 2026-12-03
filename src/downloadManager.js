'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');
const { getFormat } = require('./formats');
const { toTarget } = require('./resolver');
const { spawnDownload, killTree, downloadTuning } = require('./ytdlp');
const { safeSend, removeDir, UserError } = require('./util');

// 完了後の成果物一覧から除く途中経過ファイル
const TEMP_EXTENSIONS = new Set(['.part', '.ytdl', '.temp', '.tmp']);
// 後処理 (結合・音声変換) の開始を示す yt-dlp の出力行
const POST_PROCESS_RE = /^\[(Merger|ExtractAudio|VideoConvertor|Fixup\w*)\]/;
// --progress-template の先頭に付ける目印。この行から進捗を読む
const PROGRESS_PREFIX = '[prog]';
// aria2c 利用時は yt-dlp が aria2c 自身の進捗行をそのまま出す。
// 例: "[#905f9b 7.5MiB/23MiB(32%) CN:8 DL:7.7MiB ETA:2s]"
const ARIA2C_PROGRESS_RE = /^\[#\w+\s+\S+\/\S+\((\d+)%\)/;

/**
 * ダウンロードのキューと実行を管理する。
 *
 * ジョブの状態遷移:
 *   queued -> running -> done | error | stopped
 *   queued -> stopped
 *
 * ジョブは接続 (ws.jobs: Map<クライアントID, job>) に紐づく。
 * クライアントIDは接続内でのみ意味を持つため、複数タブ間で衝突しない。
 */
class DownloadManager {
  constructor() {
    // queue: 順番待ちのジョブ / running: yt-dlp が動いているジョブ
    this.queue = [];
    this.running = new Set();
    this.retryTimer = null;
  }

  init() {
    removeDir(config.TMP_DIR); // 前回の残骸 (クラッシュ時など) を一掃。TMP_DIR は専用フォルダ
    fs.mkdirSync(config.TMP_DIR, { recursive: true }); // OUTPUT_DIR 指定時はその配下に作られる

    // ディスク容量待ちのキューを定期的に再評価する
    this.retryTimer = setInterval(() => {
      if (this.queue.length > 0) this._pump();
    }, config.DISK_RETRY_INTERVAL_MS);
    this.retryTimer.unref();
  }

  // 以下は websocket.js から呼ぶ

  // 入力を検証してキューに積む。検証に失敗したら、その id にエラーを返す
  enqueue(ws, { id, url, format }) {
    const reject = (message) => safeSend(ws, { type: 'error', id, message });

    if (!Number.isSafeInteger(id) || id < 0) return reject('無効なリクエストIDです');
    const fmt = getFormat(format);
    if (!fmt) return reject('無効な形式です');
    let target;
    try {
      target = toTarget(url);
    } catch (err) {
      return reject(err instanceof UserError ? err.message : '無効なURLです');
    }

    const existing = ws.jobs.get(id);
    if (existing) {
      if (existing.state !== 'done') return reject('既に処理中です');
      this._discard(existing); // 完了済みの再ダウンロード
    }
    if (this.queue.length >= config.MAX_QUEUE_SIZE) return reject('キューが満杯です。しばらくお待ちください');

    // ws.jobs のキーはクライアントが付けた id (接続内でのみ一意)
    const job = {
      id, ws, fmt,
      videoUrl: target,
      streams: fmt.streams, // 実際の本数は yt-dlp の出力から更新する
      state: 'queued',
      child: null, dir: null, dirName: null, expiry: null,
      stderrTail: '', stdoutBuffer: '',
      destinations: 0, progress: 0, processing: false, waitingNotified: false,
      // 計測用 (準備 = 起動〜最初の進捗、転送 = 最初〜最後の進捗、後処理 = 最後の進捗〜終了)
      t0: 0, tFirst: null, tLast: null, tClose: 0, stageBytes: [],
    };
    ws.jobs.set(id, job);
    this.queue.push(job);
    safeSend(ws, { type: 'queued', id });
    this._pump();
  }

  // 個別の停止。待機中なら取り除くだけ、実行中なら yt-dlp を止める
  stop(ws, id) {
    const job = ws.jobs.get(id);
    if (!job) return;

    if (job.state === 'queued') {
      this.queue.splice(this.queue.indexOf(job), 1);
    } else if (job.state === 'running') {
      killTree(job.child); // ディレクトリ削除は close ハンドラで行う
    } else {
      return; // done / 終了済みは何もしない
    }
    job.state = 'stopped';
    ws.jobs.delete(id);
    safeSend(ws, { type: 'stopped', id });
  }

  /** 接続が切れたとき: 待機・実行中のジョブを止める。完了済みファイルは期限まで残す */
  dropConnection(ws) {
    for (const job of [...ws.jobs.values()]) {
      if (job.state === 'queued') {
        this.queue.splice(this.queue.indexOf(job), 1);
        job.state = 'stopped';
      } else if (job.state === 'running') {
        killTree(job.child);
        job.state = 'stopped';
      }
    }
    ws.jobs.clear();
  }

  // 終了時: 実行中の yt-dlp を止めて、作業フォルダを消す
  shutdown() {
    clearInterval(this.retryTimer);
    for (const job of this.running) killTree(job.child);
    removeDir(config.TMP_DIR);
  }

  // 以下は内部処理

  // 空きがあれば待機中のジョブを開始する。容量不足なら開始せず、待機中であることだけ通知する
  _pump() {
    while (this.running.size < config.MAX_CONCURRENT_DOWNLOADS && this.queue.length > 0) {
      if (!hasDiskSpace()) {
        this._notifyWaiting();
        return;
      }
      this._start(this.queue.shift());
    }
  }

  _notifyWaiting() {
    for (const job of this.queue) {
      if (job.waitingNotified) continue; // 通知は1ジョブにつき1回だけ
      job.waitingNotified = true;
      safeSend(job.ws, { type: 'waiting', id: job.id });
    }
  }

  // yt-dlp を起動し、出力の監視と終了時の処理を設定する
  _start(job) {
    job.state = 'running';
    job.t0 = Date.now();
    job.dirName = crypto.randomBytes(12).toString('hex');
    job.dir = path.join(config.TMP_DIR, job.dirName);
    this.running.add(job);

    try {
      fs.mkdirSync(job.dir, { recursive: true });
    } catch (err) {
      console.error('作業ディレクトリの作成に失敗:', err.message);
      return this._fail(job, '作業ディレクトリを作成できませんでした');
    }

    // --no-playlist: 展開は resolver で済んでいるので 1 本だけ取る
    // --newline と --progress-template: 進捗を 1 行ずつ機械的に読むため
    // --windows-filenames と --trim-filenames: どの OS でも安全で、長すぎないファイル名にする
    // --no-mtime: 更新日時を元動画ではなく保存した時刻にする
    const args = [
      '--no-playlist', '--newline', '--no-mtime',
      '--windows-filenames', '--trim-filenames', '150',
      '--progress-template',
      `download:${PROGRESS_PREFIX} %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s`,
      '-P', job.dir,
      '-o', '%(title)s.%(ext)s',
      ...downloadTuning(),
      ...job.fmt.args,
      '--', job.videoUrl,
    ];

    const child = spawnDownload(args);
    job.child = child;
    safeSend(job.ws, { type: 'start', id: job.id });

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => this._onStdout(job, chunk));
    child.stderr.on('data', (chunk) => {
      job.stderrTail = (job.stderrTail + chunk).slice(-4000); // 読み捨てるとパイプが詰まるため必ず消費する
    });

    // 起動できなかった場合 (close は来ないことがある)
    child.on('error', (err) => {
      if (job.state !== 'running') return;
      const message = err.code === 'ENOENT'
        ? 'yt-dlp が見つかりません (YTDLP_PATH を確認してください)'
        : 'ダウンロードを開始できませんでした';
      console.error('yt-dlp 起動エラー:', err.message);
      this._fail(job, message);
    });

    // 終了時の処理。停止済み (stopped) は通知済みなので、作業フォルダを消すだけ。
    // スロットはプロセスが実際に終わったこの時点で空ける
    child.on('close', (code) => {
      this.running.delete(job);
      if (job.state === 'stopped') {
        removeDir(job.dir);
      } else if (job.state === 'running') {
        job.tClose = Date.now();
        if (code === 0) this._complete(job);
        else this._fail(job, summarizeError(job.stderrTail));
      }
      this._pump();
    });
  }

  // yt-dlp の出力を 1 行ずつ解釈する (進捗、ストリーム数、後処理の開始)。
  // 行の途中で chunk が切れることがあるので、末尾の未完成行は次回に持ち越す
  _onStdout(job, chunk) {
    if (job.state !== 'running') return; // 停止後に届く残りの出力は無視
    const lines = (job.stdoutBuffer + chunk).split(/\r\n|\n|\r/);
    job.stdoutBuffer = lines.pop();
    for (const raw of lines) {
      const line = raw.trim();
      const aria2c = ARIA2C_PROGRESS_RE.exec(line);
      if (line.startsWith(PROGRESS_PREFIX)) this._onProgress(job, line);
      else if (aria2c) this._applyProgress(job, Number(aria2c[1]) / 100, null);
      else if (line.startsWith('[download] Destination:')) job.destinations++;
      else if (line.startsWith('[info]') && /Downloading \d+ format\(s\):/.test(line)) {
        // 例: "Downloading 2 format(s): 137+140" は映像+音声の 2 本。結合しなければ 1 本。
        // 本数を誤ると進捗が 50% で止まるため、実際の出力で上書きする
        const spec = line.split('format(s):')[1].trim().split(/\s/)[0];
        job.streams = Math.max(1, spec.split('+').length);
      } else if (POST_PROCESS_RE.test(line) && !job.processing) {
        job.processing = true;
        safeSend(job.ws, { type: 'processing', id: job.id });
      }
    }
  }

  // "[prog] 取得済み 全体 推定" の 1 行から進捗を求める
  _onProgress(job, line) {
    const [downloaded, total, estimate] = line.slice(PROGRESS_PREFIX.length).trim().split(/\s+/).map(Number);
    const size = total > 0 ? total : estimate;
    if (!(downloaded >= 0) || !(size > 0)) return;
    this._applyProgress(job, Math.min(downloaded / size, 1), downloaded);
  }

  /**
   * ストリームごとの進捗 (0-1) を、全体の進捗 (0-99%) に換算して通知する。値は単調増加。
   * downloaded: 取得済みバイト数 (aria2c の進捗行のように不明な場合は null)
   */
  _applyProgress(job, fraction, downloaded) {
    const streams = job.streams;
    const index = Math.min(Math.max(job.destinations - 1, 0), streams - 1);

    const now = Date.now();
    job.tFirst ??= now;
    job.tLast = now;
    if (downloaded !== null) job.stageBytes[index] = Math.max(job.stageBytes[index] || 0, downloaded);

    const overall = Math.min(Math.floor(((index + fraction) / streams) * 100), 99);
    if (overall > job.progress) {
      job.progress = overall;
      safeSend(job.ws, { type: 'progress', id: job.id, percentage: overall });
    }
  }

  /** 所要時間の内訳 (秒) と平均転送速度 (bytes/秒)。画面の「準備/転送/後処理」表示の元 */
  _stats(job) {
    const sec = (ms) => Math.round(ms / 100) / 10;
    if (job.tFirst === null) return { prepareSec: sec(job.tClose - job.t0), transferSec: 0, postSec: 0, bytes: 0, speed: 0 };

    const transferMs = job.tLast - job.tFirst;
    const bytes = job.stageBytes.reduce((sum, n) => sum + (n || 0), 0);
    return {
      prepareSec: sec(job.tFirst - job.t0),
      transferSec: sec(transferMs),
      postSec: sec(job.tClose - job.tLast),
      bytes,
      speed: transferMs >= 1000 ? Math.round(bytes / (transferMs / 1000)) : 0, // 1 秒未満は誤差が大きいので出さない
    };
  }

  // 成功時の処理。成果物を確認し、保存先モードなら移動、ブラウザ経由なら配信用の URL を作る
  _complete(job) {
    let files = [];
    try {
      files = fs.readdirSync(job.dir).filter((f) => !TEMP_EXTENSIONS.has(path.extname(f).toLowerCase()));
    } catch { /* 下で失敗扱い */ }
    if (files.length === 0) return this._fail(job, '出力ファイルが見つかりませんでした');

    const toFolder = Boolean(config.OUTPUT_DIR);
    let delivered;
    if (toFolder) {
      try {
        delivered = moveToOutputDir(job.dir, files);
      } catch (err) {
        console.error('保存先への移動に失敗:', err.message);
        return this._fail(job, '保存先へファイルを移動できませんでした');
      }
    } else {
      delivered = files.map((fileName) => ({
        fileName,
        fileUrl: `/download/${job.dirName}/${encodeURIComponent(fileName)}`,
      }));
    }

    const stats = this._stats(job);
    if (config.LOG_TIMING) {
      const mbps = stats.speed ? `${(stats.speed / 1048576).toFixed(1)}MB/s` : '-';
      console.log(`[timing] #${job.id} ${job.videoUrl} prepare=${stats.prepareSec}s transfer=${stats.transferSec}s (${mbps}) post=${stats.postSec}s`);
    }

    job.state = 'done';
    safeSend(job.ws, { type: 'complete', id: job.id, files: delivered, stats });

    if (toFolder) {
      this._discard(job); // 作業フォルダを消し、ジョブの記録を解放する (保存先のファイルは残る)
    } else {
      // ブラウザ経由: 一定時間後に削除。スロットは close 時点で解放済み
      job.expiry = setTimeout(() => this._discard(job), config.FILE_TTL_MS);
      job.expiry.unref();
    }
  }

  // 失敗時の処理。作業フォルダを消し、クライアントへ通知して、次のジョブを進める
  _fail(job, message) {
    job.state = 'error';
    this.running.delete(job);
    removeDir(job.dir);
    if (job.ws.jobs.get(job.id) === job) job.ws.jobs.delete(job.id);
    safeSend(job.ws, { type: 'error', id: job.id, message });
    this._pump();
  }

  // 完了済みジョブの片付け (作業フォルダの削除と記録の解放)
  _discard(job) {
    clearTimeout(job.expiry);
    removeDir(job.dir);
    if (job.ws.jobs.get(job.id) === job) job.ws.jobs.delete(job.id);
  }
}

/** 作業フォルダから保存先へ移す。同じボリューム内なので通常はコピーなしで一瞬 */
function moveToOutputDir(sourceDir, files) {
  return files.map((name) => {
    const source = path.join(sourceDir, name);
    const target = uniquePath(config.OUTPUT_DIR, name);
    try {
      fs.renameSync(source, target);
    } catch (err) {
      if (err.code !== 'EXDEV') throw err; // 別ボリュームのときだけコピーして削除
      fs.copyFileSync(source, target);
      fs.unlinkSync(source);
    }
    return { fileName: path.basename(target), savedPath: target };
  });
}

/** 同名ファイルがあれば「名前 (1).拡張子」のようにずらす (上書きしない) */
function uniquePath(dir, name) {
  const ext = path.extname(name);
  const base = path.basename(name, ext);
  let candidate = path.join(dir, name);
  for (let n = 1; fs.existsSync(candidate); n++) candidate = path.join(dir, `${base} (${n})${ext}`);
  return candidate;
}

// 空き容量が RESERVED_SPACE_BYTES を超えているか。調べられない環境では制限しない
function hasDiskSpace() {
  // statfsSync は Node 18.15 以降
  if (typeof fs.statfsSync !== 'function') return true;
  try {
    const stats = fs.statfsSync(config.TMP_DIR);
    return stats.bavail * stats.bsize > config.RESERVED_SPACE_BYTES;
  } catch {
    return true;
  }
}

/** yt-dlp の stderr 末尾から利用者向けの短いメッセージを作る (詳細はログへ) */
function summarizeError(stderr) {
  const lines = stderr.trim().split('\n').filter(Boolean);
  if (lines.length > 0) console.error('yt-dlp error:', lines.slice(-3).join(' | '));
  const last = lines.filter((l) => l.startsWith('ERROR:')).pop();
  return last ? last.replace(/^ERROR:\s*(\[[^\]]+\]\s*)?/, '').slice(0, 200) : 'yt-dlpがエラーを返しました';
}

module.exports = { DownloadManager };
