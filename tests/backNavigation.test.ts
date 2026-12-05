import { describe, expect, it } from 'vitest';
import { resolveBackDecision } from '../src/lib/backNavigation';

describe('Android back navigation state machine', () => {
  it('dismisses overlays before navigating anywhere', () => {
    expect(resolveBackDecision({ path: '/chats/member-a', overlayOpen: true, now: 1000, lastBackAt: 0 })).toEqual({ action: 'dismiss-overlay', nextBackAt: 0 });
  });
  it('returns from a sub-screen to its previous screen', () => {
    expect(resolveBackDecision({ path: '/help/requests/abc', overlayOpen: false, now: 1000, lastBackAt: 0 }).action).toBe('previous');
  });
  it('returns from another bottom tab to Home', () => {
    for (const path of ['/members', '/contributions', '/transactions', '/loans', '/settings', '/profile']) {
      expect(resolveBackDecision({ path, overlayOpen: false, now: 1000, lastBackAt: 0 }).action).toBe('home');
    }
  });
  it('shows the first-press toast, exits on the second press within two seconds, and resets after timeout', () => {
    expect(resolveBackDecision({ path: '/dashboard', overlayOpen: false, now: 1000, lastBackAt: 0 })).toEqual({ action: 'show-exit-toast', nextBackAt: 1000 });
    expect(resolveBackDecision({ path: '/dashboard', overlayOpen: false, now: 2999, lastBackAt: 1000 })).toEqual({ action: 'exit', nextBackAt: 0 });
    expect(resolveBackDecision({ path: '/dashboard', overlayOpen: false, now: 3001, lastBackAt: 1000 })).toEqual({ action: 'show-exit-toast', nextBackAt: 3001 });
  });
});
