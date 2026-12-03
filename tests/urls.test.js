'use strict';

// URL の解析 (src/urls.js) のテスト。新しいサイトや入力形式に対応するときはここに足す
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseYouTubeUrl, parseInput, toHttpUrl, isVideoId } = require('../src/urls');

const ID = 'dQw4w9WgXcQ';

test('通常の watch URL から動画IDを取り出す (余計なパラメータ付きでも可)', () => {
  assert.equal(parseYouTubeUrl(`https://www.youtube.com/watch?v=${ID}&t=30s&si=abc`).videoId, ID);
});

test('短縮URL・shorts・live・スキームなしを受け付ける', () => {
  assert.equal(parseYouTubeUrl(`https://youtu.be/${ID}?si=x`).videoId, ID);
  assert.equal(parseYouTubeUrl(`https://www.youtube.com/shorts/${ID}`).videoId, ID);
  assert.equal(parseYouTubeUrl(`youtube.com/live/${ID}`).videoId, ID);
  assert.equal(parseYouTubeUrl(`m.youtube.com/watch?v=${ID}`).videoId, ID);
});

test('プレイリストIDを取り出す', () => {
  const parsed = parseYouTubeUrl('https://www.youtube.com/playlist?list=PLabc_123-xyz');
  assert.equal(parsed.playlistId, 'PLabc_123-xyz');
  assert.equal(parsed.videoId, null);
});

test('動画とプレイリストの両方を含む URL は両方返す', () => {
  const parsed = parseYouTubeUrl(`https://www.youtube.com/watch?v=${ID}&list=PL123`);
  assert.equal(parsed.videoId, ID);
  assert.equal(parsed.playlistId, 'PL123');
});

test('チャンネルのプレイリストタブを判定する', () => {
  const parsed = parseYouTubeUrl('https://www.youtube.com/@someone/playlists?view=1');
  assert.equal(parsed.isChannelPlaylists, true);
  assert.equal(parsed.channelUrl, 'https://www.youtube.com/@someone/playlists');
});

test('YouTube 以外のホストや不正な値は拒否する', () => {
  assert.equal(parseYouTubeUrl('https://evil.example/watch?v=' + ID), null);
  assert.equal(parseYouTubeUrl('https://youtube.com.evil.example/watch?v=' + ID), null);
  assert.equal(parseYouTubeUrl('javascript:alert(1)'), null);
  assert.equal(parseYouTubeUrl('file:///etc/passwd'), null);
  assert.equal(parseYouTubeUrl(''), null);
  assert.equal(parseYouTubeUrl(null), null);
  assert.equal(parseYouTubeUrl('https://youtube.com/watch?v=' + 'a'.repeat(3000)), null);
});

test('不正な動画IDは videoId にならない (オプション注入対策)', () => {
  assert.equal(parseYouTubeUrl('https://www.youtube.com/watch?v=--exec=calc').videoId, null);
  assert.equal(isVideoId('--exec=calc'), false);
  assert.equal(isVideoId(ID), true);
});

// ---- YouTube 以外のサイトへの対応 ----

test('YouTube 以外の http(s) URL は site: other として受け付ける', () => {
  assert.deepEqual(parseInput('https://www.nicovideo.jp/watch/sm9'), { site: 'other', href: 'https://www.nicovideo.jp/watch/sm9' });
  assert.equal(parseInput('vimeo.com/76979871').site, 'other'); // スキームなしも可
  assert.equal(parseInput('https://youtube.com.evil.example/watch?v=' + ID).site, 'other'); // なりすましホストは YouTube 扱いにならない
});

test('YouTube は site: youtube として動画IDまで解析する', () => {
  const parsed = parseInput(`https://youtu.be/${ID}`);
  assert.equal(parsed.site, 'youtube');
  assert.equal(parsed.videoId, ID);
});

test('http(s) 以外のスキームや危険な入力は拒否する', () => {
  for (const bad of [
    'file:///etc/passwd', 'ftp://example.com/a.mp4', 'javascript:alert(1)', 'data:text/html,x',
    'https://user:pass@example.com/v', 'hello', 'two words.com', '', '   ', null, undefined, 42,
    'https://example.com/' + 'a'.repeat(3000), 'https://exa\nmple.com/',
  ]) {
    assert.equal(parseInput(bad), null, `拒否されるべき: ${String(bad).slice(0, 40)}`);
  }
});

test('オプション注入になりうる先頭ハイフンは URL にならない', () => {
  assert.equal(toHttpUrl('--exec=calc'), null);
  assert.equal(toHttpUrl('-o /tmp/x'), null);
});
