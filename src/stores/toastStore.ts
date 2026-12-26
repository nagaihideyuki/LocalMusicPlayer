import { create } from 'zustand';

export type Toast = {
  id: number;
  message: string;
  action?: { label: string; onPress: () => void };
};

/** The short message at the bottom of the screen. A new one replaces the one before. */
export const useToast = create<{ toast: Toast | null }>(() => ({ toast: null }));

let nextId = 1;

export function showToast(message: string, action?: Toast['action']) {
  useToast.setState({ toast: { id: nextId++, message, action } });
}

export function hideToast(id: number) {
  if (useToast.getState().toast?.id === id) useToast.setState({ toast: null });
}
