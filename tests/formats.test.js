'use strict';

// 出力形式の定義 (src/formats.js) のテスト
const test = require('node:test');
const assert = require('node:assert/strict');
const { getFormat, publicFormats, DEFAULT_FORMAT } = require('../src/formats');

test('形式の value は重複せず、既定の形式が存在する', () => {
  const values = publicFormats().map((f) => f.value);
  assert.equal(new Set(values).size, values.length);
  assert.ok(getFormat(DEFAULT_FORMAT));
});

test('クライアントへ渡す情報に yt-dlp の引数は含まれない', () => {
  for (const format of publicFormats()) assert.deepEqual(Object.keys(format).sort(), ['group', 'label', 'value']);
});

test('無変換の音声は再エンコードしない指定 (--audio-format best)', () => {
  const args = getFormat('audio').args;
  assert.equal(args[args.indexOf('--audio-format') + 1], 'best');
});

test('MP4 は高さ情報のない形式も許容し、最後は best にフォールバックする', () => {
  const selector = getFormat('mp4').args[1];
  assert.match(selector, /height<=\?1080/);
  assert.ok(selector.endsWith('/best'));
});

// 音声の拡張子が m4a でないサイト (ニコニコは mp4) で「形式が見つからない」になった不具合の再発防止
test('MP4 は音声の拡張子を問わない映像+音声の候補を持つ', () => {
  const selector = getFormat('mp4').args[1];
  assert.ok(selector.includes('bestvideo[height<=?1080][ext=mp4]+bestaudio/'));
  assert.ok(selector.includes('bestvideo[height<=?1080]+bestaudio/'));
});

// 上限 (480p など) より低い形式が無いサイトでも、失敗せず最も低い画質を取る
test('MP4 は上限以下の形式が無いときの最終手段として worstvideo を持つ', () => {
  const selector = getFormat('mp4_480').args[1];
  assert.ok(selector.includes('/worstvideo+bestaudio/best'));
});

test('未知の形式は null', () => {
  assert.equal(getFormat('exe'), null);
  assert.equal(getFormat(undefined), null);
});