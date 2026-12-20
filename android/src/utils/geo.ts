import { Alert, Linking } from 'react-native';

export interface LatLng {
  latitude: number;
  longitude: number;
}

/** The station's coordinates, or null when its operator has not set a location. */
export function stationLatLng(station: {
  latitude?: number | null;
  longitude?: number | null;
}): LatLng | null {
  const { latitude, longitude } = station;
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return null;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return { latitude, longitude };
}

/** Straight-line (great-circle) distance in kilometres. */
export function distanceKm(a: LatLng, b: LatLng): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** "80 m", "450 m", "2.4 km", "12 km". */
export function formatDistance(km: number): string {
  if (km < 1) return `${Math.max(10, Math.round((km * 1000) / 10) * 10)} m`;
  if (km < 10) return `${km.toFixed(1)} km`;
  return `${Math.round(km)} km`;
}

/**
 * "Near you" when the two points are within the error of the readings (GPS is only good to
 * a few metres, more indoors), else "60 m from you", "2.4 km from you".
 */
export function distanceLabel(km: number, userAccuracyM: number | null): string {
  const nearM = Math.min(100, Math.max(30, userAccuracyM ?? 30));
  if (km * 1000 <= nearM) return 'Near you';
  return `${formatDistance(km)} from you`;
}

/**
 * Opens Google Maps with the road route from the user's current location to the destination
 * (the Google Maps app if installed, else the browser).
 */
export function openDirections(destination: LatLng): Promise<void> {
  const { latitude, longitude } = destination;
  return Linking.openURL(
    `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}`
  ).catch(() => {
    Alert.alert('Could not open Google Maps', 'Install Google Maps or a web browser and try again.');
  });
}
