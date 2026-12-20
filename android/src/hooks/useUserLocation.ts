import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking } from 'react-native';
import * as Location from 'expo-location';
import { LatLng } from '../utils/geo';

export type LocationStatus = 'loading' | 'granted' | 'denied' | 'unavailable';

/**
 * The phone's location, kept up to date while `active` (e.g. while the screen is focused):
 * it asks for foreground permission once, shows a recent fix at once, then follows the user
 * with GPS-level accuracy. `accuracy` is the reading's error radius in metres (null if unknown).
 * Nothing runs in the background.
 */
export function useUserLocation(active: boolean) {
  const [fix, setFix] = useState<{ coords: LatLng; accuracy: number | null } | null>(null);
  const [status, setStatus] = useState<LocationStatus>('loading');
  const [attempt, setAttempt] = useState(0);
  const canAskAgain = useRef(true);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let subscription: Location.LocationSubscription | null = null;

    (async () => {
      try {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (cancelled) return;
        canAskAgain.current = permission.canAskAgain;
        if (!permission.granted) {
          setStatus('denied');
          return;
        }
        setStatus('granted');

        const apply = (position: Location.LocationObject) =>
          setFix({
            coords: { latitude: position.coords.latitude, longitude: position.coords.longitude },
            accuracy: position.coords.accuracy ?? null,
          });

        // A recent cached fix shows distances at once; GPS readings replace it within seconds.
        const last = await Location.getLastKnownPositionAsync({ maxAge: 60 * 1000 });
        if (!cancelled && last) apply(last);

        const sub = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.Highest, distanceInterval: 5, timeInterval: 3000 },
          apply
        );
        if (cancelled) sub.remove();
        else subscription = sub;
      } catch {
        // Location services off, or no fix available.
        if (!cancelled) setStatus('unavailable');
      }
    })();

    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, [active, attempt]);

  /** Ask again, or open the app's settings when Android will no longer show the prompt. */
  const retry = useCallback(() => {
    if (!canAskAgain.current) {
      void Linking.openSettings();
      return;
    }
    setAttempt((n) => n + 1);
  }, []);

  return { coords: fix?.coords ?? null, accuracy: fix?.accuracy ?? null, status, retry };
}
