import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { requireAuthenticatedUser, supabase } from './supabase';
import { reverseGeocodeCoords } from './maps';

export interface LiveLocationProfile {
  user_id: string;
  full_name: string;
  avatar_url: string | null;
  headline: string | null;
  company: string | null;
  city: string | null;
  is_verified: boolean;
}

export interface LiveLocationRecord {
  user_id: string;
  latitude: number;
  longitude: number;
  location_label: string | null;
  is_sharing: boolean;
  updated_at: string;
  profile?: LiveLocationProfile | null;
}

async function reverseGeocodeFallback(
  lat: number,
  lng: number,
): Promise<string | null> {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&zoom=14&lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lng))}`,
      { headers: { Accept: 'application/json' } },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      address?: {
        suburb?: string;
        neighbourhood?: string;
        city_district?: string;
        city?: string;
        town?: string;
        village?: string;
        state?: string;
      };
      display_name?: string;
    };
    const addr = data.address;
    if (addr) {
      const area =
        addr.suburb ||
        addr.neighbourhood ||
        addr.city_district ||
        addr.village ||
        '';
      const city = addr.city || addr.town || addr.state || '';
      const combined = [area, city].filter(Boolean).join(', ');
      if (combined) return combined;
    }
    return data.display_name?.split(',').slice(0, 2).join(',').trim() || null;
  } catch {
    return null;
  }
}

export async function requestLocationPermissionOnly(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return true;
  try {
    let perms = await Geolocation.checkPermissions();
    if (perms.location !== 'granted' && perms.coarseLocation !== 'granted') {
      perms = await Geolocation.requestPermissions();
    }
    return perms.location === 'granted' || perms.coarseLocation === 'granted';
  } catch {
    return false;
  }
}

export async function getDeviceCoordinates(): Promise<{
  latitude: number;
  longitude: number;
}> {
  try {
      const pos = await Geolocation.getCurrentPosition({
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 5000,
      });
      return {
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
      };
    } catch (firstErr) {
      const firstMsg =
        firstErr instanceof Error ? firstErr.message : String(firstErr ?? '');
      if (/location services|disabled|not enabled|gps/i.test(firstMsg)) {
        throw new Error(
          'Your phone Location (GPS) is turned off. Swipe down from the top of your screen to turn on Location, then try again.',
        );
      }
      try {
        const pos = await Geolocation.getCurrentPosition({
          enableHighAccuracy: false,
          timeout: 10000,
          maximumAge: 30000,
        });
        return {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
        };
      } catch (secondErr) {
        const secondMsg =
          secondErr instanceof Error
            ? secondErr.message
            : String(secondErr ?? '');
        if (/location services|disabled|not enabled|gps/i.test(secondMsg)) {
          throw new Error(
            'Your phone Location (GPS) is turned off. Swipe down from the top of your screen to turn on Location, then try again.',
          );
        }
        throw new Error(
          'Could not get your GPS position. Make sure Location is turned on in your phone quick settings.',
        );
      }
    }

  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Geolocation is not supported on this device.'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
        }),
      () => {
        // Retry once with lower accuracy for indoors/desktop browsers
        navigator.geolocation.getCurrentPosition(
          (pos) =>
            resolve({
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
            }),
          (err) =>
            reject(new Error(err.message || 'Location permission denied.')),
          { enableHighAccuracy: false, timeout: 12000, maximumAge: 30000 },
        );
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 },
    );
  });
}

export async function updateLiveLocation(input: {
  latitude: number;
  longitude: number;
  isSharing: boolean;
  locationLabel?: string | null;
}): Promise<LiveLocationRecord> {
  const user = await requireAuthenticatedUser();

  const { data, error } = await supabase
    .from('live_locations')
    .upsert(
      {
        user_id: user.id,
        latitude: input.latitude,
        longitude: input.longitude,
        location_label: input.locationLabel ?? null,
        is_sharing: input.isSharing,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' },
    )
    .select()
    .single();

  if (error) throw error;
  return data as LiveLocationRecord;
}

export async function setLocationSharing(isSharing: boolean): Promise<void> {
  const user = await requireAuthenticatedUser();

  if (isSharing) {
    const coords = await getDeviceCoordinates();
    await updateLiveLocation({
      latitude: coords.latitude,
      longitude: coords.longitude,
      isSharing: true,
    });
    return;
  }

  const { error } = await supabase
    .from('live_locations')
    .update({ is_sharing: false, updated_at: new Date().toISOString() })
    .eq('user_id', user.id);

  if (error) throw error;
}

export async function fetchActiveLocations(): Promise<LiveLocationRecord[]> {
  const { data, error } = await supabase
    .from('live_locations')
    .select('*')
    .eq('is_sharing', true)
    .order('updated_at', { ascending: false });

  if (error) throw error;

  const locations = (data ?? []) as LiveLocationRecord[];
  if (locations.length === 0) return [];

  const userIds = locations.map((l) => l.user_id);
  const { data: profiles, error: profError } = await supabase
    .from('profiles')
    .select(
      'user_id, full_name, avatar_url, headline, company, city, is_verified',
    )
    .in('user_id', userIds);

  if (profError) throw profError;

  const profileMap = new Map(
    ((profiles ?? []) as LiveLocationProfile[]).map((p) => [p.user_id, p]),
  );

  return locations.map((loc) => ({
    ...loc,
    profile: profileMap.get(loc.user_id) ?? null,
  }));
}

export function subscribeToLiveLocations(onChange: () => void): () => void {
  const channel = supabase
    .channel('live-locations-feed')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'live_locations' },
      () => onChange(),
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}

export interface UpdateLiveLocationWithLabelInput {
  latitude?: number;
  longitude?: number;
  isSharing?: boolean;
  fallbackLabel?: string;
}

/**
 * Resolves live device GPS coordinates, reverse-geocodes them into a readable
 * area/city label (Google Maps with OpenStreetMap fallback), and upserts into
 * public.live_locations.
 */
export async function updateLiveLocationWithLabel(
  input?: UpdateLiveLocationWithLabelInput,
): Promise<LiveLocationRecord> {
  let lat = input?.latitude;
  let lng = input?.longitude;

  if (typeof lat !== 'number' || typeof lng !== 'number') {
    const coords = await getDeviceCoordinates();
    lat = coords.latitude;
    lng = coords.longitude;
  }

  let label: string = input?.fallbackLabel || 'Live location';
  try {
    const resolved = await reverseGeocodeCoords(lat, lng);
    if (resolved && resolved.trim().length > 0) {
      label = resolved.trim();
    } else {
      const osmLabel = await reverseGeocodeFallback(lat, lng);
      if (osmLabel) label = osmLabel;
    }
  } catch {
    const osmLabel = await reverseGeocodeFallback(lat, lng);
    if (osmLabel) label = osmLabel;
  }

  return updateLiveLocation({
    latitude: lat,
    longitude: lng,
    isSharing: input?.isSharing ?? true,
    locationLabel: label,
  });
}