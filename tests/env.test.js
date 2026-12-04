'use strict';

// .env の読み込み (src/env.js) のテスト。Windows のパスと、メモ帳の BOM が主な確認点
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseEnv, loadEnvFile } = require('../src/env');

test('コメント・空行を無視し、KEY=VALUE を読む', () => {
  const values = parseEnv('# コメント\n\nPORT=4000\n  MAX_WORKERS = 2  \n');
  assert.deepEqual(values, { PORT: '4000', MAX_WORKERS: '2' });
});

test('Windows のパス (バックスラッシュ・スラッシュ・空白) をそのまま読む', () => {
  const values = parseEnv([
    'A=C:\\Users\\a b\\aria2c.exe',
    'B=C:/Users/a b/aria2c.exe',
    'C="C:\\Program Files\\aria2\\aria2c.exe"',
    "D='C:/x y/z'",
  ].join('\n'));
  assert.equal(values.A, 'C:\\Users\\a b\\aria2c.exe');
  assert.equal(values.B, 'C:/Users/a b/aria2c.exe');
  assert.equal(values.C, 'C:\\Program Files\\aria2\\aria2c.exe');
  assert.equal(values.D, 'C:/x y/z');
});

test('BOM つき・CRLF のファイル (Windows のメモ帳) でも先頭の行が読める', () => {
  assert.deepEqual(parseEnv('\uFEFFPORT=4000\r\nOUTPUT_DIR=D:/dl\r\n'), { PORT: '4000', OUTPUT_DIR: 'D:/dl' });
});

test('値の途中の # と = は値の一部。不正なキーの行は無視する', () => {
  const values = parseEnv('A=x#y\nB=k=v\n1BAD=z\n=novalue\nnoequals\nEMPTY=\n');
  assert.deepEqual(values, { A: 'x#y', B: 'k=v', EMPTY: '' });
});

test('loadEnvFile は既存の環境変数を上書きせず、ファイルが無くても落ちない', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'envtest-'));
  try {
    const file = path.join(dir, '.env');
    fs.writeFileSync(file, 'KEEP=from-file\nNEW=from-file\n');
    const env = { KEEP: 'from-shell' };
    loadEnvFile(file, env);
    assert.deepEqual(env, { KEEP: 'from-shell', NEW: 'from-file' });
    assert.doesNotThrow(() => loadEnvFile(path.join(dir, 'missing.env'), {}));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});