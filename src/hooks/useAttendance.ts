// Attendance selfies live in the private "private-docs" bucket under attendance/{user id}/…
// (you can add and see your own; the owner and admins can see everyone's).
export const PHOTO_BUCKET = "private-docs";

/** A new file name each time, so retaking a photo never overwrites the earlier one. */
export const attendancePhotoPath = (userId: string, date: string) =>
  `attendance/${userId}/${date}-${Date.now()}.jpg`;

// Local (device) date as YYYY-MM-DD
export const getTodayStr = () => new Date().toLocaleDateString("en-CA");

export const getPosition = (): Promise<GeolocationPosition | null> =>
  new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve(pos),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  });

// ── Reverse geocoding (OpenStreetMap Nominatim) ──────────────
const geoCache = new Map<string, string>();
let geoQueue: Promise<unknown> = Promise.resolve();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const formatAddress = (json: any): string | null => {
  if (!json) return null;
  const a = json.address ?? {};
  const place = a.amenity || a.building || a.shop || a.office || a.tourism || json.name;
  const road = a.road || a.pedestrian || a.footway;
  const area = a.neighbourhood || a.suburb || a.quarter || a.hamlet || a.village;
  const city = a.city || a.town || a.municipality || a.county || a.state_district;

  const parts = Array.from(
    new Set([place, road, area, city, a.state].filter(Boolean) as string[])
  ).slice(0, 3);

  if (parts.length > 0) return parts.join(", ");
  if (json.display_name) return String(json.display_name).split(",").slice(0, 3).join(",").trim();
  return null;
};

/**
 * Turns coordinates into a readable place name.
 * Cached, and requests are spaced ~1/second to respect Nominatim's usage policy.
 */
export const reverseGeocode = (lat: number, lon: number): Promise<string | null> => {
  const key = `${lat.toFixed(4)},${lon.toFixed(4)}`;
  const cached = geoCache.get(key);
  if (cached) return Promise.resolve(cached);

  const job = geoQueue.then(async () => {
    const again = geoCache.get(key);
    if (again) return again;
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&accept-language=en&lat=${lat}&lon=${lon}`
      );
      if (!res.ok) return null;
      const name = formatAddress(await res.json());
      if (name) geoCache.set(key, name);
      return name;
    } catch {
      return null;
    }
  });
  geoQueue = job.then(
    () => sleep(1100),
    () => sleep(1100)
  );
  return job;
};

export interface PositionInfo {
  latitude: number;
  longitude: number;
  accuracy: number;
  name: string | null;
}

/** Current position + place name (waits up to 5s for the name). */
export const getLocation = async (): Promise<PositionInfo | null> => {
  const pos = await getPosition();
  if (!pos) return null;
  const { latitude, longitude, accuracy } = pos.coords;
  const name = await Promise.race([
    reverseGeocode(latitude, longitude),
    new Promise<null>((r) => setTimeout(() => r(null), 5000)),
  ]);
  return { latitude, longitude, accuracy, name };
};

// Shrink photos before upload (max 800px wide, JPEG 0.7)
export const compressImage = (file: File): Promise<Blob> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, 800 / img.width);
      const canvas = document.createElement("canvas");
      canvas.width = img.width * scale;
      canvas.height = img.height * scale;
      canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(
        (blob) => {
          URL.revokeObjectURL(url);
          blob ? resolve(blob) : reject(new Error("Could not process image"));
        },
        "image/jpeg",
        0.7
      );
    };
    img.onerror = () => reject(new Error("Invalid image"));
    img.src = url;
  });