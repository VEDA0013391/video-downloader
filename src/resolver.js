'use strict';

const config = require('./config');
const { runMetadata } = require('./ytdlp');
const { UserError } = require('./util');
const {
  watchUrl, playlistUrl, isVideoId, isPlaylistId, toHttpUrl, parseInput,
} = require('./urls');

// 非公開・削除済みの動画は題名だけがプレイリストに残るので、一覧から除く
const UNAVAILABLE_TITLE_RE = /^\[(Private|Deleted) video\]$/i;

// 画面に出す 1 件分の情報: { url, title, duration, uploader, thumbnail, needsInfo }
// needsInfo: 追加後に /api/video-info で詳細を取りに行くか。YouTube の単一動画だけが true
// (追加を即時にするため、題名などは後から補う)

const youtubeThumbnail = (videoId) => `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;
const finiteOrNull = (value) => (Number.isFinite(value) ? value : null);

// サムネイルは https のものだけ使う (CSP の img-src と、混在コンテンツを避けるため)
function httpsUrlOrNull(value) {
  const url = typeof value === 'string' ? toHttpUrl(value) : null;
  return url && url.protocol === 'https:' ? url.href : null;
}

/** yt-dlp が返したエラーを利用者向けに整える */
function explain(err) {
  if (/Unsupported URL/i.test(err.message)) {
    return new UserError('このURLには対応していません (yt-dlp が対応していないサイトです)');
  }
  return err;
}

// yt-dlp の出力が JSON でないときは、原因の分かる文言で失敗させる
function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('yt-dlp の出力を解析できませんでした');
  }
}

/**
 * ダウンロード対象の URL を決める (不正なら UserError)。
 * YouTube は動画 ID を検証して組み直し、他のサイトは http(s) の URL をそのまま使う。
 * yt-dlp には必ずこの結果を渡す。
 */
function toTarget(raw) {
  const input = parseInput(raw);
  if (!input) throw new UserError('無効なURLです');

  if (input.site === 'youtube') {
    if (!input.videoId) throw new UserError('動画のURLを指定してください');
    return watchUrl(input.videoId);
  }
  if (config.YOUTUBE_ONLY) throw new UserError('このサーバーはYouTubeのみに設定されています');
  return input.href;
}

// YouTube は動画 ID が分かるので、情報取得を省いた高速経路を持つ

// プレイリストの 1 件から画面用の項目を作る。サムネイルは ID から組み立てる
const toYouTubeItem = (entry, titlePrefix = '') => ({
  url: watchUrl(entry.id),
  title: `${titlePrefix}${entry.title || `Video ${entry.id}`}`,
  duration: finiteOrNull(entry.duration),
  uploader: entry.channel || entry.uploader || '',
  thumbnail: youtubeThumbnail(entry.id),
  needsInfo: false,
});

// --dump-json は 1 行 1 件の JSON。壊れた行は無視する
function parseJsonLines(text) {
  const entries = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      entries.push(JSON.parse(line));
    } catch { /* 壊れた行は無視 */ }
  }
  return entries;
}

// プレイリストの動画を一覧にする。--flat-playlist なので各動画の詳細は取らず速い
async function fetchYouTubePlaylist(playlistId, titlePrefix = '') {
  const output = await runMetadata([
    '--flat-playlist', '--dump-json',
    '--playlist-end', String(config.MAX_PLAYLIST_ITEMS),
    '--', playlistUrl(playlistId),
  ]);
  return parseJsonLines(output)
    .filter((e) => isVideoId(e.id) && !UNAVAILABLE_TITLE_RE.test(e.title || ''))
    .map((e) => toYouTubeItem(e, titlePrefix));
}

// チャンネルの「プレイリスト」タブにあるプレイリストの一覧
async function fetchYouTubeChannelPlaylists(channelUrl) {
  const output = await runMetadata(['--flat-playlist', '--dump-json', '--', channelUrl]);
  return parseJsonLines(output)
    .filter((e) => isPlaylistId(e.id))
    .slice(0, config.MAX_CHANNEL_PLAYLISTS)
    .map((e) => ({ id: e.id, title: e.title || `Playlist ${e.id}` }));
}

// 入力の種類で分岐する: チャンネルのプレイリスト一覧 / プレイリスト / 単一動画
async function resolveYouTube(input) {
  if (input.isChannelPlaylists) {
    const playlists = await fetchYouTubeChannelPlaylists(input.channelUrl);
    if (playlists.length === 0) throw new UserError('プレイリストが見つかりません');

    const results = await Promise.allSettled(
      playlists.map((p) => fetchYouTubePlaylist(p.id, `[${p.title}] `)),
    );
    // 失敗したプレイリストがあっても取得できた分は返し、failed で画面に知らせる
    const seen = new Set();
    const items = [];
    let failed = 0;
    for (const result of results) {
      if (result.status === 'rejected') {
        failed++;
        console.warn('プレイリスト取得エラー:', result.reason.message);
        continue;
      }
      for (const item of result.value) {
        if (seen.has(item.url)) continue; // 複数プレイリストに含まれる動画は1回だけ
        seen.add(item.url);
        items.push(item);
      }
    }
    if (items.length === 0) throw new UserError('取得できる動画がありませんでした');
    return { kind: 'channel', items, failed };
  }

  // list= 付き (ラジオミックス RD* を除く) はプレイリスト全体を展開する
  if (input.playlistId && !input.playlistId.startsWith('RD')) {
    const items = await fetchYouTubePlaylist(input.playlistId);
    if (items.length === 0) throw new UserError('プレイリストが空です');
    return { kind: 'playlist', items, failed: 0 };
  }

  if (input.videoId) {
    // すぐ追加できるよう情報取得は省き、題名などは追加後に補完する
    const item = {
      url: watchUrl(input.videoId),
      title: `Video ${input.videoId}`,
      duration: null,
      uploader: '',
      thumbnail: youtubeThumbnail(input.videoId),
      needsInfo: true,
    };
    return { kind: 'video', items: [item], failed: 0 };
  }

  throw new UserError('動画またはプレイリストのURLを指定してください');
}

// YouTube 以外はサイトごとの違いを yt-dlp が吸収する。単一かプレイリストかの判定も yt-dlp に任せる

// yt-dlp の 1 件分の JSON から画面用の項目を作る。URL は http(s) のものだけ採用する
function toGenericItem(entry, fallbackUrl) {
  if (!entry || entry._type === 'playlist') return null; // 入れ子のプレイリストは対象外
  const pageUrl = toHttpUrl(entry.webpage_url || '') || toHttpUrl(entry.url || '') || (fallbackUrl && toHttpUrl(fallbackUrl));
  if (!pageUrl) return null;

  const thumbnail = httpsUrlOrNull(entry.thumbnail) || httpsUrlOrNull(entry.thumbnails?.at(-1)?.url);
  return {
    url: pageUrl.href,
    title: entry.title || pageUrl.hostname,
    duration: finiteOrNull(entry.duration),
    uploader: entry.uploader || entry.channel || entry.creator || '',
    thumbnail,
    needsInfo: false,
  };
}

// --dump-single-json は、単一動画なら動画の情報、プレイリストなら entries を持つ 1 つの JSON を返す。
// 単一動画は題名などもここで取れるので、needsInfo は不要
async function resolveGeneric(href) {
  let output;
  try {
    output = await runMetadata(
      ['--flat-playlist', '--dump-single-json', '--playlist-end', String(config.MAX_PLAYLIST_ITEMS), '--', href],
      config.RESOLVE_TIMEOUT_MS,
    );
  } catch (err) {
    throw explain(err);
  }

  const info = parseJson(output);
  if (info._type === 'playlist') {
    const items = (info.entries || []).map((e) => toGenericItem(e)).filter(Boolean);
    if (items.length === 0) throw new UserError('プレイリストが空です');
    return { kind: 'playlist', items, failed: 0 };
  }

  const item = toGenericItem(info, href);
  if (!item) throw new UserError('動画の情報を取得できませんでした');
  return { kind: 'video', items: [item], failed: 0 };
}

/** 入力 URL をダウンロード対象のリストに展開する */
async function resolveInput(raw) {
  const input = parseInput(raw);
  if (!input) throw new UserError('正しいURLを入力してください (http または https)');

  if (input.site === 'youtube') return resolveYouTube(input);
  if (config.YOUTUBE_ONLY) throw new UserError('このサーバーはYouTubeのみに設定されています');
  return resolveGeneric(input.href);
}

// 動画情報のキャッシュ。同じ動画を繰り返し追加しても yt-dlp を再実行しない
const infoCache = new Map();

// 単一動画の題名・長さ・投稿者を取る (YouTube の追加後の補完用)
async function getVideoInfo(raw) {
  const target = toTarget(raw);

  const cached = infoCache.get(target);
  if (cached && cached.expires > Date.now()) return cached.value;

  let output;
  try {
    output = await runMetadata(['--dump-json', '--no-playlist', '--no-download', '--', target]);
  } catch (err) {
    throw explain(err);
  }
  const info = parseJson(output.trim().split('\n')[0]);
  const value = {
    title: info.title || target,
    duration: finiteOrNull(info.duration),
    uploader: info.uploader || info.channel || info.creator || '',
  };

  if (infoCache.size >= config.VIDEO_INFO_CACHE_MAX) {
    infoCache.delete(infoCache.keys().next().value); // 最古のものを破棄
  }
  infoCache.set(target, { value, expires: Date.now() + config.VIDEO_INFO_CACHE_TTL_MS });
  return value;
}

module.exports = { resolveInput, getVideoInfo, toTarget };
