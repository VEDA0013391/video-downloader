'use strict';

// ffmpegの実行ファイルの決め方 (src/ytdlp.jsのffmpegCommand) のテスト。
// FFMPEG_PATHはフォルダでも実行ファイルでもよい
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const config = require('../src/config');
const { ffmpegCommand } = require('../src/ytdlp');

// configを一時的に書き換えて実行し、終わったら戻す
function withFfmpegPath(value, fn) {
  const saved = config.FFMPEG_PATH;
  config.FFMPEG_PATH = value;
  try {
    fn();
  } finally {
    config.FFMPEG_PATH = saved;
  }
}

test('未指定ならPATH上のffmpegを使う', () => {
  withFfmpegPath('', () => assert.equal(ffmpegCommand(), 'ffmpeg'));
});

test('フォルダを指定した場合は、その中の実行ファイルを使う', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ffmpegtest-'));
  try {
    const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
    withFfmpegPath(dir, () => assert.equal(ffmpegCommand(), path.join(dir, exe)));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('実行ファイルのパスはそのまま使う (存在しない場合も)', () => {
  withFfmpegPath('C:/tools/ffmpeg.exe', () => assert.equal(ffmpegCommand(), 'C:/tools/ffmpeg.exe'));
});