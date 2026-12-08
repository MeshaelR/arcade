export interface ToastItem {
  id: number;
  text: string;
}
export const toasts: { items: ToastItem[] } = $state({ items: [] });
let next = 1;

export function toast(text: string, ms = 2400): void {
  const id = next++;
  toasts.items = [...toasts.items.slice(-2), { id, text }];
  setTimeout(() => {
    toasts.items = toasts.items.filter((t) => t.id !== id);
  }, ms);
}
