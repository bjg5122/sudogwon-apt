import type { Station } from "../data/stations";

export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number) {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function nearestStation(lat: number, lng: number, stations: Station[]) {
  let best: { station: Station; distance: number } | null = null;
  for (const station of stations) {
    const distance = haversineMeters(lat, lng, station.lat, station.lng);
    if (!best || distance < best.distance) best = { station, distance };
  }
  return best;
}
