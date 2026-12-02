const { onRequest } = require('firebase-functions/v2/https');
const { defineSecret, defineString } = require('firebase-functions/params');
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const cors = require('cors')({ origin: true });
const Stripe = require('stripe');

initializeApp();

const stripeSecretKey = defineSecret('STRIPE_SECRET_KEY');
const stripeWebhookSecret = defineSecret('STRIPE_WEBHOOK_SECRET');
const appUrl = defineString('APP_URL', { default: 'https://show-duino.com' });
const paymentsEnabled = defineString('PAYMENTS_ENABLED', { default: 'false' });
// W18: server-side allowlist. Prices come from Firebase params (set from the
// Stripe dashboard), never from the client. Fill STRIPE_PRICE_* before
// enabling payments; an empty value means that plan cannot be bought.
const priceCreator = defineString('STRIPE_PRICE_CREATOR', { default: '' });
const pricePro = defineString('STRIPE_PRICE_PRO', { default: '' });
const priceEnterprise = defineString('STRIPE_PRICE_ENTERPRISE', { default: '' });
function priceForPlan(planKey) {
  const prices = { creator: priceCreator.value(), pro: pricePro.value(), enterprise: priceEnterprise.value() };
  const priceId = prices[planKey];
  return typeof priceId === 'string' && priceId ? priceId : null;
}

function sendJson(response, status, body) {
  response.status(status).set('Content-Type', 'application/json').send(JSON.stringify(body));
}

function requirePaymentsEnabled() {
  if (paymentsEnabled.value() !== 'true') {
    const error = new Error('Payments are not currently enabled.');
    error.statusCode = 503;
    throw error;
  }
}

async function verifyUser(request) {
  const authorization = request.headers.authorization || '';
  if (!authorization.startsWith('Bearer ')) {
    const error = new Error('Authentication is required.');
    error.statusCode = 401;
    throw error;
  }

  const idToken = authorization.substring(7);
  return getAuth().verifyIdToken(idToken);
}

function safeReturnUrl(value, fallbackPath) {
  const fallback = new URL(fallbackPath, appUrl.value());
  if (!value) return fallback.toString();

  // W40: accept relative URLs by resolving them against the configured origin.
  // new URL('/account.html', origin) works; new URL('/account.html') throws.
  let requested;
  try {
    requested = new URL(value, appUrl.value());
  } catch {
    return fallback.toString();
  }
  const allowedOrigin = new URL(appUrl.value()).origin;
  if (requested.origin !== allowedOrigin) return fallback.toString();
  return requested.toString();
}

async function findOrCreateCustomer(stripe, user) {
  const userRef = getFirestore().doc(`users/${user.uid}`);
  const snapshot = await userRef.get();
  const existingCustomerId = snapshot.exists ? snapshot.data().stripeCustomerId : null;
  if (existingCustomerId) return existingCustomerId;

  const customer = await stripe.customers.create({
    email: user.email || undefined,
    metadata: { firebaseUid: user.uid }
  });

  await userRef.set({
    email: user.email || null,
    stripeCustomerId: customer.id,
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });

  return customer.id;
}

exports.createCheckoutSession = onRequest(
  { secrets: [stripeSecretKey], region: 'europe-west2' },
  (request, response) => cors(request, response, async () => {
    try {
      requirePaymentsEnabled();
      if (request.method !== 'POST') return sendJson(response, 405, { error: 'Method not allowed.' });

      const user = await verifyUser(request);
      const { planKey, successUrl, cancelUrl } = request.body || {};
      if (!planKey) return sendJson(response, 400, { error: 'planKey is required.' });
      // W18: any client-supplied priceId is ignored. Only the server-side
      // allowlist decides which Stripe price a plan buys; an unknown planKey
      // (or a plan with no configured price) is rejected here.
      const priceId = priceForPlan(planKey);
      if (!priceId) return sendJson(response, 400, { error: 'Unknown plan.' });

      const stripe = new Stripe(stripeSecretKey.value());
      const customerId = await findOrCreateCustomer(stripe, user);
      // W69: a retried request must not create a second Checkout Session.
      // The client sends one idempotencyToken per checkout attempt (new token
      // per attempt; reuse the same token only when retrying the same attempt).
      const clientToken = String((request.body || {}).idempotencyToken || '').trim();
      if (!clientToken) return sendJson(response, 400, { error: 'idempotencyToken is required.' });
      const idempotencyKey = `checkout:${user.uid}:${planKey}:${clientToken}`;
      const session = await stripe.checkout.sessions.create({
        mode: 'subscription',
        customer: customerId,
        line_items: [{ price: priceId, quantity: 1 }],
        success_url: safeReturnUrl(successUrl, '/account.html?checkout=success'),
        cancel_url: safeReturnUrl(cancelUrl, '/pricing.html?checkout=cancelled'),
        allow_promotion_codes: true,
        client_reference_id: user.uid,
        subscription_data: {
          metadata: { firebaseUid: user.uid, planKey }
        },
        metadata: { firebaseUid: user.uid, planKey }
      }, { idempotencyKey });

      return sendJson(response, 200, { url: session.url });
    } catch (error) {
      console.error('createCheckoutSession failed', error);
      return sendJson(response, 500, { error: 'Checkout could not be started. Please try again.' });
    }
  })
);

exports.createPortalSession = onRequest(
  { secrets: [stripeSecretKey], region: 'europe-west2' },
  (request, response) => cors(request, response, async () => {
    try {
      requirePaymentsEnabled();
      if (request.method !== 'POST') return sendJson(response, 405, { error: 'Method not allowed.' });

      const user = await verifyUser(request);
      const userSnapshot = await getFirestore().doc(`users/${user.uid}`).get();
      const customerId = userSnapshot.exists ? userSnapshot.data().stripeCustomerId : null;
      if (!customerId) return sendJson(response, 404, { error: 'No Stripe customer exists for this account.' });

      const stripe = new Stripe(stripeSecretKey.value());
      const session = await stripe.billingPortal.sessions.create({
        customer: customerId,
        return_url: safeReturnUrl(request.body && request.body.returnUrl, '/account.html')
      });

      return sendJson(response, 200, { url: session.url });
    } catch (error) {
      console.error('createPortalSession failed', error);
      return sendJson(response, 500, { error: 'The billing portal could not be opened. Please try again.' });
    }
  })
);

exports.stripeWebhook = onRequest(
  { secrets: [stripeSecretKey, stripeWebhookSecret], region: 'europe-west2' },
  async (request, response) => {
    try {
      const stripe = new Stripe(stripeSecretKey.value());
      const signature = request.headers['stripe-signature'];
      const event = stripe.webhooks.constructEvent(request.rawBody, signature, stripeWebhookSecret.value());

      if (event.type === 'checkout.session.completed') {
        const session = event.data.object;
        const uid = session.metadata && session.metadata.firebaseUid;
        const planKey = session.metadata && session.metadata.planKey;
        if (uid) {
          // W18: verify the subscription's price matches the recorded plan
          // before marking it active. A mismatched price is never 'active'.
          let priceMatches = false;
          try {
            const subscription = await stripe.subscriptions.retrieve(session.subscription);
            const itemPrice = subscription?.items?.data?.[0]?.price?.id || null;
            priceMatches = Boolean(planKey && itemPrice && itemPrice === priceForPlan(planKey));
          } catch (verifyError) {
            console.error('stripeWebhook price verification failed', verifyError);
          }
          await getFirestore().doc(`users/${uid}`).set({
            stripeCustomerId: session.customer,
            subscriptionId: session.subscription,
            subscriptionPlan: planKey || 'unknown',
            subscriptionStatus: priceMatches ? 'active' : 'price_mismatch',
            updatedAt: FieldValue.serverTimestamp()
          }, { merge: true });
          if (!priceMatches) console.error('stripeWebhook: subscription price does not match plan', { uid, planKey });
        }
      }

      if (event.type === 'customer.subscription.updated' || event.type === 'customer.subscription.deleted') {
        const subscription = event.data.object;
        const uid = subscription.metadata && subscription.metadata.firebaseUid;
        if (uid) {
          await getFirestore().doc(`users/${uid}`).set({
            subscriptionId: subscription.id,
            subscriptionPlan: subscription.metadata.planKey || 'unknown',
            subscriptionStatus: subscription.status,
            subscriptionCurrentPeriodEnd: subscription.current_period_end || null,
            updatedAt: FieldValue.serverTimestamp()
          }, { merge: true });
        }
      }

      return sendJson(response, 200, { received: true });
    } catch (error) {
      console.error('stripeWebhook failed', error);
      return sendJson(response, 400, { error: `Webhook error: ${error.message}` });
    }
  }
);
