const LEGACY_SAVED_STATIONS_KEY = "saved_station_ids";
const SAVED_STATIONS_PREFIX = "saved_station_ids_";

export function getSavedStationsStorageKey(userId?: string): string {
  return `${SAVED_STATIONS_PREFIX}${userId || "guest"}`;
}

/**
 * Loads saved station IDs strictly scoped to the current user (or guest session).
 * Clears legacy unscoped storage so saved stations never leak across different accounts.
 */
export function loadSavedStationIds(userId?: string): string[] {
  try {
    if (localStorage.getItem(LEGACY_SAVED_STATIONS_KEY) !== null) {
      localStorage.removeItem(LEGACY_SAVED_STATIONS_KEY);
    }

    const raw = localStorage.getItem(getSavedStationsStorageKey(userId));
    if (!raw) return [];

    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string" && id.length > 0)
      : [];
  } catch {
    return [];
  }
}

export function saveSavedStationIds(stationIds: string[], userId?: string): void {
  try {
    localStorage.setItem(
      getSavedStationsStorageKey(userId),
      JSON.stringify(stationIds)
    );
  } catch (err) {
    console.error("Failed to save stations to localStorage:", err);
  }
}
