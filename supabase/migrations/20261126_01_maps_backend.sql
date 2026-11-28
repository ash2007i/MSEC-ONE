-- ==============================================================================
-- MSGI One Migration: 20261126_01_maps_backend.sql
-- Description:
--   1. Spatial and filter indexes for public.live_locations
--   2. Geospatial RPC function get_nearby_alumni() with SECURITY INVOKER
-- ==============================================================================

-- 1. Create indexes on public.live_locations for rapid geospatial retrieval
CREATE INDEX IF NOT EXISTS idx_live_locations_is_sharing
  ON public.live_locations (is_sharing);

CREATE INDEX IF NOT EXISTS idx_live_locations_coords
  ON public.live_locations (latitude, longitude);

CREATE INDEX IF NOT EXISTS idx_live_locations_sharing_coords
  ON public.live_locations (is_sharing, latitude, longitude)
  WHERE is_sharing = true;

-- 2. Create or replace the geospatial RPC function
-- Uses the Haversine great-circle distance formula in kilometers.
-- SECURITY INVOKER ensures caller executes under their own identity, strictly respecting Supabase RLS.
CREATE OR REPLACE FUNCTION public.get_nearby_alumni(
  user_lat double precision,
  user_lng double precision,
  radius_km double precision DEFAULT 50
)
RETURNS TABLE (
  user_id uuid,
  full_name text,
  avatar_url text,
  headline text,
  company text,
  city text,
  is_verified boolean,
  latitude double precision,
  longitude double precision,
  location_label text,
  updated_at timestamptz,
  distance_km double precision
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT
    l.user_id,
    p.full_name::text AS full_name,
    p.avatar_url::text AS avatar_url,
    p.headline::text AS headline,
    p.company::text AS company,
    p.city::text AS city,
    p.is_verified,
    l.latitude::double precision AS latitude,
    l.longitude::double precision AS longitude,
    l.location_label::text AS location_label,
    l.updated_at,
    round(
      (
        6371 * acos(
          least(1.0, greatest(-1.0,
            cos(radians(user_lat)) * cos(radians(l.latitude)) *
            cos(radians(l.longitude) - radians(user_lng)) +
            sin(radians(user_lat)) * sin(radians(l.latitude))
          ))
        )
      )::numeric,
      2
    )::double precision AS distance_km
  FROM public.live_locations l
  LEFT JOIN public.profiles p ON p.user_id = l.user_id
  WHERE l.is_sharing = true
    AND (
      6371 * acos(
        least(1.0, greatest(-1.0,
          cos(radians(user_lat)) * cos(radians(l.latitude)) *
          cos(radians(l.longitude) - radians(user_lng)) +
          sin(radians(user_lat)) * sin(radians(l.latitude))
        ))
      )
    ) <= radius_km
  ORDER BY distance_km ASC;
$$;

-- 3. Grant execute permissions to standard Supabase roles
GRANT EXECUTE ON FUNCTION public.get_nearby_alumni(double precision, double precision, double precision) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_nearby_alumni(double precision, double precision, double precision) TO anon;

COMMENT ON FUNCTION public.get_nearby_alumni(double precision, double precision, double precision)
  IS 'Returns active alumni within radius_km using Haversine spherical distance calculation under caller RLS.';
