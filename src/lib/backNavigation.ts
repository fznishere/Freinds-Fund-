export type BackAction = 'dismiss-overlay' | 'exit' | 'show-exit-toast' | 'home' | 'previous';

export interface BackDecision {
  action: BackAction;
  nextBackAt: number;
}

export function resolveBackDecision(input: {
  path: string;
  overlayOpen: boolean;
  now: number;
  lastBackAt: number;
}): BackDecision {
  if (input.overlayOpen) return { action: 'dismiss-overlay', nextBackAt: 0 };
  const path = input.path || '/';
  if (path === '/dashboard') {
    if (input.lastBackAt > 0 && input.now - input.lastBackAt <= 2000) return { action: 'exit', nextBackAt: 0 };
    return { action: 'show-exit-toast', nextBackAt: input.now };
  }
  if (['/', '/setup-admin', '/verify', '/claim'].includes(path)) return { action: 'previous', nextBackAt: 0 };
  if (['/members', '/contributions', '/transactions', '/loans', '/settings', '/profile'].includes(path)) {
    return { action: 'home', nextBackAt: 0 };
  }
  return { action: 'previous', nextBackAt: 0 };
}

let registered = false;
const listeners = new Set<(value: boolean) => void>();
export function setBackHandlerRegistered(value: boolean): void {
  registered = value;
  listeners.forEach((listener) => listener(value));
}
export function isBackHandlerRegistered(): boolean { return registered; }
export function subscribeBackHandler(listener: (value: boolean) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
