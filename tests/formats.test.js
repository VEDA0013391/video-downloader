'use strict';

// 出力形式の定義 (src/formats.js) のテスト
const test = require('node:test');
const assert = require('node:assert/strict');
const { getFormat, publicFormats, DEFAULT_FORMAT } = require('../src/formats');

test('形式のvalueは重複せず、既定の形式が存在する', () => {
  const values = publicFormats().map((f) => f.value);
  assert.equal(new Set(values).size, values.length);
  assert.ok(getFormat(DEFAULT_FORMAT));
});

test('クライアントへ渡す情報にyt-dlpの引数は含まれない', () => {
  for (const format of publicFormats()) assert.deepEqual(Object.keys(format).sort(), ['group', 'label', 'value']);
});

test('無変換の音声は再エンコードしない指定 (--audio-format best)', () => {
  const args = getFormat('audio').args;
  assert.equal(args[args.indexOf('--audio-format') + 1], 'best');
});

test('MP4は高さ情報のない形式も許容し、最後はbestにフォールバックする', () => {
  const selector = getFormat('mp4').args[1];
  assert.match(selector, /height<=\?1080/);
  assert.ok(selector.endsWith('/best'));
});

// 音声の拡張子がm4aでないサイト (ニコニコはmp4) で「形式が見つからない」になった不具合の再発防止
test('MP4は音声の拡張子を問わない映像+音声の候補を持つ', () => {
  const selector = getFormat('mp4').args[1];
  assert.ok(selector.includes('bestvideo[height<=?1080][ext=mp4]+bestaudio/'));
  assert.ok(selector.includes('bestvideo[height<=?1080]+bestaudio/'));
});

// 上限 (480pなど) より低い形式が無いサイトでも、失敗せず最も低い画質を取る
test('MP4は上限以下の形式が無いときの最終手段としてworstvideoを持つ', () => {
  const selector = getFormat('mp4_480').args[1];
  assert.ok(selector.includes('/worstvideo+bestaudio/best'));
});

test('M4AとOGGは、音声変換の指定 (m4a / vorbis) を持つ', () => {
  const codec = (value) => { const a = getFormat(value).args; return a[a.indexOf('--audio-format') + 1]; };
  assert.equal(codec('m4a'), 'm4a');
  assert.equal(codec('ogg'), 'vorbis');
});

test('未知の形式はnull', () => {
  assert.equal(getFormat('exe'), null);
  assert.equal(getFormat(undefined), null);
});