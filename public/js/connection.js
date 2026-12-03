// 再接続の待ち時間は 1 秒から倍々で、10 秒まで
const RECONNECT_MIN_MS = 1000;
const RECONNECT_MAX_MS = 10000;

/**
 * 自動再接続つきの WebSocket。
 * onStatus: 'connecting' | 'connected' | 'reconnecting'
 * onDisconnect: 切断されたとき。サーバーは切断で実行中のジョブを止めるので、呼び出し側は中断扱いにする
 */
export function createConnection({ onMessage, onStatus, onDisconnect }) {
  const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
  let socket = null;
  let retryDelay = RECONNECT_MIN_MS;
  let retryTimer = null;
  let everConnected = false;

  function connect() {
    onStatus(everConnected ? 'reconnecting' : 'connecting');
    socket = new WebSocket(url);

    socket.addEventListener('open', () => {
      everConnected = true;
      retryDelay = RECONNECT_MIN_MS;
      onStatus('connected');
    });

    socket.addEventListener('message', (event) => {
      try {
        onMessage(JSON.parse(event.data));
      } catch (err) {
        console.error('WebSocketメッセージの処理に失敗:', err);
      }
    });

    // error イベントのあとにも必ず close が来るので、再接続はここだけで行う
    socket.addEventListener('close', () => {
      onDisconnect();
      onStatus('reconnecting');
      clearTimeout(retryTimer);
      retryTimer = setTimeout(connect, retryDelay);
      retryDelay = Math.min(retryDelay * 2, RECONNECT_MAX_MS);
    });
  }

  connect();

  return {
    isOpen: () => socket?.readyState === WebSocket.OPEN,
    send(message) {
      if (socket?.readyState !== WebSocket.OPEN) return false;
      socket.send(JSON.stringify(message));
      return true;
    },
  };
}
