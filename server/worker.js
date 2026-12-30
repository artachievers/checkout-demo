// Art Achievers checkout server (Cloudflare Worker) - READY, NOT DEPLOYED YET.
//
// What it does:
//   POST /api/checkout  { product, email, quantity, return_url }
//   -> creates a PayDream checkout session (Integrations API)
//   -> returns { checkout_url } which the demo page loads inside its
//      checkout window, so the buyer never leaves the page.
//   POST /api/webhook   <- PayDream payment events (verified by signature)
//
// Secrets (set on the Worker, NEVER in code or in this repo):
//   PAYDREAM_API_KEY        live key from PayDream > Integrations
//   PAYDREAM_WEBHOOK_SECRET signing secret from PayDream > Integrations
// Deploy:  wrangler secret put PAYDREAM_API_KEY
//          wrangler secret put PAYDREAM_WEBHOOK_SECRET
//          wrangler deploy
// Then set CHECKOUT_API_URL in index.html to
//   https://<worker-name>.<account>.workers.dev/api/checkout
//
// PayDream docs: https://paydream.io/en-developers
// Note: there is no sandbox - a paid product is really charged with
// either key. Test the full flow with a $0 checkout-page product first.

const ALLOWED_ORIGINS = [
  "https://artachievers.github.io",
  "https://artachievers.com",
];

function corsHeaders(origin) {
  const allowed = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}

function json(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders(origin) },
  });
}

async function createCheckout(request, env, origin) {
  if (!env.PAYDREAM_API_KEY) {
    return json({ error: "server_not_configured" }, 503, origin);
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "bad_json" }, 400, origin);
  }
  const product = String(body.product || "");
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(product)) {
    return json({ error: "bad_product" }, 400, origin);
  }
  // Our own reference; comes back in the webhook as sellerReference.
  const ref = "demo_" + crypto.randomUUID().replace(/-/g, "").slice(0, 24);

  const res = await fetch("https://paydream.io/api/v1/checkout-sessions?lang=en", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + env.PAYDREAM_API_KEY,
    },
    body: JSON.stringify({
      product,
      ref,
      return_url: body.return_url || "https://artachievers.github.io/checkout-demo/",
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return json(
      { error: (data.error && data.error.code) || "paydream_error" },
      502,
      origin
    );
  }
  const checkoutUrl =
    data.checkout_url || data.checkoutUrl || data.url || data.payment_url || null;
  if (!checkoutUrl) {
    return json({ error: "no_checkout_url" }, 502, origin);
  }
  return json({ checkout_url: checkoutUrl, ref }, 200, origin);
}

async function verifyWebhook(request, env) {
  // Signature: HMAC-SHA256 hex of "{timestamp}.{raw body}" with the
  // signing secret; reject timestamps more than 5 minutes off.
  const timestamp = request.headers.get("X-Paydream-Timestamp") || "";
  const signature = request.headers.get("X-Paydream-Signature") || "";
  const raw = await request.text();
  const ts = Number(timestamp);
  if (!ts || Math.abs(Date.now() / 1000 - ts) > 300) return null;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(env.PAYDREAM_WEBHOOK_SECRET || ""),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(timestamp + "." + raw)
  );
  const expected = [...new Uint8Array(mac)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  if (expected.length !== signature.length) return null;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  }
  if (diff !== 0) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function handleWebhook(request, env, origin) {
  const event = await verifyWebhook(request, env);
  if (!event) return json({ error: "bad_signature" }, 401, origin);
  // TODO when accounts exist: on payment.completed, save the purchased
  // file to the buyer's account (match by buyer email / sellerReference)
  // so it stays available after they close the website.
  // Treat an order as paid ONLY from this signed webhook (or the
  // orders API), never from the buyer reaching the return URL.
  return json({ ok: true }, 200, origin);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }
    if (request.method === "POST" && url.pathname === "/api/checkout") {
      return createCheckout(request, env, origin);
    }
    if (request.method === "POST" && url.pathname === "/api/webhook") {
      return handleWebhook(request, env, origin);
    }
    return json({ error: "not_found" }, 404, origin);
  },
};
