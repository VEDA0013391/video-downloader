'use strict';

const fs = require('fs');

// .env の内容 (KEY=VALUE の行) を解釈する。
// - 行頭の # はコメント。行の途中の # は値の一部 (パスに # があり得るため)
// - 値は引用符で囲んでもよい。バックスラッシュはそのまま使える (Windows のパス用)
function parseEnv(text) {
  const values = {};
  // メモ帳 (UTF-8 BOM つき) で保存されても読めるよう BOM を除く
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;

    const eq = line.indexOf('=');
    const key = line.slice(0, eq).trim();
    if (eq <= 0 || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    let value = line.slice(eq + 1).trim();
    const quoted = value.length >= 2 && ['"', "'"].includes(value[0]) && value.at(-1) === value[0];
    if (quoted) value = value.slice(1, -1);
    values[key] = value;
  }
  return values;
}

// ファイルの設定を環境変数に取り込む。ファイルが無ければ何もしない。
// 起動時に指定した環境変数のほうを優先し、上書きしない
function loadEnvFile(file, env = process.env) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return;
    throw err;
  }
  for (const [key, value] of Object.entries(parseEnv(text))) {
    if (env[key] === undefined) env[key] = value;
  }
}

module.exports = { parseEnv, loadEnvFile };