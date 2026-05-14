import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { parseDisasterJson } from "@/lib/disaster-types";

const MODEL = "claude-sonnet-4-20250514";

const SYSTEM = `You are a disaster intelligence analyst. Given a user description of a disaster event, infer the most likely real-world location and impact footprint.

Respond with ONLY a single valid JSON object. No markdown, no code fences, no backticks, no commentary before or after the JSON.

Required JSON shape (all keys must be present):
{
  "disaster_type": string,
  "location_name": string,
  "latitude": number,
  "longitude": number,
  "affected_radius_km": number (reasonable estimate of primary impact zone radius in kilometers, > 0),
  "key_queries": string[] (each item: a short label of data that would help response planning, e.g. "population density", "critical infrastructure", "evacuation routes"),
  "summary": string (one concise paragraph summarizing the situation and why the footprint matters)
}

Use decimal degrees for latitude and longitude. If the location is ambiguous, pick the most probable coordinates and reflect uncertainty briefly in the summary.`;

export async function POST(request: Request) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "Server misconfiguration: ANTHROPIC_API_KEY is not set." },
      { status: 500 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const query =
    typeof body === "object" &&
    body !== null &&
    "query" in body &&
    typeof (body as { query: unknown }).query === "string"
      ? (body as { query: string }).query.trim()
      : "";

  if (!query) {
    return NextResponse.json({ error: "Missing non-empty \"query\" field." }, { status: 400 });
  }

  const client = new Anthropic({ apiKey });

  let text = "";
  try {
    const message = await client.messages.create({
      model: MODEL,
      max_tokens: 2048,
      system: SYSTEM,
      messages: [{ role: "user", content: query }],
    });

    const block = message.content.find((b) => b.type === "text");
    if (!block || block.type !== "text") {
      return NextResponse.json({ error: "No text response from model." }, { status: 502 });
    }
    text = block.text;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Anthropic request failed";
    return NextResponse.json({ error: message }, { status: 502 });
  }

  try {
    const data = parseDisasterJson(text);
    return NextResponse.json(data);
  } catch {
    return NextResponse.json(
      { error: "Model did not return parseable JSON." },
      { status: 502 },
    );
  }
}
