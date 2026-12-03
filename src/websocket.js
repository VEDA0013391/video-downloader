'use strict';

const { WebSocketServer } = require('ws');
const config = require('./config');
const { isAllowedHost, isAllowedOrigin } = require('./security');
const { safeSend } = require('./util');

// WebSocket のメッセージ (すべて JSON)。プロトコルを変えるときは public/js/main.js も直す。
//   クライアント -> サーバー: { type: 'download', id, url, format } / { type: 'stop', id }
//   サーバー -> クライアント (id 付き): queued / waiting / start / progress / processing /
//                                       complete / stopped / error
// id はクライアントが付けた値で、接続の中でだけ意味を持つ
function attachWebSocket(server, manager) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: config.WS_MAX_PAYLOAD });

  // 握手の段階で、/ws 以外と許可されない Host / Origin を拒否する
  server.on('upgrade', (req, socket, head) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    if (pathname !== '/ws' || !isAllowedHost(req) || !isAllowedOrigin(req)) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  wss.on('connection', (ws) => {
    // この接続のジョブ (id -> job)。接続が切れたら dropConnection で止める
    ws.jobs = new Map();
    ws.isAlive = true;

    ws.on('pong', () => { ws.isAlive = true; });
    ws.on('error', (err) => console.warn('WebSocket error:', err.message));
    ws.on('close', () => manager.dropConnection(ws));
    ws.on('message', (raw) => handleMessage(ws, raw, manager));
  });

  // 応答のない接続を検出して切る (切断時に dropConnection でジョブも止まる)
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, config.WS_HEARTBEAT_MS);
  heartbeat.unref();

  return wss;
}

// メッセージを振り分ける。不正な入力でも落とさず、エラーを返す
function handleMessage(ws, raw, manager) {
  let message;
  try {
    message = JSON.parse(raw);
  } catch {
    return safeSend(ws, { type: 'error', message: 'リクエストの解析に失敗しました' });
  }

  switch (message?.type) {
    case 'download':
      return manager.enqueue(ws, message);
    case 'stop':
      return manager.stop(ws, message.id);
    default:
      return safeSend(ws, { type: 'error', id: message?.id, message: '不明なリクエストです' });
  }
}

module.exports = { attachWebSocket };
