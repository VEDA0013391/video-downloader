'use strict';

// 出力形式の唯一の定義。画面の選択肢も /api/config経由でここから作る。
// 形式を足すときはFORMATSに1行足すだけでよい。
// streams: 取得するストリーム数 (進捗%の換算用。実際の本数はyt-dlpの出力で上書きされる)
// args: yt-dlpへの引数。クライアントには渡さない
// 音声のみを取り出してcodecに変換する
const audio = (codec, quality) => [
  '-f', 'bestaudio/best',
  '--extract-audio', '--audio-format', codec,
  ...(quality ? ['--audio-quality', quality] : []),
];
// 高さh以下のMP4。映像と音声が別なら結合する。
// 候補は左から順に試す: 1. mp4映像 + m4a音声 (YouTube) / 2. mp4映像 + 拡張子を問わない音声
// (ニコニコは音声の拡張子がmp4で、1 に合わない) / 3. 拡張子も問わない映像 + 音声 /
// 4. 映像と音声が一体の形式 / 5. 上限以下の形式が 1 つも無いサイトでは、上限に最も近い (最も低い) 画質。
// <=? は高さ不明の形式も許容し、最後の /bestが保険
const mp4Height = (h) => [
  '-f',
  `bestvideo[height<=?${h}][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=?${h}][ext=mp4]+bestaudio`
    + `/bestvideo[height<=?${h}]+bestaudio/best[height<=?${h}][ext=mp4]/best[height<=?${h}]/worstvideo+bestaudio/best`,
  '--merge-output-format', 'mp4',
];

const FORMATS = [
  { value: 'mp4',     label: 'MP4 (1080p)',     group: 'video', streams: 2, args: mp4Height(1080) },
  { value: 'mp4_720', label: 'MP4 (720p)',      group: 'video', streams: 2, args: mp4Height(720) },
  { value: 'mp4_480', label: 'MP4 (480p)',      group: 'video', streams: 2, args: mp4Height(480) },
  { value: 'mkv',     label: 'MKV',             group: 'video', streams: 2, args: ['-f', 'bestvideo+bestaudio/best', '--merge-output-format', 'mkv'] },
  // bestは再エンコードしない指定。変換時間がなく無劣化
  { value: 'audio',   label: '音声 (無変換・最速)', group: 'audio', streams: 1, args: ['-f', 'bestaudio/best', '--extract-audio', '--audio-format', 'best'] },
  { value: 'mp3',     label: 'MP3 (320kbps)',   group: 'audio', streams: 1, args: audio('mp3', '320K') },
  { value: 'mp3_128', label: 'MP3 (128kbps)',   group: 'audio', streams: 1, args: audio('mp3', '128K') },
  // m4aは元の音声がAACならコピーされる。ogg (Vorbis) は常に変換
  { value: 'm4a',     label: 'M4A (AAC)',       group: 'audio', streams: 1, args: audio('m4a') },
  { value: 'ogg',     label: 'OGG (Vorbis)',    group: 'audio', streams: 1, args: audio('vorbis') },
  { value: 'wav',     label: 'WAV',             group: 'audio', streams: 1, args: audio('wav') },
  { value: 'flac',    label: 'FLAC (ロスレス)', group: 'audio', streams: 1, args: audio('flac') },
  { value: 'aac',     label: 'AAC',             group: 'audio', streams: 1, args: audio('aac') },
  { value: 'opus',    label: 'Opus',            group: 'audio', streams: 1, args: audio('opus') },
];

const byValue = new Map(FORMATS.map((f) => [f.value, f]));

// 未知のvalueはnull (クライアント入力なので必ず検証に使う)
const getFormat = (value) => byValue.get(value) || null;
const DEFAULT_FORMAT = 'mp4';

/** クライアントへ渡す情報 (yt-dlpの引数は含めない) */
const publicFormats = () =>
  FORMATS.map(({ value, label, group }) => ({ value, label, group }));

module.exports = { getFormat, publicFormats, DEFAULT_FORMAT };