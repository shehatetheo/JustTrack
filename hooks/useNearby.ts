import * as Location from 'expo-location';
import { useCallback, useEffect, useState } from 'react';

import { lookUpPlaces } from '@/lib/nearby/lookup';
import type { Place, Point } from '@/lib/nearby/places';

/**
 * Where the user is and what places to eat are around them, on request.
 * Nothing is asked for until `find` is called, unless the user has already
 * allowed location, in which case the screen can go straight to results.
 */

export type NearbyState =
  | { status: 'idle' }
  | { status: 'locating' }
  | { status: 'searching'; here: Point }
  | { status: 'ready'; here: Point; places: Place[] }
  /** The user said no; `canAsk` is false once only Settings can change it. */
  | { status: 'denied'; canAsk: boolean }
  /** Location is off, or the device could not say where it is. */
  | { status: 'no-position' }
  | { status: 'failed'; here: Point };

/** The last answer is kept for a while, so reopening the screen does not look everything up again. */
const KEEP_MS = 10 * 60 * 1000;
let kept: { at: number; here: Point; places: Place[] } | null = null;

async function whereAmI(): Promise<Point | null> {
  try {
    // A block's worth of accuracy is plenty for "which restaurants are around".
    const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    return { lat: fix.coords.latitude, lon: fix.coords.longitude };
  } catch {
    try {
      const last = await Location.getLastKnownPositionAsync({ maxAge: 30 * 60 * 1000 });
      return last ? { lat: last.coords.latitude, lon: last.coords.longitude } : null;
    } catch {
      return null;
    }
  }
}

export function useNearby() {
  const [state, setState] = useState<NearbyState>(() => (kept && Date.now() - kept.at < KEEP_MS ? { status: 'ready', here: kept.here, places: kept.places } : { status: 'idle' }));

  const search = useCallback(async (here: Point) => {
    setState({ status: 'searching', here });
    try {
      const places = await lookUpPlaces(here);
      kept = { at: Date.now(), here, places };
      setState({ status: 'ready', here, places });
    } catch {
      setState({ status: 'failed', here });
    }
  }, []);

  const locate = useCallback(async () => {
    setState({ status: 'locating' });
    const here = await whereAmI();
    if (!here) setState({ status: 'no-position' });
    else await search(here);
  }, [search]);

  /** Asks for location if it has not been given, then looks around. */
  const find = useCallback(async () => {
    setState({ status: 'locating' });
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        setState({ status: 'denied', canAsk: permission.canAskAgain });
        return;
      }
    } catch {
      setState({ status: 'no-position' });
      return;
    }
    await locate();
  }, [locate]);

  // Already allowed on an earlier visit: no need to make them tap again.
  useEffect(() => {
    if (kept && Date.now() - kept.at < KEEP_MS) return;
    let cancelled = false;
    Location.getForegroundPermissionsAsync()
      .then((permission) => {
        if (!cancelled && permission.granted) void locate();
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [locate]);

  const retry = useCallback(() => (state.status === 'failed' ? search(state.here) : find()), [state, search, find]);

  return { state, find, retry };
}
