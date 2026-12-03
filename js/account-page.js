/* global ShowduinoSupabase */
(function () {
  'use strict';

  const elements = {};
  const params = new URLSearchParams(window.location.search);
  const confirmationReturn = params.get('confirmed') === '1';
  // Supabase reports expired or invalid email links in the URL query or hash.
  // Never print the raw description from the URL into the page.
  const hashParams = new URLSearchParams((window.location.hash || '').replace(/^#/, ''));
  const linkErrorCode = params.get('error_code') || hashParams.get('error_code') || '';
  const linkHasError = Boolean(linkErrorCode || params.has('error') || hashParams.has('error'));
  const authLinkError = !linkHasError ? '' :
    linkErrorCode === 'otp_expired'
      ? 'This Showduino confirmation or password reset link has expired or was already used. Request a fresh link and try again.'
      : 'That Showduino sign-in or recovery link could not be used. Please request a new email link.';
  // Remove the error from the address bar once read, so a refresh or a shared link
  // does not keep showing it (and nothing from the URL is ever rendered).
  if (linkHasError) {
    try { window.history?.replaceState?.(null, '', confirmationReturn ? 'account.html?confirmed=1' : 'account.html'); } catch (_) {}
  }
  // A recovery link carries type=recovery. If Supabase cannot turn it into a recovery
  // session (malformed, tampered or already exchanged), say so instead of silently
  // showing the sign-in form.
  const recoveryLinkInUrl = !linkHasError && (hashParams.get('type') === 'recovery' || params.get('type') === 'recovery');
  const RECOVERY_LINK_UNUSABLE = 'That password reset link could not be used. It may be incomplete, expired or already used. Request a fresh link with “Forgot password?”.';
  const welcomesHauntSync = params.get('next') === 'welcome' || confirmationReturn;
  let recoveryMode = false;
  let accountRevision = 0;

  function byId(id) { return document.getElementById(id); }
  function setStatus(message, type) { elements.status.textContent = message; elements.status.className = `status-banner${type ? ` ${type}` : ''}`; }
  // Supabase only rate-limits, or fails to send, a recovery or confirmation email when
  // the address really has an account, so ANY answer from the server must read the same
  // as success; showing it would reveal which addresses are registered (W5-02).
  // Only a request that never reached the server is reported as an error.
  const UNREACHABLE = 'Showduino could not be reached. Check your connection and try again.';
  // Answers that are the same for every address (a failed security check, a badly formed
  // address) reveal nothing and must be shown, or people are told an email is coming when
  // it is not.
  function sameForEveryAddress(error) {
    const text = `${error?.code || ''} ${error?.message || ''}`;
    return /captcha/i.test(text) || /email_address_invalid|invalid format|unable to validate email/i.test(text);
  }
  function serverAnswered(error) { return Number(error?.status) >= 400 && !sameForEveryAddress(error); }
  function emailRequestError(error) {
    if (/captcha/i.test(`${error?.code || ''} ${error?.message || ''}`)) return 'The security check did not pass. Complete it again, then retry.';
    if (sameForEveryAddress(error)) return 'Check the email address and try again.';
    return UNREACHABLE;
  }
  const NEUTRAL_SIGNUP ='Check your inbox to finish creating your Showduino ID. If you already have one, sign in or use “Forgot password?”. The email can take a few minutes; check spam too.';
  function friendlyAuthMessage(error, fallback) {
    const message = String(error?.message || fallback || 'Something went wrong.');
    if (/invalid login credentials/i.test(message)) return 'That email address and password did not match. If you just signed up, make sure the confirmation email has been opened first.';
    // Never confirm or deny that an address already has an account (W5-02).
    if (/already (been )?registered|already exists|user_already_exists|email_exists/i.test(message)) return NEUTRAL_SIGNUP;
    if (/email not confirmed/i.test(message)) return 'Your Showduino ID is waiting for email confirmation. Open the confirmation email, or use “Resend confirmation”.';
    if (/expired|invalid.*link|token/i.test(message)) return 'That confirmation link has expired or has already been used. Enter your email and choose “Resend confirmation”.';
    return message;
  }
  function escapeHtml(value) { return String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#039;'); }
  function localProjects() { try { const stored = JSON.parse(localStorage.getItem('showduino_local_projects') || '[]'); return Array.isArray(stored) ? stored : []; } catch (_) { return []; } }

  async function renderProjects(user, revision = accountRevision) {
    elements.projectList.innerHTML = '';
    let cloud = [];
    if (user) { try { cloud = await window.ShowduinoSupabase.listProjects(); } catch (error) { if (revision === accountRevision) setStatus(`Signed in, but cloud projects could not be loaded: ${error.message}`, 'error'); } }
    if (revision !== accountRevision) return;
    const cloudIds = new Set(cloud.map((project) => project.id));
    const local = localProjects().filter((project) => !cloudIds.has(project.id));
    if (!cloud.length && !local.length) { elements.projectList.innerHTML = '<p class="muted">No shows yet. Open Studio and create your first Showduino production.</p>'; return; }
    cloud.forEach((project) => {
      const item = document.createElement('article'); item.className = 'project-item';
      item.innerHTML = `<div><strong>${escapeHtml(project.name || 'Untitled Show')}</strong><div class="muted">Updated ${escapeHtml(new Date(project.updated_at).toLocaleString())}</div></div><span class="badge">CLOUD</span>`;
      item.addEventListener('click', () => { sessionStorage.setItem('showduino_open_cloud_project', project.id); window.location.href = 'studio.html'; });
      item.tabIndex = 0; item.setAttribute('role','button'); item.addEventListener('keydown',(event)=>{ if(event.key==='Enter'||event.key===' ') item.click(); }); elements.projectList.appendChild(item);
    });
    local.forEach((project) => { const item=document.createElement('article'); item.className='project-item'; item.innerHTML=`<div><strong>${escapeHtml(project.name || 'Untitled Show')}</strong><div class="muted">Updated ${escapeHtml(project.updatedAt || 'on this device')}</div></div><span class="badge">THIS DEVICE</span>`; elements.projectList.appendChild(item); });
  }

  // Google sign-in stays hidden until the founder has enabled the provider in Supabase
  // and proved a real login (W5-05); then set features.googleSignIn = true.
  function googleEnabled() { return window.SHOWDUINO_CONFIG?.features?.googleSignIn === true; }
  function showSignedOut() { if (recoveryMode) return; elements.authForms.hidden=false; elements.googlePanel.hidden=!googleEnabled(); elements.accountPanel.hidden=true; elements.recoveryPanel.hidden=true; elements.hauntsyncNext.hidden=true; if (elements.ageConfirmPanel) elements.ageConfirmPanel.hidden = true; }
  async function showSignedIn(user, revision = accountRevision) {
    if (recoveryMode) return; elements.authForms.hidden=true; elements.googlePanel.hidden=true; elements.accountPanel.hidden=false; elements.recoveryPanel.hidden=true;
    // W01: Google returnees and pre-gate accounts confirm here before any
    // publishing UI is shown. Local Studio use is not blocked by this view gate.
    const needsAgeConfirmation = await showAgeInterstitialIfNeeded(revision);
    if (revision !== accountRevision || recoveryMode) return;
    if (needsAgeConfirmation) { await renderProjects(user, revision); return; }
    elements.hauntsyncNext.hidden = !welcomesHauntSync;
    let displayName=user.user_metadata?.display_name || 'Showduino Creator'; try { const profile=await window.ShowduinoSupabase.getProfile(); if(profile?.display_name) displayName=profile.display_name; } catch (_) {}
    if (revision !== accountRevision || recoveryMode) return;
    elements.accountName.textContent=displayName; elements.accountEmail.textContent=user.email || '';
    setStatus(confirmationReturn ? 'Email confirmed — welcome to Showduino. Your Showduino ID is ready.' : 'Signed in. Your cloud shows are ready.','success'); await renderProjects(user, revision);
  }
  function showRecoveryMode() { recoveryMode=true; elements.authForms.hidden=true; elements.accountPanel.hidden=true; elements.googlePanel.hidden=true; elements.recoveryPanel.hidden=false; elements.hauntsyncNext.hidden=true; setStatus('Password reset link accepted. Choose a new password below.','success'); }

  async function checkGoogleProvider() {
    elements.googleButton.disabled = true;
    elements.googleNote.textContent = 'Checking whether Google sign-in is available…';
    const cfg = window.SHOWDUINO_CONFIG?.supabase;
    if (!cfg?.url || !cfg?.publishableKey) {
      elements.googleNote.textContent = 'Google sign-in is unavailable at the moment. Email and password still work below.';
      return;
    }
    try {
      // Public read-only GoTrue settings. Do not expose or require a provider secret.
      const endpoint = new URL('/auth/v1/settings', cfg.url);
      const response = await fetch(endpoint.href, {
        headers: {'apikey': cfg.publishableKey},
        cache:'no-store'
      });
      if (!response.ok) throw Error('Unable to check Google sign-in settings.');
      const settings = await response.json();
      if (settings?.external?.google === true) {
        elements.googleButton.disabled = false;
        elements.googleNote.textContent = 'Continue securely with Google. You will return to HauntSync after signing in.';
      } else {
        elements.googleNote.textContent = 'Google sign-in is being configured. You can create your Showduino ID using email below.';
      }
    } catch (_) {
      elements.googleNote.textContent = 'Google availability could not be verified. Please use email sign-in for now.';
    }
  }

  async function handleGoogleSignIn() {
    if (elements.googleButton.disabled) return;
    elements.googleButton.disabled = true;
    setStatus('Opening Google sign-in…');
    try {
      await window.ShowduinoSupabase.signInWithGoogle();
      // Supabase sends the browser to Google. Do not claim a completed
      // session until the return page receives and confirms it.
    } catch (error) {
      const message = String(error?.message || '');
      if (/provider.+(disabled|not enabled)|unsupported provider/i.test(message)) {
        setStatus('Google sign-in is not enabled in Showduino Supabase yet. Use email sign-in for now or ask the site owner to finish the Google provider setup.','error');
      } else {
        setStatus(friendlyAuthMessage(error,'Google sign-in could not start. You can still use email and password.'),'error');
      }
      // The page only enables the button after the provider-settings check succeeds.
      elements.googleButton.disabled = false;
    }
  }

  // Bot protection (W5-08): every email-sending or password request carries a single-use
  // Turnstile token when SHOWDUINO_CONFIG.captcha.siteKey is set; the widget is reset after.
  async function withCaptcha(run) {
    const captcha = window.ShowduinoCaptcha;
    try { return await run(captcha?.enabled?.() ? await captcha.token() : undefined); }
    finally { captcha?.reset?.(); }
  }
  async function handleSignIn(event) { event.preventDefault(); setStatus('Signing in…'); try { await withCaptcha((token) => window.ShowduinoSupabase.signIn(elements.loginEmail.value.trim(),elements.loginPassword.value,token)); } catch(error){ setStatus(friendlyAuthMessage(error,'Sign in failed.'),'error'); } }
  async function handleRegister(event) {
    event.preventDefault(); setStatus('Creating your Showduino account…');
    try {
      if (!elements.registerAgeConfirm?.checked) throw Error('You must be 14 or older to create a Showduino ID. Tick \u201cI am 14 years old or older\u201d to continue.');
      if (elements.registerPassword.value.length < 12) throw Error('Choose a password with at least 12 characters.');
      const email=elements.registerEmail.value.trim();
      const data=await withCaptcha((token) => window.ShowduinoSupabase.register(email,elements.registerPassword.value,elements.registerName.value.trim(),token,true));
      sessionStorage.setItem('showduino_pending_confirmation_email',email); elements.registerPassword.value='';
      setStatus(data.session ? 'Account created and signed in.' : NEUTRAL_SIGNUP,'success');
    } catch(error){
      // A rate limit or a failed email on sign-up is per address, so it would reveal an
      // existing account; password rules and disabled sign-up are not, and still show.
      const status = Number(error?.status) || 0;
      if ((status === 429 || status >= 500) && !sameForEveryAddress(error)) { setStatus(NEUTRAL_SIGNUP,'success'); return; }
      if (sameForEveryAddress(error)) { setStatus(emailRequestError(error),'error'); return; }
      setStatus(friendlyAuthMessage(error,'Account creation failed.'),'error');
    }
  }
  // W01: post-OAuth interstitial. Google sign-in cannot carry the registration
  // checkbox, so a Google returnee who has never confirmed sees the interstitial
  // (edit 1) and publishing/posting stay blocked server-side until confirm_age()
  // records it. This client-side gate is UX only; the RPC + triggers are the gate.
  async function handleAgeConfirm() {
    if (!elements.ageConfirmButton) return;
    elements.ageConfirmButton.disabled = true;
    elements.ageConfirmStatus.textContent = 'Recording your confirmation\u2026';
    try {
      await window.ShowduinoSupabase.confirmAge();
      elements.ageConfirmPanel.hidden = true;
      setStatus('Age confirmed \u2014 welcome to Showduino. Your Showduino ID is ready.','success');
      const user = await window.ShowduinoSupabase.getCurrentUser();
      if (user) await showSignedIn(user);
    } catch (error) {
      elements.ageConfirmStatus.textContent = friendlyAuthMessage(error,'Your confirmation could not be recorded. Try again.');
    } finally {
      elements.ageConfirmButton.disabled = false;
    }
  }
  async function showAgeInterstitialIfNeeded(revision) {
    // Returns true when the interstitial is shown (caller must not show the
    // signed-in publishing UI yet). Existing accounts created before this gate
    // are asked once, on next sign-in; nothing about them is deleted.
    let confirmed = false;
    try { confirmed = await window.ShowduinoSupabase.getAgeConfirmation(); } catch (_) { confirmed = false; }
    if (revision !== accountRevision || recoveryMode) return false;
    if (confirmed) { if (elements.ageConfirmPanel) elements.ageConfirmPanel.hidden = true; return false; }
    if (elements.ageConfirmPanel) elements.ageConfirmPanel.hidden = false;
    if (elements.accountPanel) elements.accountPanel.hidden = true;
    if (elements.hauntsyncNext) elements.hauntsyncNext.hidden = true;
    setStatus('Confirm you are 14 or older to finish setting up your Showduino ID.','error');
    return true;
  }
  async function handleResendConfirmation() {
    const email=elements.registerEmail.value.trim() || elements.loginEmail.value.trim() || sessionStorage.getItem('showduino_pending_confirmation_email') || '';
    if(!email){ setStatus('Enter the email address you used to create your Showduino ID, then tap “Resend confirmation”.','error'); return; }
    setStatus('Sending a fresh Showduino confirmation email…');
    const neutral = 'If that address has an unconfirmed Showduino ID, a fresh confirmation email is on its way. Check your inbox and spam folder. If you asked for one in the last minute, use that email.';
    try { await withCaptcha((token) => window.ShowduinoSupabase.resendConfirmation(email,token)); sessionStorage.setItem('showduino_pending_confirmation_email',email); setStatus(neutral,'success'); }
    catch(error){ if (serverAnswered(error)) { sessionStorage.setItem('showduino_pending_confirmation_email',email); setStatus(neutral,'success'); } else setStatus(emailRequestError(error),'error'); }
  }
  async function handleForgotPassword() {
    const email=elements.loginEmail.value.trim(); if(!email){ setStatus('Enter your email address in the Sign in box first, then tap “Forgot password?”.','error'); elements.loginEmail.focus(); return; }
    const neutral = 'If a Showduino account exists for that address, a reset link is on its way. Check your inbox and spam folder. If you asked for one in the last minute, use that email.';
    setStatus('Sending password reset email…');
    try { await withCaptcha((token) => window.ShowduinoSupabase.requestPasswordReset(email,token)); setStatus(neutral,'success'); }
    catch(error){ if (serverAnswered(error)) setStatus(neutral,'success'); else setStatus(emailRequestError(error),'error'); }
  }
  async function handleRecoverySubmit(event) {
    event.preventDefault(); const password=elements.recoveryPassword.value; const confirm=elements.recoveryPasswordConfirm.value;
    if(password!==confirm){ setStatus('The two passwords do not match.','error'); return; }
    if(password.length<12){ setStatus('Choose a new password with at least 12 characters.','error'); return; }
    setStatus('Saving your new password…');
    try { await withCaptcha((token) => window.ShowduinoSupabase.updatePassword(password, token)); recoveryMode=false; elements.recoveryForm.reset(); history.replaceState(null,'','account.html'); const user=await window.ShowduinoSupabase.getCurrentUser(); if(user) await showSignedIn(user); else { showSignedOut(); setStatus('Password updated. Sign in with your new password.','success'); } }
    catch(error){ setStatus(friendlyAuthMessage(error,'Your password could not be updated.'),'error'); }
  }
  async function handleSignOut() {
    if (elements.signOutButton.disabled) return;
    elements.signOutButton.disabled = true;
    elements.signOutButton.textContent = 'Signing out…';
    setStatus('Signing out…');
    try {
      await window.ShowduinoSupabase.signOut();
      accountRevision += 1;
      showSignedOut();
      setStatus('You have signed out.');
      await renderProjects(null);
    } catch (error) {
      setStatus(friendlyAuthMessage(error, 'Sign out failed. Please try again.'), 'error');
    } finally {
      elements.signOutButton.disabled = false;
      elements.signOutButton.textContent = 'Sign out';
    }
  }

  function initialise() {
    ['status','authForms','accountPanel','recoveryPanel','loginForm','registerForm','recoveryForm','loginEmail','loginPassword','registerName','registerEmail','registerPassword','recoveryPassword','recoveryPasswordConfirm','accountName','accountEmail','projectList','signOutButton','forgotPasswordButton','resendConfirmationButton'].forEach(()=>{});
    elements.googlePanel=byId('google-auth-panel'); elements.googleButton=byId('google-signin-button'); elements.googleNote=byId('google-signin-note'); elements.hauntsyncNext=byId('hauntsync-account-next'); elements.status=byId('account-status'); elements.authForms=byId('auth-forms'); elements.accountPanel=byId('account-panel'); elements.recoveryPanel=byId('password-recovery-panel'); elements.loginForm=byId('login-form'); elements.registerForm=byId('register-form'); elements.recoveryForm=byId('password-recovery-form'); elements.loginEmail=byId('login-email'); elements.loginPassword=byId('login-password'); elements.registerName=byId('register-name'); elements.registerEmail=byId('register-email'); elements.registerPassword=byId('register-password'); elements.recoveryPassword=byId('recovery-password'); elements.recoveryPasswordConfirm=byId('recovery-password-confirm'); elements.accountName=byId('account-name'); elements.accountEmail=byId('account-email'); elements.projectList=byId('project-list'); elements.signOutButton=byId('sign-out-button'); elements.forgotPasswordButton=byId('forgot-password-button'); elements.resendConfirmationButton=byId('resend-confirmation-button');
    // W01: 14+ age gate. The checkbox is required by the form; handleRegister also
    // refuses without it, and the interstitial below covers Google sign-ins, which
    // cannot carry a checkbox through OAuth.
    elements.registerAgeConfirm=byId('register-age-confirm'); elements.ageConfirmPanel=byId('age-confirm-panel'); elements.ageConfirmButton=byId('age-confirm-button'); elements.ageConfirmSignOutButton=byId('age-confirm-signout-button'); elements.ageConfirmStatus=byId('age-confirm-status');
    elements.ageConfirmButton?.addEventListener('click',handleAgeConfirm); elements.ageConfirmSignOutButton?.addEventListener('click',handleSignOut);
    const pendingEmail=sessionStorage.getItem('showduino_pending_confirmation_email'); if(pendingEmail){ elements.registerEmail.value=pendingEmail; elements.loginEmail.value=pendingEmail; }
    elements.googleButton.addEventListener('click',handleGoogleSignIn); elements.loginForm.addEventListener('submit',handleSignIn); elements.registerForm.addEventListener('submit',handleRegister); elements.recoveryForm.addEventListener('submit',handleRecoverySubmit); elements.signOutButton.addEventListener('click',handleSignOut); elements.forgotPasswordButton.addEventListener('click',handleForgotPassword); elements.resendConfirmationButton.addEventListener('click',handleResendConfirmation);
    if(!window.ShowduinoSupabase?.enabled()){ showSignedOut(); elements.googleButton.disabled=true; elements.authForms.querySelectorAll('input, button').forEach((element)=>{element.disabled=true;}); setStatus('Showduino account services could not start. Local Studio saving is still available.','error'); renderProjects(null); return; }
    elements.googlePanel.hidden = true;
    if (googleEnabled()) void checkGoogleProvider();
    window.ShowduinoCaptcha?.prepare?.();
    setStatus(authLinkError || (confirmationReturn ? 'Finishing your Showduino email confirmation…' : 'Checking your Showduino account…'), authLinkError ? 'error' : undefined);
    window.ShowduinoSupabase.onAuthChanged(async(user,event)=>{
      const revision = ++accountRevision;
      if(event==='PASSWORD_RECOVERY'){ showRecoveryMode(); return; }
      if(recoveryMode) return;
      if(user){ sessionStorage.removeItem('showduino_pending_confirmation_email'); await showSignedIn(user, revision); }
      else if (recoveryLinkInUrl) { showSignedOut(); setStatus(RECOVERY_LINK_UNUSABLE,'error'); try { window.history?.replaceState?.(null,'','account.html'); } catch (_) {} await renderProjects(null); }
      else { showSignedOut(); setStatus(authLinkError || (confirmationReturn ? 'Email confirmed. Sign in to finish opening your Showduino ID.' : 'Sign in or create a free Showduino account.'), authLinkError ? 'error' : (confirmationReturn ? 'success' : undefined)); await renderProjects(null); }
    });
  }
  document.addEventListener('DOMContentLoaded',initialise);
})();
