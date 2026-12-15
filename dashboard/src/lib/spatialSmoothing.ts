import * as turf from '@turf/turf';

/**
 * Spatial Smoothing & Trajectory Utilities using Turf.js
 * Removes GPS noise, smooths trajectories, and calculates accurate bearings.
 */

export interface LatLngPoint {
  lat: number;
  lng: number;
}

/**
 * Smooths and downsamples raw GPS polyline breadcrumbs to eliminate high-frequency zigzag noise.
 */
export function smoothPolyline(points: [number, number][], tolerance: number = 0.00002): [number, number][] {
  if (!points || points.length < 3) return points;

  try {
    // Convert to GeoJSON LineString (Turf expects [longitude, latitude])
    const coords = points.map(([lat, lng]) => [lng, lat]);
    const line = turf.lineString(coords);

    // Clean duplicate/collapsed coordinates
    const cleaned = turf.cleanCoords(line);

    // Simplify polyline using Douglas-Peuker algorithm
    const simplified = turf.simplify(cleaned, { tolerance, highQuality: true });

    // Convert back to Leaflet [lat, lng] format
    const simplifiedCoords = simplified.geometry.coordinates as [number, number][];
    return simplifiedCoords.map((coord: [number, number]) => [coord[1], coord[0]]);
  } catch (_) {
    return points;
  }
}

/**
 * Calculates high-accuracy vehicle compass heading (0-360 degrees) between two consecutive GPS fixes.
 */
export function calculateBearingTurf(from: LatLngPoint, to: LatLngPoint): number {
  try {
    const point1 = turf.point([from.lng, from.lat]);
    const point2 = turf.point([to.lng, to.lat]);
    const bearing = turf.bearing(point1, point2);
    // Normalize -180..180 to 0..360
    return (bearing + 360) % 360;
  } catch (_) {
    return 0;
  }
}

/**
 * Calculates accurate geodesic distance in kilometers between two coordinates.
 */
export function calculateDistanceKmTurf(from: LatLngPoint, to: LatLngPoint): number {
  try {
    const p1 = turf.point([from.lng, from.lat]);
    const p2 = turf.point([to.lng, to.lat]);
    return turf.distance(p1, p2, { units: 'kilometers' });
  } catch (_) {
    return 0;
  }
}

/**
 * Calculates an interpolated intermediate coordinate between two positions for silky 60fps animations.
 */
export function interpolatePosition(from: LatLngPoint, to: LatLngPoint, ratio: number = 0.5): LatLngPoint {
  try {
    const p1 = turf.point([from.lng, from.lat]);
    const p2 = turf.point([to.lng, to.lat]);
    const line = turf.lineString([p1.geometry.coordinates, p2.geometry.coordinates]);
    const totalDist = turf.length(line, { units: 'kilometers' });
    const targetDist = totalDist * Math.max(0, Math.min(1, ratio));
    const interpolated = turf.along(line, targetDist, { units: 'kilometers' });
    const [lng, lat] = interpolated.geometry.coordinates;
    return { lat, lng };
  } catch (_) {
    return {
      lat: from.lat + (to.lat - from.lat) * ratio,
      lng: from.lng + (to.lng - from.lng) * ratio,
    };
  }
}
