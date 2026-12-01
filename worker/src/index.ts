export interface Env {
  DB: D1Database;
  ALLOWED_ORIGINS?: string;
  NOTIFY_WEBHOOK_URL?: string;
}

interface EnquiryPayload {
  parent_name?: unknown;
  phone?: unknown;
  class_level?: unknown;
  subjects?: unknown;
  message?: unknown;
  website?: unknown;
}

interface ValidatedEnquiry {
  parentName: string;
  phone: string;
  classLevel: number | null;
  subjects: string[];
  message: string;
}

function buildCorsHeaders(origin: string | null, allowedOriginsRaw?: string): Headers {
  const headers = new Headers();
  const allowed = (allowedOriginsRaw ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  if (origin && allowed.includes(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Vary", "Origin");
  }
  headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Content-Type");
  headers.set("Access-Control-Max-Age", "86400");
  return headers;
}

function jsonResponse(
  body: unknown,
  status: number,
  corsHeaders: Headers,
): Response {
  const headers = new Headers(corsHeaders);
  headers.set("Content-Type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(body), { status, headers });
}

function validateEnquiry(
  raw: EnquiryPayload,
): { ok: true; data: ValidatedEnquiry } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};

  const parentName = typeof raw.parent_name === "string" ? raw.parent_name.trim() : "";
  if (!parentName) {
    errors.parent_name = "Please enter your name.";
  } else if (parentName.length > 100) {
    errors.parent_name = "Name must be 100 characters or fewer.";
  }

  const phone = typeof raw.phone === "string" ? raw.phone.trim() : "";
  const digits = phone.replace(/\D/g, "");
  if (!phone) {
    errors.phone = "Please enter your phone number.";
  } else if (digits.length < 10 || digits.length > 15 || phone.length > 30) {
    errors.phone = "Please enter a valid 10-digit phone number.";
  }

  let classLevel: number | null = null;
  if (raw.class_level !== null && raw.class_level !== undefined && raw.class_level !== "") {
    const parsed = Number(raw.class_level);
    if (!Number.isInteger(parsed) || parsed < 3 || parsed > 10) {
      errors.class_level = "Please choose a class between 3 and 10.";
    } else {
      classLevel = parsed;
    }
  }

  const subjects: string[] = [];
  if (Array.isArray(raw.subjects)) {
    for (const item of raw.subjects.slice(0, 20)) {
      if (typeof item === "string" && item.trim()) {
        subjects.push(item.trim().slice(0, 80));
      }
    }
  }

  const message = typeof raw.message === "string" ? raw.message.trim() : "";
  if (message.length > 2000) {
    errors.message = "Message must be 2000 characters or fewer.";
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    data: { parentName, phone, classLevel, subjects, message },
  };
}

async function notifyWebhook(webhookUrl: string, enquiry: ValidatedEnquiry): Promise<void> {
  const lines = [
    `New Perfect Tuition enquiry`,
    `Name: ${enquiry.parentName}`,
    `Phone: ${enquiry.phone}`,
    enquiry.classLevel ? `Class: ${enquiry.classLevel}` : null,
    enquiry.subjects.length ? `Subjects: ${enquiry.subjects.join(", ")}` : null,
    enquiry.message ? `Message: ${enquiry.message}` : null,
  ].filter(Boolean);

  await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: lines.join("\n"), enquiry }),
  });
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const corsHeaders = buildCorsHeaders(request.headers.get("Origin"), env.ALLOWED_ORIGINS);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (url.pathname === "/health" && request.method === "GET") {
      return jsonResponse({ ok: true }, 200, corsHeaders);
    }

    if (url.pathname !== "/v1/enquiries") {
      return jsonResponse({ error: "Not found" }, 404, corsHeaders);
    }

    if (request.method !== "POST") {
      return jsonResponse({ error: "Method not allowed" }, 405, corsHeaders);
    }

    let body: EnquiryPayload;
    try {
      body = (await request.json()) as EnquiryPayload;
    } catch {
      return jsonResponse({ error: "Invalid JSON body" }, 400, corsHeaders);
    }

    // Honeypot: pretend to succeed for bots without storing or notifying.
    if (typeof body.website === "string" && body.website.trim().length > 0) {
      return jsonResponse({ ok: true }, 200, corsHeaders);
    }

    const validation = validateEnquiry(body);
    if (!validation.ok) {
      return jsonResponse({ errors: validation.errors }, 400, corsHeaders);
    }

    const { data } = validation;
    await env.DB.prepare(
      "INSERT INTO enquiries (parent_name, phone, class_level, subjects, message) VALUES (?1, ?2, ?3, ?4, ?5)",
    )
      .bind(data.parentName, data.phone, data.classLevel, JSON.stringify(data.subjects), data.message)
      .run();

    if (env.NOTIFY_WEBHOOK_URL) {
      ctx.waitUntil(notifyWebhook(env.NOTIFY_WEBHOOK_URL, data));
    }

    return jsonResponse({ ok: true }, 201, corsHeaders);
  },
} satisfies ExportedHandler<Env>;
