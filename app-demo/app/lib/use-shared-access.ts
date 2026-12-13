"use client";

import { useCallback, useEffect, useState } from 'react';
import type { SharedInfo } from './connection';
import { loadUnlockToken, saveUnlockToken } from './sessions';

/**
 * Loads what a keyless visitor gets (free model, allowance) so the UI can be
 * ready on first load. `refresh` re-reads the remaining allowance after a send.
 * Failures leave the previous value: the server re-checks on every request.
 */
export function useSharedAccess(): { shared: SharedInfo | null; refresh: () => void } {
  const [shared, setShared] = useState<SharedInfo | null>(null);
  const refresh = useCallback(() => {
    fetch('/api/config', { cache: 'no-store', headers: loadUnlockToken() ? { 'X-Unlimited-Token': loadUnlockToken() } : {} })
      .then(r => (r.ok ? r.json() : null))
      .then((data: { shared?: SharedInfo } | null) => { if (!data?.shared) return;
        // A stored token the server no longer accepts (expired or password changed) is dropped.
        if (!data.shared.unlimited && loadUnlockToken()) saveUnlockToken('');
        setShared(data.shared); })
      .catch(() => undefined);
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  return { shared, refresh };
}
