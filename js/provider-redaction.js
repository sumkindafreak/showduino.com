(function () {
  'use strict';

  const providerPattern = /\b(?:supabase|superbase)\b/gi;

  function redactText(value) {
    return String(value || '').replace(providerPattern, 'database');
  }

  function redactNode(node) {
    if (!node) return;

    if (node.nodeType === Node.TEXT_NODE) {
      if (providerPattern.test(node.nodeValue || '')) {
        providerPattern.lastIndex = 0;
        node.nodeValue = redactText(node.nodeValue);
      } else {
        providerPattern.lastIndex = 0;
      }
      return;
    }

    if (node.nodeType !== Node.ELEMENT_NODE) return;

    ['title', 'aria-label', 'placeholder', 'content'].forEach((attribute) => {
      if (!node.hasAttribute(attribute)) return;
      const value = node.getAttribute(attribute);
      providerPattern.lastIndex = 0;
      if (providerPattern.test(value || '')) node.setAttribute(attribute, redactText(value));
      providerPattern.lastIndex = 0;
    });

    node.childNodes.forEach(redactNode);
  }

  // W80: never rewrite innerHTML — text nodes only (redactNode already does
  // this). Debounce bursts so a flurry of mutations redacts once, and skip
  // script/style subtrees, which never display provider text.
  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);
  function redactNodeSafe(node) {
    if (node && node.nodeType === Node.ELEMENT_NODE && SKIP_TAGS.has(node.tagName)) return;
    redactNode(node);
  }

  function run() {
    redactNode(document.documentElement);
    let scheduled = false;
    let pending = [];
    const observer = new MutationObserver((mutations) => {
      pending.push(...mutations);
      if (scheduled) return;
      scheduled = true;
      setTimeout(() => {
        scheduled = false;
        const batch = pending;
        pending = [];
        batch.forEach((mutation) => {
          if (mutation.type === 'characterData') redactNodeSafe(mutation.target);
          mutation.addedNodes.forEach(redactNodeSafe);
        });
      }, 100);
    });
    observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run, { once: true });
  else run();
})();
