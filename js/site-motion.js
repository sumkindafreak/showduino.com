(() => {
  'use strict';

  document.documentElement.classList.add('js');
  const MAX_PIXELS = 120;
  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let reducedMotion = reducedMotionQuery.matches;
  // W52: re-check when the user toggles the setting mid-session.
  reducedMotionQuery.addEventListener('change', (event) => {
    reducedMotion = event.matches;
    if (reducedMotion) { stopLoops(); revealWithoutAnimation(); }
  });
  const animeApi = window.anime || null;

  function markVisible(element) { if (element) element.classList.add('is-visible'); }

  function buildPixelPreviews() {
    document.querySelectorAll('[data-pixel-preview]').forEach((strip) => {
      if (strip.children.length) return;
      const mode = strip.dataset.pixelPreview;
      // W52: cap the pixel count — viewport-scaled counts had no upper bound.
      const count = Math.min(Number(strip.dataset.pixelCount || 30), MAX_PIXELS);
      for (let index = 0; index < count; index += 1) {
        const pixel = document.createElement('span');
        pixel.className = 'pixel';
        if (mode === 'show' && index % 10 === 0) pixel.classList.add('marker');
        if (mode === 'emergency') pixel.classList.add('emergency');
        strip.appendChild(pixel);
      }
    });
  }

  function revealWithoutAnimation() { document.querySelectorAll('.reveal').forEach(markVisible); }

  // W52: looping animations, pausable. Anime.js v4 animation objects expose
  // .pause()/.play() — if the pinned Anime version ever changes, adapt here.
  const loopAnimations = [];
  function stopLoops() { loopAnimations.forEach((a) => { if (a && a.pause) a.pause(); }); }
  function startLoops() { if (reducedMotion) return; loopAnimations.forEach((a) => { if (a && a.play) a.play(); }); }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopLoops(); else startLoops();
  });
  // Pause when the hero is off-screen.
  const heroEl = document.querySelector('.hero');
  if (heroEl && 'IntersectionObserver' in window) {
    new IntersectionObserver((entries) => {
      entries.forEach((entry) => { if (entry.isIntersecting) startLoops(); else stopLoops(); });
    }, { threshold: 0 }).observe(heroEl);
  }

  function animateHero() {
    if (!animeApi?.animate || reducedMotion) return;
    const { animate, stagger } = animeApi;
    const heroItems = document.querySelectorAll('.hero-copy > *');
    if (heroItems.length) animate(heroItems,{opacity:[0,1],y:[24,0],delay:stagger(90),duration:700,ease:'out(3)'});
    const heroVisual=document.querySelector('.hardware-schematic,.hero-console');
    if (heroVisual) animate(heroVisual,{opacity:[0,1],scale:[.965,1],y:[18,0],duration:850,delay:260,ease:'out(4)'});
    const screenTiles=document.querySelectorAll('.screen-grid i');
    if (screenTiles.length) animate(screenTiles,{opacity:[.15,1],scale:[.92,1],delay:stagger(70,{start:520}),duration:480,ease:'out(3)'});
    const emergencyButton=document.querySelector('.schematic-emergency i');
    if (emergencyButton) loopAnimations.push(animate(emergencyButton,{scale:[1,1.06,1],duration:1500,delay:900,loop:true,ease:'inOut(2)'}));
    const statusDot=document.querySelector('.screen-status span');
    if (statusDot) loopAnimations.push(animate(statusDot,{opacity:[.45,1],scale:[.8,1.15],duration:900,alternate:true,loop:true,ease:'inOut(2)'}));
  }

  function animateArchitecture() {
    if (!animeApi?.animate || reducedMotion) return;
    const { animate, stagger } = animeApi;
    const nodes=document.querySelectorAll('.architecture-node');
    if (nodes.length) animate(nodes,{opacity:[0,1],y:[20,0],delay:stagger(110),duration:650,ease:'out(3)'});
  }

  function animatePixelPreviews() {
    if (!animeApi?.animate || reducedMotion) return;
    const { animate, stagger } = animeApi;
    document.querySelectorAll('[data-pixel-preview="show"] .pixel').forEach((pixel,index)=>{ if (index % 10 !== 0) pixel.style.opacity='.42'; });
    const showPixels=document.querySelectorAll('[data-pixel-preview="show"] .pixel');
    if (showPixels.length) loopAnimations.push(animate(showPixels,{scale:[1,1.18,1],opacity:[.42,1,.42],delay:stagger(45),duration:780,loop:true,ease:'inOut(2)'}));
    const emergencyPixels=document.querySelectorAll('[data-pixel-preview="emergency"] .pixel');
    if (emergencyPixels.length) loopAnimations.push(animate(emergencyPixels,{opacity:[.7,1],scale:[.94,1.04],duration:700,alternate:true,loop:true,ease:'inOut(2)'}));
  }

  function installScrollReveal() {
    const revealItems=[...document.querySelectorAll('.reveal')];
    if (!revealItems.length) return;
    if (reducedMotion || !('IntersectionObserver' in window)) { revealItems.forEach(markVisible); return; }
    const observer=new IntersectionObserver((entries)=>{
      entries.forEach((entry)=>{
        if (!entry.isIntersecting) return;
        const element=entry.target;
        markVisible(element);
        if (animeApi?.animate) animeApi.animate(element,{opacity:[0,1],y:[18,0],duration:620,ease:'out(3)'});
        const children=element.querySelectorAll('.product-feature,.build-step,.card');
        if (children.length && animeApi?.animate) animeApi.animate(children,{opacity:[0,1],y:[14,0],delay:animeApi.stagger(65),duration:500,ease:'out(3)'});
        observer.unobserve(element);
      });
    },{threshold:.14,rootMargin:'0px 0px -30px 0px'});
    revealItems.forEach((element)=>observer.observe(element));
  }

  function addInteractiveLift() {
    if (!animeApi?.animate || reducedMotion) return;
    document.querySelectorAll('.hero-console,.system-console,.hardware-schematic').forEach((element)=>{
      element.addEventListener('pointerenter',()=>animeApi.animate(element,{scale:[1,1.008],duration:280,ease:'out(2)'}));
      element.addEventListener('pointerleave',()=>animeApi.animate(element,{scale:[1.008,1],duration:320,ease:'out(2)'}));
    });
  }

  function boot() {
    buildPixelPreviews();
    if (reducedMotion) { revealWithoutAnimation(); return; }
    animateHero();
    animateArchitecture();
    animatePixelPreviews();
    installScrollReveal();
    addInteractiveLift();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',boot,{once:true}); else boot();
})();
