'use strict';

// 速度関連の yt-dlp 引数 (src/ytdlp.js の downloadTuning) のテスト。config は書き換えて、終わったら戻す
const test = require('node:test');
const assert = require('node:assert/strict');
const config = require('../src/config');
const { downloadTuning } = require('../src/ytdlp');

test('既定では断片の並列取得だけを指定する', () => {
  const saved = { ...config };
  Object.assign(config, { FRAGMENTS: 4, DOWNLOADER: '', EXTRA_ARGS: [] });
  try {
    assert.deepEqual(downloadTuning(), ['--concurrent-fragments', '4']);
  } finally {
    Object.assign(config, saved);
  }
});

test('aria2c 指定時は接続数つきで外部ダウンローダーを指定する', () => {
  const saved = { ...config };
  Object.assign(config, { FRAGMENTS: 4, DOWNLOADER: 'aria2c', ARIA2C_CONNECTIONS: 8, EXTRA_ARGS: ['--http-chunk-size', '10M'] });
  try {
    const args = downloadTuning();
    assert.deepEqual(args.slice(2, 5), ['--downloader', 'aria2c', '--downloader-args']);
    assert.equal(args[5], 'aria2c:-x 8 -s 8 -k 1M');
    assert.deepEqual(args.slice(-2), ['--http-chunk-size', '10M']);
  } finally {
    Object.assign(config, saved);
  }
});
