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
  Object.assign(config, { FRAGMENTS: 4, DOWNLOADER: 'aria2c', ARIA2C_PATH: 'aria2c', ARIA2C_CONNECTIONS: 8, EXTRA_ARGS: ['--http-chunk-size', '10M'] });
  try {
    const args = downloadTuning();
    assert.deepEqual(args.slice(2, 5), ['--downloader', 'aria2c', '--downloader-args']);
    assert.equal(args[5], 'aria2c:-x 8 -s 8 -k 1M');
    assert.deepEqual(args.slice(-2), ['--http-chunk-size', '10M']);
  } finally {
    Object.assign(config, saved);
  }
});

test('ARIA2C_PATH のフルパス (空白を含む) はそのまま渡し、引数の接頭辞は aria2c のまま', () => {
  const saved = { ...config };
  const exe = 'C:/Users/a b/WinGet/aria2c.exe';
  Object.assign(config, { FRAGMENTS: 4, DOWNLOADER: 'aria2c', ARIA2C_PATH: exe, ARIA2C_CONNECTIONS: 8, EXTRA_ARGS: [] });
  try {
    const args = downloadTuning();
    assert.equal(args[args.indexOf('--downloader') + 1], exe);
    assert.match(args[args.indexOf('--downloader-args') + 1], /^aria2c:/);
  } finally {
    Object.assign(config, saved);
  }
});