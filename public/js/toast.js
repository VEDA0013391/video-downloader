import { $ } from './utils.js';

// 通知が溜まりすぎないよう最大 5 件。超えたら古いものから消す
const MAX_TOASTS = 5;
const TOAST_MS = 4000;
const FADE_MS = 300;

const container = () => $('#toast-container');

function dismiss(toast) {
  toast.classList.add('toast-out');
  setTimeout(() => toast.remove(), FADE_MS);
}

// type は 'info' | 'success' | 'error' (色は style.css の .toast-*)
export function showToast(message, type = 'info') {
  const root = container();
  while (root.children.length >= MAX_TOASTS) root.firstElementChild.remove();

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  root.appendChild(toast);
  setTimeout(() => dismiss(toast), TOAST_MS);
}

/** OK / キャンセルを選ばせるトースト。Promise<boolean> を返す。自動では消えない */
export function showConfirm(message) {
  return new Promise((resolve) => {
    const toast = document.createElement('div');
    toast.className = 'toast toast-info toast-confirm';
    toast.setAttribute('role', 'alertdialog');

    const text = document.createElement('div');
    text.textContent = message;

    const buttons = document.createElement('div');
    buttons.className = 'toast-confirm-buttons';

    const make = (label, className, result) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `btn btn-sm ${className}`;
      button.textContent = label;
      button.addEventListener('click', () => {
        toast.remove();
        resolve(result);
      });
      return button;
    };
    const cancel = make('キャンセル', '', false);
    const ok = make('OK', 'btn-primary', true);

    buttons.append(cancel, ok);
    toast.append(text, buttons);
    container().appendChild(toast);
    ok.focus();
  });
}
