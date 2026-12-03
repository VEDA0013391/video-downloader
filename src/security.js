'use strict';

const config = require('./config');

// 認証のないローカル専用サーバーを、ブラウザ経由の攻撃から守る。
// - Host 検証: DNS リバインディング対策
// - Origin 検証 (WebSocket): 他サイトからの乗っ取り (CSWSH) 対策
// - Sec-Fetch-Site (API): 他サイトからの呼び出し (CSRF) 対策
// ポートを変えると許可リストも変わる (config.PORT から作っている)
const HOSTNAMES = ['127.0.0.1', 'localhost'];
const allowedHosts = new Set(HOSTNAMES.map((h) => `${h}:${config.PORT}`));
const allowedOrigins = new Set(HOSTNAMES.map((h) => `http://${h}:${config.PORT}`));

const isAllowedHost = (req) => allowedHosts.has(req.headers.host);

/** ブラウザは WS 接続時に必ず Origin を付ける。付かない場合は非ブラウザ (CLI 等) なので許可 */
const isAllowedOrigin = (req) => !req.headers.origin || allowedOrigins.has(req.headers.origin);

// 全リクエストの入口。許可された Host 以外は即拒否する
function hostGuard(req, res, next) {
  if (!isAllowedHost(req)) return res.status(403).send('Forbidden');
  next();
}

// ブラウザが付ける Sec-Fetch-Site が同一オリジン (または直接入力) 以外なら拒否する。
// ヘッダが無い CLI などは通す
function apiGuard(req, res, next) {
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') {
    return res.status(403).json({ error: '許可されていないリクエストです' });
  }
  next();
}

/** CSP の connect-src に明示する WebSocket の接続先 (Safari 等 'self' が ws に効かないブラウザ向け) */
const websocketSources = HOSTNAMES.map((h) => `ws://${h}:${config.PORT}`);

module.exports = { isAllowedHost, isAllowedOrigin, hostGuard, apiGuard, websocketSources };
