import { fetchActiveLocations, type LiveLocationRecord } from './location';
import { supabase } from './supabase';

/**
 * Standard 2D geographic coordinates.
 */
export interface Coordinates {
  lat: number;
  lng: number;
}

/**
 * Viewport bounding box for map queries.
 */
export interface MapBounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

/**
 * Normalized marker payload ready for rendering on Google Maps.
 * Combines live location telemetry with verified alumni profile details.
 */
export interface AlumniMapMarker {
  id: string;
  userId: string;
  position: { lat: number; lng: number };
  fullName: string;
  avatarUrl: string | null;
  headline: string | null;
  company: string | null;
  city: string | null;
  locationLabel: string | null;
  isVerified: boolean;
  updatedAt: string;
  distanceKm?: number;
}

/**
 * Default institution coordinates: Meenakshi Sundararajan Engineering College (MSEC),
 * Kodambakkam, Chennai, Tamil Nadu, India.
 */
export const MSEC_KODAMBAKKAM_COORDINATES: Coordinates = {
  lat: 13.0494,
  lng: 80.2243,
};

/**
 * Default map center fallback for the Alumni Map.
 */
export const DEFAULT_MAP_CENTER: Coordinates = MSEC_KODAMBAKKAM_COORDINATES;

/**
 * Default zoom level suitable for city/neighborhood view.
 */
export const DEFAULT_MAP_ZOOM = 14;

/**
 * Returns a cloned copy of the default map center coordinates.
 */
export function getDefaultMapCenter(): Coordinates {
  return { ...DEFAULT_MAP_CENTER };
}

/**
 * Returns default zoom level.
 */
export function getDefaultMapZoom(): number {
  return DEFAULT_MAP_ZOOM;
}

/**
 * Safely retrieves the Google Maps API key from environment variables without throwing.
 */
export function getGoogleMapsApiKey(): string {
  const key = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
  return typeof key === 'string' ? key.trim() : '';
}

/**
 * Checks whether a valid non-empty Google Maps API key is configured.
 */
export function isGoogleMapsConfigured(): boolean {
  return getGoogleMapsApiKey().length > 0;
}

/**
 * Calculates great-circle distance between two geographic coordinates
 * using the Haversine formula in kilometers.
 */
export function calculateHaversineDistanceKm(
  coord1: Coordinates,
  coord2: Coordinates
): number {
  const R = 6371; // Earth's mean radius in km
  const dLat = ((coord2.lat - coord1.lat) * Math.PI) / 180;
  const dLng = ((coord2.lng - coord1.lng) * Math.PI) / 180;
  const lat1 = (coord1.lat * Math.PI) / 180;
  const lat2 = (coord2.lat * Math.PI) / 180;

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return Math.round(R * c * 100) / 100;
}

/**
 * Checks whether a coordinate point lies within a viewport bounding box.
 * Correctly accounts for meridian crossing if applicable.
 */
export function isPositionInBounds(
  pos: Coordinates,
  bounds: MapBounds
): boolean {
  const latInRange = pos.lat >= bounds.south && pos.lat <= bounds.north;
  const lngInRange =
    bounds.west <= bounds.east
      ? pos.lng >= bounds.west && pos.lng <= bounds.east
      : pos.lng >= bounds.west || pos.lng <= bounds.east;

  return latInRange && lngInRange;
}

/**
 * Generates an approximate bounding box around a center coordinate given a radius in kilometers.
 */
export function getBoundsFromCenter(
  center: Coordinates,
  radiusKm: number
): MapBounds {
  const latDelta = radiusKm / 111.32;
  const cosLat = Math.cos((center.lat * Math.PI) / 180);
  const lngDelta = radiusKm / (111.32 * (Math.abs(cosLat) > 0.0001 ? Math.abs(cosLat) : 1));

  return {
    north: center.lat + latDelta,
    south: center.lat - latDelta,
    east: center.lng + lngDelta,
    west: center.lng - lngDelta,
  };
}

/**
 * Adapts a raw Supabase LiveLocationRecord (with optional joined profile) into an AlumniMapMarker.
 */
export function liveLocationToMarker(
  record: LiveLocationRecord,
  center?: Coordinates
): AlumniMapMarker {
  const position: Coordinates = {
    lat: record.latitude,
    lng: record.longitude,
  };

  const distanceKm = center
    ? calculateHaversineDistanceKm(center, position)
    : undefined;

  return {
    id: record.user_id,
    userId: record.user_id,
    position,
    fullName: record.profile?.full_name?.trim() || 'Verified Alumnus',
    avatarUrl: record.profile?.avatar_url ?? null,
    headline: record.profile?.headline ?? null,
    company: record.profile?.company ?? null,
    city: record.profile?.city ?? null,
    locationLabel: record.location_label ?? null,
    isVerified: record.profile?.is_verified ?? false,
    updatedAt: record.updated_at,
    distanceKm,
  };
}

/**
 * Fetches active alumni locations from Supabase, transforms them into marker payloads,
 * calculates distance if center is provided, optionally filters by radius, and sorts results.
 *
 * - If center is provided, sorts by distance ascending.
 * - If center is omitted, sorts by updatedAt descending (freshest first).
 */
export async function getAlumniMapMarkers(
  center?: { lat: number; lng: number },
  radiusKm?: number
): Promise<AlumniMapMarker[]> {
  const activeRecords = await fetchActiveLocations();
  let markers = activeRecords.map((record) => liveLocationToMarker(record, center));

  if (center) {
    if (typeof radiusKm === 'number' && radiusKm > 0) {
      markers = markers.filter(
        (m) => typeof m.distanceKm === 'number' && m.distanceKm <= radiusKm
      );
    }
    markers.sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
  } else {
    markers.sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  }

  return markers;
}

/**
 * Filters markers within the provided viewport bounding box.
 * If existing markers are not supplied, fetches live active markers first.
 */
export async function getMarkersInBounds(
  bounds: { north: number; south: number; east: number; west: number },
  markers?: AlumniMapMarker[]
): Promise<AlumniMapMarker[]> {
  const pool = markers ?? (await getAlumniMapMarkers());
  return pool.filter((marker) => isPositionInBounds(marker.position, bounds));
}

/**
 * Reverse geocodes coordinates into a human-readable neighborhood/city string
 * using the Google Maps Geocoding REST API.
 * Gracefully falls back to "Nearby" if the API key is not configured, if network fails,
 * or if no geocoding match is found.
 */
export async function reverseGeocodeCoords(
  lat: number,
  lng: number
): Promise<string> {
  const apiKey = getGoogleMapsApiKey();
  if (!apiKey) {
    return 'Nearby';
  }

  try {
    const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${encodeURIComponent(apiKey)}`;
    const response = await fetch(url);
    if (!response.ok) {
      return 'Nearby';
    }

    const data = (await response.json()) as {
      status?: string;
      results?: Array<{
        formatted_address?: string;
        address_components?: Array<{
          long_name: string;
          short_name: string;
          types: string[];
        }>;
      }>;
    };

    if (
      data.status !== 'OK' ||
      !Array.isArray(data.results) ||
      data.results.length === 0
    ) {
      return 'Nearby';
    }

    for (const result of data.results) {
      let sublocality: string | null = null;
      let neighborhood: string | null = null;
      let locality: string | null = null;

      if (Array.isArray(result.address_components)) {
        for (const comp of result.address_components) {
          const types = comp.types || [];
          if (types.includes('sublocality_level_1') || types.includes('sublocality')) {
            sublocality = comp.long_name;
          } else if (types.includes('neighborhood')) {
            neighborhood = comp.long_name;
          } else if (types.includes('locality')) {
            locality = comp.long_name;
          }
        }
      }

      const district = sublocality || neighborhood;
      if (district && locality) {
        return `${district}, ${locality}`;
      }
      if (district) {
        return district;
      }
      if (locality) {
        return locality;
      }
    }

    // Secondary fallback: clean the first formatted_address segment
    const firstResult = data.results[0];
    if (firstResult?.formatted_address) {
      const parts = firstResult.formatted_address
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
      if (parts.length >= 2) {
        return `${parts[0]}, ${parts[1]}`;
      }
      if (parts.length === 1 && parts[0]) {
        return parts[0];
      }
    }

    return 'Nearby';
  } catch {
    return 'Nearby';
  }
}

/**
 * Generates an external Google Maps Directions URL for deep-linking navigation
 * from web browsers or Android native intents.
 */
export function buildGoogleMapsDirectionsUrl(
  lat: number,
  lng: number,
  label?: string
): string {
  const params = new URLSearchParams({
    api: '1',
    destination: `${lat},${lng}`,
  });

  if (label && label.trim().length > 0) {
    params.set('destination_name', label.trim());
  }

  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

/**
 * Optional RPC-accelerated query that calls PostgreSQL get_nearby_alumni function.
 * If the database RPC is unavailable or returns an error, gracefully falls back
 * to in-memory client-side calculation via getAlumniMapMarkers.
 */
export async function fetchNearbyAlumniRpc(
  center: Coordinates,
  radiusKm = 50
): Promise<AlumniMapMarker[]> {
  try {
    const { data, error } = await supabase.rpc('get_nearby_alumni', {
      user_lat: center.lat,
      user_lng: center.lng,
      radius_km: radiusKm,
    });

    if (error) {
      return getAlumniMapMarkers(center, radiusKm);
    }

    if (!Array.isArray(data)) {
      return [];
    }

    return data.map((row: {
      user_id: string;
      full_name?: string | null;
      avatar_url?: string | null;
      headline?: string | null;
      company?: string | null;
      city?: string | null;
      is_verified?: boolean | null;
      latitude: number;
      longitude: number;
      location_label?: string | null;
      updated_at: string;
      distance_km?: number | null;
    }) => ({
      id: row.user_id,
      userId: row.user_id,
      position: {
        lat: Number(row.latitude),
        lng: Number(row.longitude),
      },
      fullName: row.full_name?.trim() || 'Verified Alumnus',
      avatarUrl: row.avatar_url ?? null,
      headline: row.headline ?? null,
      company: row.company ?? null,
      city: row.city ?? null,
      locationLabel: row.location_label ?? null,
      isVerified: Boolean(row.is_verified),
      updatedAt: row.updated_at,
      distanceKm:
        typeof row.distance_km === 'number' ? row.distance_km : undefined,
    }));
  } catch {
    return getAlumniMapMarkers(center, radiusKm);
  }
}
