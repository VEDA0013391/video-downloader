'use strict';

// URL の解析 (副作用なし。テストは tests/urls.test.js)。
// - http(s) だけを受け付ける (file: などは拒否)
// - YouTube は動画 ID・プレイリスト ID まで解析する
// - それ以外のサイトは URL をそのまま扱い、対応可否は yt-dlp に任せる
const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be']);
// 動画 ID は 11 文字固定。プレイリスト ID は長さが一定でないので幅を持たせる
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const PLAYLIST_ID_RE = /^[A-Za-z0-9_-]{2,64}$/;

const watchUrl = (videoId) => `https://www.youtube.com/watch?v=${videoId}`;
const playlistUrl = (playlistId) => `https://www.youtube.com/playlist?list=${playlistId}`;
const isVideoId = (value) => typeof value === 'string' && VIDEO_ID_RE.test(value);
const isPlaylistId = (value) => typeof value === 'string' && PLAYLIST_ID_RE.test(value);

/** 入力文字列を http(s) の URL にする。不正なら null */
function toHttpUrl(raw) {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  // 空白・制御文字・長すぎる入力は拒否する (yt-dlp の引数になる値なので厳しめに)
  if (text.length === 0 || text.length > 2048 || /[\s\u0000-\u001f\u007f]/.test(text)) return null;

  // スキームなし ("youtube.com/..." の貼り付け) は https とみなす
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text);
  let url;
  try {
    url = new URL(hasScheme ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password) return null; // 認証情報つき URL はログに残るため拒否
  if (!hasScheme && !url.hostname.includes('.')) return null; // 「hello」のような単語を URL とみなさない
  return url;
}

// YouTube の URL から動画 ID・プレイリスト ID・チャンネルのプレイリスト一覧を取り出す。
// 形式の合わない ID は null にする (オプション注入の防止も兼ねる)
function parseYouTubeParts(url) {
  const segments = url.pathname.split('/').filter(Boolean);

  // youtu.be/ID, watch?v=ID, /shorts|live|embed|v/ID の形に対応
  let videoId = null;
  if (url.hostname === 'youtu.be') videoId = segments[0];
  else if (segments[0] === 'watch') videoId = url.searchParams.get('v');
  else if (['shorts', 'live', 'embed', 'v'].includes(segments[0])) videoId = segments[1];
  if (!isVideoId(videoId)) videoId = null;

  let playlistId = url.searchParams.get('list');
  if (!isPlaylistId(playlistId)) playlistId = null;

  // 動画もプレイリストも指さない「.../playlists」はチャンネルのプレイリスト一覧
  const isChannelPlaylists = !videoId && !playlistId && segments.length >= 2 && segments.at(-1) === 'playlists';
  // クエリや断片は落として正規化する
  const channelUrl = isChannelPlaylists ? `https://www.youtube.com${url.pathname}` : null;

  return { videoId, playlistId, isChannelPlaylists, channelUrl };
}

/** YouTube の URL だけを解析する。YouTube 以外・不正な URL は null */
function parseYouTubeUrl(raw) {
  const url = toHttpUrl(raw);
  if (!url || !YOUTUBE_HOSTS.has(url.hostname)) return null;
  return parseYouTubeParts(url);
}

/**
 * 入力 URL を分類する。不正なら null。
 *   { site: 'youtube', videoId, playlistId, isChannelPlaylists, channelUrl }
 *   { site: 'other', href }
 */
function parseInput(raw) {
  const url = toHttpUrl(raw);
  if (!url) return null;
  if (YOUTUBE_HOSTS.has(url.hostname)) return { site: 'youtube', ...parseYouTubeParts(url) };
  return { site: 'other', href: url.href };
}

module.exports = {
  watchUrl, playlistUrl, isVideoId, isPlaylistId,
  toHttpUrl, parseYouTubeUrl, parseInput,
};
