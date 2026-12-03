const GROUP_LABELS = { video: '動画', audio: '音声' };
// /api/config から受け取った形式の一覧。起動時に setFormats で入る
let formats = [];

export function setFormats(list) {
  formats = list;
}

/** <select> に形式の選択肢を入れる。grouped: false なら optgroup なし (項目ごとの小さな select 用) */
export function fillFormatSelect(select, selected, { grouped = true } = {}) {
  select.replaceChildren();
  const groups = new Map();

  for (const format of formats) {
    const option = new Option(format.label, format.value, false, format.value === selected);
    if (!grouped) {
      select.appendChild(option);
      continue;
    }
    if (!groups.has(format.group)) {
      const optgroup = document.createElement('optgroup');
      optgroup.label = GROUP_LABELS[format.group] || format.group;
      groups.set(format.group, optgroup);
      select.appendChild(optgroup);
    }
    groups.get(format.group).appendChild(option);
  }
  select.value = selected;
}

// 保存済みの設定が、今のサーバーでも有効な形式かの確認に使う
export const hasFormat = (value) => formats.some((f) => f.value === value);
// 保存済みの設定が無いときは先頭の形式
export const defaultFormat = () => formats[0]?.value;
