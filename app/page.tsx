"use client";

import type { DisasterAnalysis } from "@/lib/disaster-types";
import mapboxgl from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

const PANEL_WIDTH_PX = 320;

/** Approximate geodesic circle as a polygon ring in lon/lat (closed ring). */
function ringForCircle(
  lon: number,
  lat: number,
  radiusKm: number,
  steps = 96,
): [number, number][] {
  const rad = Math.PI / 180;
  const cosLat = Math.cos(lat * rad);
  const kmPerDegLat = 110.574;
  const kmPerDegLon = 111.32 * Math.max(0.05, Math.abs(cosLat));
  const ring: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const theta = (i / steps) * 2 * Math.PI;
    const dNorthKm = radiusKm * Math.sin(theta);
    const dEastKm = radiusKm * Math.cos(theta);
    ring.push([lon + dEastKm / kmPerDegLon, lat + dNorthKm / kmPerDegLat]);
  }
  return ring;
}

function affectedGeoJSON(data: DisasterAnalysis) {
  const ring = ringForCircle(data.longitude, data.latitude, data.affected_radius_km);
  return {
    type: "FeatureCollection" as const,
    features: [
      {
        type: "Feature" as const,
        properties: {},
        geometry: {
          type: "Polygon" as const,
          coordinates: [ring],
        },
      },
    ],
  };
}

function updateMapLayers(map: mapboxgl.Map, data: DisasterAnalysis) {
  const geo = affectedGeoJSON(data);
  const existing = map.getSource("disaster-area") as mapboxgl.GeoJSONSource | undefined;
  if (existing) {
    existing.setData(geo);
    return;
  }
  map.addSource("disaster-area", { type: "geojson", data: geo });
  map.addLayer({
    id: "disaster-area-fill",
    type: "fill",
    source: "disaster-area",
    paint: {
      "fill-color": "#ea580c",
      "fill-opacity": 0.22,
    },
  });
  map.addLayer({
    id: "disaster-area-line",
    type: "line",
    source: "disaster-area",
    paint: {
      "line-color": "#fb923c",
      "line-width": 2,
    },
  });
}

function fitToDisaster(map: mapboxgl.Map, data: DisasterAnalysis) {
  const pad = 48;
  const lat = data.latitude;
  const lon = data.longitude;
  const r = data.affected_radius_km;
  const dLat = r / 110.574;
  const dLon = r / (111.32 * Math.max(0.05, Math.abs(Math.cos((lat * Math.PI) / 180))));
  const sw: [number, number] = [lon - dLon * 1.2, lat - dLat * 1.2];
  const ne: [number, number] = [lon + dLon * 1.2, lat + dLat * 1.2];
  map.fitBounds([sw, ne], {
    padding: {
      top: 100,
      right: PANEL_WIDTH_PX + pad,
      bottom: pad,
      left: pad,
    },
    maxZoom: 12,
    duration: 1200,
  });
}

export default function Home() {
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<DisasterAnalysis | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const applyAnalysis = useCallback((data: DisasterAnalysis) => {
    const map = mapRef.current;
    if (!map) return;
    const run = () => {
      updateMapLayers(map, data);
      fitToDisaster(map, data);
    };
    if (map.loaded()) run();
    else map.once("load", run);
  }, []);

  useEffect(() => {
    const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
    if (!token) return;
    if (!mapEl.current) return;

    mapboxgl.accessToken = token;
    const map = new mapboxgl.Map({
      container: mapEl.current,
      style: "mapbox://styles/mapbox/dark-v11",
      center: [0, 16],
      zoom: 1.35,
      attributionControl: true,
    });
    map.addControl(new mapboxgl.NavigationControl({ visualizePitch: true }), "bottom-left");
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (!q || loading) return;
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/disaster", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: q }),
      });
      const payload: unknown = await res.json();
      if (!res.ok) {
        const msg =
          typeof payload === "object" &&
          payload !== null &&
          "error" in payload &&
          typeof (payload as { error: unknown }).error === "string"
            ? (payload as { error: string }).error
            : "Request failed";
        throw new Error(msg);
      }
      const data = payload as DisasterAnalysis;
      setResult(data);
      applyAnalysis(data);
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  }

  const tokenMissing = !process.env.NEXT_PUBLIC_MAPBOX_TOKEN;

  return (
    <div className="flex h-screen min-h-0 flex-col bg-slate-950 text-slate-100">
      <header className="z-20 shrink-0 border-b border-slate-800/80 bg-slate-950/90 px-4 py-3 backdrop-blur">
        <form onSubmit={onSubmit} className="mx-auto flex max-w-3xl gap-2">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder='e.g. forest fire in Los Angeles, flooding in Jakarta'
            className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm text-slate-100 outline-none ring-orange-500/40 placeholder:text-slate-500 focus:border-orange-500/60 focus:ring-2"
            autoComplete="off"
            disabled={loading}
          />
          <button
            type="submit"
            disabled={loading || !query.trim()}
            className="shrink-0 rounded-lg bg-orange-600 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-orange-500 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {loading ? "Analyzing…" : "Analyze"}
          </button>
        </form>
        {tokenMissing ? (
          <p className="mx-auto mt-2 max-w-3xl text-center text-xs text-amber-400/90">
            Set <code className="rounded bg-slate-800 px-1">NEXT_PUBLIC_MAPBOX_TOKEN</code> in{" "}
            <code className="rounded bg-slate-800 px-1">.env.local</code> to show the map.
          </p>
        ) : null}
        {error ? (
          <p className="mx-auto mt-2 max-w-3xl text-center text-sm text-red-400">{error}</p>
        ) : null}
      </header>

      <div className="relative flex min-h-0 flex-1">
        <div ref={mapEl} className="absolute inset-0 min-h-0" aria-label="Disaster map" />

        <aside
          className="relative z-10 ml-auto flex w-[320px] shrink-0 flex-col border-l border-slate-800 bg-slate-900/95 shadow-xl backdrop-blur-md"
          style={{ width: PANEL_WIDTH_PX }}
        >
          <div className="border-b border-slate-800 px-4 py-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Intelligence
            </h2>
            <p className="mt-1 text-sm text-slate-400">Disaster footprint and planning cues</p>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
            {!result ? (
              <p className="text-sm leading-relaxed text-slate-500">
                Submit a disaster description to geocode the event, draw an affected radius, and
                list data needs for response planning.
              </p>
            ) : (
              <div className="space-y-5">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    Event
                  </p>
                  <p className="mt-1 text-lg font-semibold text-slate-100">{result.location_name}</p>
                  <p className="mt-0.5 text-sm text-orange-400/90">{result.disaster_type}</p>
                  <p className="mt-2 font-mono text-xs text-slate-500">
                    {result.latitude.toFixed(4)}, {result.longitude.toFixed(4)} · radius{" "}
                    {result.affected_radius_km} km
                  </p>
                </div>

                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    Summary
                  </p>
                  <p className="mt-2 text-sm leading-relaxed text-slate-300">{result.summary}</p>
                </div>

                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    Key data needs
                  </p>
                  <ul className="mt-2 space-y-2">
                    {result.key_queries.map((item, i) => (
                      <li
                        key={`${i}-${item}`}
                        className="border-l-2 border-orange-500/40 py-0.5 pl-3 text-sm text-slate-300"
                      >
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
