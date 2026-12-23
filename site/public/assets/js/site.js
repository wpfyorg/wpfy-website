/* WPFY site.js — mobile nav, FAQ accordion, header scroll state, reveals, year.
   No dependencies, no trackers. Every feature degrades if its markup is absent. */
(function () {
  'use strict';

  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  /* Current year ---------------------------------------------------------- */
  var year = String(new Date().getFullYear());
  document.querySelectorAll('[data-year]').forEach(function (el) {
    el.textContent = year;
  });

  /* Header scroll state --------------------------------------------------- */
  var header = document.querySelector('[data-header]');
  if (header) {
    var ticking = false;
    var updateHeader = function () {
      header.classList.toggle('is-scrolled', window.scrollY > 8);
      ticking = false;
    };
    updateHeader();
    window.addEventListener('scroll', function () {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(updateHeader);
      }
    }, { passive: true });
  }

  /* Mobile navigation ----------------------------------------------------- */
  var navToggle = document.querySelector('[data-nav-toggle]');
  var nav = document.getElementById('site-nav');
  if (navToggle && nav) {
    var setNav = function (open, returnFocus) {
      navToggle.setAttribute('aria-expanded', String(open));
      navToggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      nav.classList.toggle('is-open', open);
      document.body.classList.toggle('nav-open', open);
      if (!open && returnFocus) navToggle.focus();
    };

    navToggle.addEventListener('click', function () {
      setNav(navToggle.getAttribute('aria-expanded') !== 'true');
    });

    nav.addEventListener('click', function (event) {
      if (event.target.closest('a')) setNav(false);
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && nav.classList.contains('is-open')) {
        setNav(false, true);
      }
    });

    var desktopQuery = window.matchMedia('(min-width: 1061px)');
    var onBreakpoint = function (event) {
      if (event.matches && nav.classList.contains('is-open')) setNav(false);
    };
    if (desktopQuery.addEventListener) desktopQuery.addEventListener('change', onBreakpoint);
    else if (desktopQuery.addListener) desktopQuery.addListener(onBreakpoint);
  }

  /* FAQ accordion --------------------------------------------------------- */
  /* Panels are visible by default (no-JS fallback); CSS collapses them only
     under .js, and JS mirrors state with .is-open + aria-expanded. */
  var faqButtons = Array.prototype.slice.call(document.querySelectorAll('.faq-q'));
  faqButtons.forEach(function (button) {
    button.addEventListener('click', function () {
      var isOpen = button.getAttribute('aria-expanded') === 'true';
      var list = button.closest('.faq-list') || document;

      // One answer open at a time within a list.
      list.querySelectorAll('.faq-q').forEach(function (other) {
        if (other === button) return;
        other.setAttribute('aria-expanded', 'false');
        var otherItem = other.closest('.faq-item');
        if (otherItem) otherItem.classList.remove('is-open');
      });

      button.setAttribute('aria-expanded', String(!isOpen));
      var item = button.closest('.faq-item');
      if (item) item.classList.toggle('is-open', !isOpen);
    });
  });

  /* Reveal on scroll ------------------------------------------------------ */
  var revealEls = Array.prototype.slice.call(document.querySelectorAll('[data-reveal]'));
  if (!revealEls.length) return;

  if (reduceMotion.matches || !('IntersectionObserver' in window)) {
    revealEls.forEach(function (el) { el.classList.add('is-visible'); });
    return;
  }

  var observer = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      }
    });
  }, { rootMargin: '0px 0px -6% 0px', threshold: 0.06 });

  revealEls.forEach(function (el) { observer.observe(el); });
})();
