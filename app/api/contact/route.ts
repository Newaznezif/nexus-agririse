import { NextResponse } from "next/server";
import { getSyncClient, isSyncConfigured } from "@/lib/supabaseAdmin";

const SUBJECTS = ["General Inquiry", "Partnership Request", "Technical Support", "Sales Consultation"] as const;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const requestsByIp = new Map<string, number[]>();

export async function POST(request: Request): Promise<NextResponse> {
  const contentLength = Number(request.headers.get("content-length") || "0");
  if (Number.isFinite(contentLength) && contentLength > 16000) {
    return NextResponse.json({ ok: false, message: "Request body is too large." }, { status: 413 });
  }

  const forwarded = request.headers.get("x-forwarded-for");
  const ip = forwarded?.split(",")[0]?.trim() || "unknown";
  const now = Date.now();
  const windowStart = now - 10 * 60 * 1000;
  const recent = (requestsByIp.get(ip) || []).filter((timestamp) => timestamp > windowStart);
  if (recent.length >= 5) {
    return NextResponse.json({ ok: false, message: "Too many requests. Please try again later." }, { status: 429 });
  }
  requestsByIp.set(ip, [...recent, now]);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Invalid request." }, { status: 400 });
  }

  if (!body || typeof body !== "object") {
    return NextResponse.json({ ok: false, message: "Invalid request." }, { status: 400 });
  }

  const data = body as Record<string, unknown>;
  if (typeof data.website === "string" && data.website.trim() !== "") {
    return NextResponse.json({ ok: true });
  }

  const name = typeof data.name === "string" ? data.name.trim() : "";
  const email = typeof data.email === "string" ? data.email.trim() : "";
  const subject = typeof data.subject === "string" ? data.subject : "";
  const message = typeof data.message === "string" ? data.message.trim() : "";

  if (name.length < 1 || name.length > 120) {
    return NextResponse.json({ ok: false, message: "Please enter a valid name." }, { status: 400 });
  }
  if (email.length > 254 || !EMAIL_REGEX.test(email)) {
    return NextResponse.json({ ok: false, message: "Please enter a valid email address." }, { status: 400 });
  }
  if (!SUBJECTS.includes(subject as (typeof SUBJECTS)[number])) {
    return NextResponse.json({ ok: false, message: "Please select a valid subject." }, { status: 400 });
  }
  if (message.length < 10 || message.length > 4000) {
    return NextResponse.json({ ok: false, message: "Please enter a message between 10 and 4000 characters." }, { status: 400 });
  }

  if (!isSyncConfigured().ok) {
    return NextResponse.json(
      { ok: false, message: "Message submission is unavailable. Please email arusha@agririse.africa." },
      { status: 503 },
    );
  }

  try {
    const { error } = await getSyncClient()
      .from("contact_messages")
      .insert({ name, email, subject, message });
    if (error) {
      return NextResponse.json(
        { ok: false, message: "Unable to send your message. Please email arusha@agririse.africa." },
        { status: 500 },
      );
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { ok: false, message: "Unable to send your message. Please email arusha@agririse.africa." },
      { status: 500 },
    );
  }
}
