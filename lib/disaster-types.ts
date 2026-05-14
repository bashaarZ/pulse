export type DisasterAnalysis = {
  disaster_type: string;
  location_name: string;
  latitude: number;
  longitude: number;
  affected_radius_km: number;
  key_queries: string[];
  summary: string;
};

export function parseDisasterJson(raw: string): DisasterAnalysis {
  const trimmed = raw.trim();
  const parsed: unknown = JSON.parse(trimmed);

  if (typeof parsed !== "object" || parsed === null) {
    throw new Error("Response was not a JSON object");
  }

  const o = parsed as Record<string, unknown>;

  const key_queries = o.key_queries;
  if (!Array.isArray(key_queries) || !key_queries.every((q) => typeof q === "string")) {
    throw new Error("Invalid key_queries");
  }

  const lat = o.latitude;
  const lng = o.longitude;
  const radius = o.affected_radius_km;
  if (typeof lat !== "number" || typeof lng !== "number" || typeof radius !== "number") {
    throw new Error("Invalid coordinates or radius");
  }

  if (
    typeof o.disaster_type !== "string" ||
    typeof o.location_name !== "string" ||
    typeof o.summary !== "string"
  ) {
    throw new Error("Missing required string fields");
  }

  return {
    disaster_type: o.disaster_type,
    location_name: o.location_name,
    latitude: lat,
    longitude: lng,
    affected_radius_km: radius,
    key_queries,
    summary: o.summary,
  };
}
