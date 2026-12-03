'use strict';

const path = require('path');
const express = require('express');
const helmet = require('helmet');
const config = require('./config');
const { publicFormats } = require('./formats');
const { resolveInput, getVideoInfo } = require('./resolver');
const { hostGuard, apiGuard, websocketSources } = require('./security');
const { UserError } = require('./util');

// downloadManager が作る作業フォルダ名 (乱数 12 バイトの 16 進)。これ以外は配信しない
const DOWNLOAD_DIR_RE = /^[0-9a-f]{24}$/;

// async ハンドラの例外を Express のエラー処理へ渡す (Express 4 は自動では拾わない)
const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function createApp({ toolsStatus }) {
  const app = express();
  app.disable('x-powered-by');

  app.use(hostGuard);

  // CSP は自分のオリジンのスクリプト・スタイルだけ許可する。
  // インライン JS・style 属性を使わないのはこのため (画面側のコードはこの制約を前提にしている)
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'https:'], // サムネイルは各サイトの https 画像
        connectSrc: ["'self'", ...websocketSources],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: null, // http://localhost で動かすため無効化
      },
    },
    strictTransportSecurity: false,
  }));

  // 画面から呼ぶ API。他サイトからの呼び出しは apiGuard が拒否する
  const api = express.Router();
  api.use(apiGuard);

  // 形式の一覧、外部ツールの有無、保存モードを画面に伝える
  api.get('/config', asyncRoute(async (req, res) => {
    res.json({
      formats: publicFormats(),
      tools: await toolsStatus,
      saveMode: config.OUTPUT_DIR ? 'folder' : 'browser',
      outputDir: config.OUTPUT_DIR || null,
    });
  }));

  // 入力 URL を動画の一覧に展開する (単一動画・プレイリスト・チャンネル)
  api.get('/resolve', asyncRoute(async (req, res) => {
    res.json(await resolveInput(String(req.query.url || '')));
  }));

  // 単一動画の題名・長さを取得する (YouTube は追加後に画面が補完する)
  api.get('/video-info', asyncRoute(async (req, res) => {
    res.json(await getVideoInfo(String(req.query.url || '')));
  }));

  app.use('/api', api);

  // ブラウザ経由モードの成果物の配信。
  // dir が作業フォルダ名の形で、file がファイル名だけのときに限る (パストラバーサル対策)
  app.get('/download/:dir/:file', (req, res) => {
    const { dir, file } = req.params;
    if (!DOWNLOAD_DIR_RE.test(dir) || file !== path.basename(file) || file.startsWith('.')) {
      return res.status(400).send('Bad request');
    }
    res.download(path.join(config.TMP_DIR, dir, file), file, { dotfiles: 'deny' }, (err) => {
      if (err && !res.headersSent) {
        res.status(err.statusCode === 404 || err.code === 'ENOENT' ? 404 : 500).send('File not found');
      }
    });
  });

  // 画面 (public/)
  app.use(express.static(config.PUBLIC_DIR, { dotfiles: 'ignore' }));

  // UserError は入力の問題なので 400、それ以外は 500。詳細はログにも残す
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof UserError) return res.status(400).json({ error: err.message });
    console.error(`${req.method} ${req.path}:`, err.message);
    res.status(500).json({ error: err.message || 'サーバーエラーが発生しました' });
  });

  return app;
}

module.exports = { createApp };
