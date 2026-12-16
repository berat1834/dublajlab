import { useCallback, useState } from 'react';

import { theme } from '@/constants/app-theme';

/**
 * Props for a list's RefreshControl.
 *
 * The spinner shows only while the user's own pull-to-refresh runs; first loads
 * use the screen's own loading state. Without this, Android drew its default
 * white circle next to the page title on every load. `colors` and
 * `progressBackgroundColor` are Android-only, `tintColor` is iOS-only.
 */
export function usePullRefresh(load: () => Promise<unknown> | void) {
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void Promise.resolve()
      .then(load)
      .catch(() => undefined)
      .finally(() => setRefreshing(false));
  }, [load]);
  return {
    refreshing,
    onRefresh,
    colors: [theme.green],
    progressBackgroundColor: theme.surfaceRaised,
    tintColor: theme.green,
  };
}
