// Copy this file to runtime-config.js during deployment, then fill in the
// deployment's own values. Never commit secret keys. The Supabase
// publishable key is a public identifier, but keep live values in your
// deployment environment so test and production remain separate.
// W31: regenerated from config/runtime-config.js with values blanked —
// every key in the live file must appear here (see tests/runtime-config-shape.test.cjs).
// W39: googleSignIn is false by design until Google is enabled in Supabase
// and a real login has been tested (see W5-05 below). Google sign-in is off.
window.SHOWDUINO_CONFIG = Object.freeze({
  environment: 'development',
  features: {
    supabase: true,
    authentication: true,
    // W5-05: keep false until Google is enabled in Supabase and a real login has been tested.
    googleSignIn: false,
    cloudSync: true,
    firebase: false,
    stripe: false,
    subscriptions: false
  },
  supabase: {
    url: '',
    publishableKey: ''
  },
  firebase: {
    apiKey: '',
    authDomain: '',
    projectId: '',
    storageBucket: '',
    messagingSenderId: '',
    appId: ''
  },
  // W5-08: Cloudflare Turnstile SITE key (public). Empty = off. Set this and deploy
  // BEFORE turning CAPTCHA on in Supabase Auth, or sign-in will fail.
  captcha: {
    provider: 'turnstile',
    siteKey: ''
  },
  // W39: Google sign-in redirect. When googleSignIn is enabled, redirectTo is
  // derived at runtime from window.location.origin + '/welcome.html' against
  // the allowlist below — do not hard-code the production URL here.
  googleCallback: {
    allowlistOrigins: ['https://show-duino.com']
  },
  stripe: {
    publishableKey: '',
    checkoutEndpoint: '/api/createCheckoutSession',
    portalEndpoint: '/api/createPortalSession'
  },
  plans: {
    creator: '',
    pro: '',
    enterprise: ''
  }
});
