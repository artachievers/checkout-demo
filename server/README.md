# Checkout server (ready, not deployed)

Demo page: https://artachievers.github.io/checkout-demo/
(noindex, testing only. The real website artachievers.com is untouched.)

## What is ready
- Demo page: cart -> CHECK OUT opens a checkout window inside the page
  (email, guest note, order summary $6, secure card slot).
- `worker.js`: Cloudflare Worker that creates a PayDream checkout
  session via the Integrations API and verifies payment webhooks.
  No API key in code - keys are Worker secrets.

## What is left (needs Faisal's free Cloudflare account)
1. Create free Cloudflare account (Faisal's own step).
2. Deploy the Worker:
   - `wrangler secret put PAYDREAM_API_KEY` (paste the live key there,
     never in chat or code)
   - `wrangler secret put PAYDREAM_WEBHOOK_SECRET`
   - `wrangler deploy`
3. Put the Worker URL into `CHECKOUT_API_URL` in `../index.html`.
4. In PayDream > Integrations, set the webhook URL to
   `https://<worker>/api/webhook` and keep return domains allowed:
   artachievers.github.io (demo) and artachievers.com (later).
5. Test first with a $0 checkout-page product: PayDream has no
   sandbox, a paid product is really charged with either key.

## Notes from PayDream docs (paydream.io/en-developers)
- Payment always completes in PayDream's secure checkout (Stripe);
  embed loads it in a window on our page, buyer does not leave.
- An order counts as paid only after the signed webhook
  (payment.completed) or the orders API - never the return URL.
- Seller cannot buy their own product; Pakistan buyers cannot pay
  yet (buyer countries limited). Test as a different buyer.
