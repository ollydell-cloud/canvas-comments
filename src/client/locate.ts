// "Use my location": where the person is, for aircraft around them. The device says first (the
// browser asks permission); if it can't or won't, the server guesses from the network's address
// (GET /api/locate, DB-IP's database on the server), which is usually right to the town.

/** A found place and how: the device's own location, or a guess from the network. */
export type Found = { lat: number; lon: number; by: "device" | "network"; city: string | null } | { error: string };

/** How long the device may take, and how old an answer it may give. */
const DEVICE_TIMEOUT_MS = 10_000;
const DEVICE_MAX_AGE_MS = 5 * 60_000;

function fromDevice(): Promise<GeolocationPosition | GeolocationPositionError | null> {
  if (!("geolocation" in navigator)) return Promise.resolve(null);
  return new Promise((resolve) =>
    navigator.geolocation.getCurrentPosition(resolve, resolve, { enableHighAccuracy: false, timeout: DEVICE_TIMEOUT_MS, maximumAge: DEVICE_MAX_AGE_MS }),
  );
}

async function fromNetwork(): Promise<{ lat: number; lon: number; city: string | null } | null> {
  try {
    const response = await fetch("/api/locate", { headers: { accept: "application/json" } });
    if (!response.ok) return null;
    const body = (await response.json()) as { lat?: unknown; lon?: unknown; city?: unknown };
    if (typeof body.lat !== "number" || typeof body.lon !== "number") return null;
    return { lat: body.lat, lon: body.lon, city: typeof body.city === "string" ? body.city : null };
  } catch {
    return null;
  }
}

/** Where the person is: the device's location, else the network's, else why neither could say. */
export async function findMe(): Promise<Found> {
  const device = await fromDevice();
  if (device && "coords" in device) return { lat: device.coords.latitude, lon: device.coords.longitude, by: "device", city: null };
  const network = await fromNetwork();
  if (network) return { ...network, by: "network" };
  const denied = device && "code" in device && device.code === device.PERMISSION_DENIED;
  return {
    error: denied
      ? "Location is turned off for this site, and your network's location isn't known. Choose an airport instead."
      : "Couldn't find your location. Choose an airport instead.",
  };
}
