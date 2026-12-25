/* ==========================================================================
   «ФотоМомент» — главная страница.
   Прогрессивное улучшение: мобильное меню, sticky-шапка, FAQ-аккордеон,
   scrollspy, появление блоков при прокрутке, кнопка «наверх», год в подвале.
   Калькулятор стоимости фотопечати подключается отдельным файлом js/calc.js;
   передача рассчитанных суммы и состава заказа в Яндекс Форму — js/order.js.
   ========================================================================== */
(function () {
  'use strict';

  var doc = document;
  var root = doc.documentElement;
  var header = doc.querySelector('[data-header]');
  var nav = doc.getElementById('primary-nav');
  var toggle = doc.querySelector('.nav-toggle');
  var toTop = doc.querySelector('[data-to-top]');

  function $(selector, context) {
    return (context || doc).querySelector(selector);
  }

  function $$(selector, context) {
    return Array.prototype.slice.call((context || doc).querySelectorAll(selector));
  }

  function isVisible(el) {
    return !!el && el.getClientRects().length > 0 && window.getComputedStyle(el).visibility !== 'hidden';
  }

  /* ---------- 1. Год в подвале ---------- */
  try {
    var year = String(new Date().getFullYear());
    $$('[data-year]').forEach(function (el) {
      el.textContent = year;
    });
  } catch (err) { /* декоративно — не критично */ }

  /* ---------- 2. Мобильное меню ---------- */
  var menuOpen = false;
  var desktopQuery = window.matchMedia ? window.matchMedia('(min-width: 1120px)') : null;

  function navFocusables() {
    if (!nav) return [];
    return $$('a[href], button:not([disabled])', nav).filter(isVisible);
  }

  function setMenu(open, options) {
    if (!toggle || !nav) return;
    var opts = options || {};
    menuOpen = !!open;

    toggle.setAttribute('aria-expanded', String(menuOpen));
    toggle.setAttribute('aria-label', menuOpen ? 'Закрыть меню' : 'Открыть меню');
    nav.classList.toggle('is-open', menuOpen);
    root.classList.toggle('menu-open', menuOpen);

    if (menuOpen) {
      var items = navFocusables();
      if (items.length) items[0].focus();
    } else if (opts.returnFocus) {
      toggle.focus();
    }
  }

  if (toggle && nav && header) {
    toggle.addEventListener('click', function () {
      setMenu(!menuOpen);
    });

    /* Закрытие по клику вне шапки */
    doc.addEventListener('pointerdown', function (event) {
      if (menuOpen && !header.contains(event.target)) setMenu(false);
    });

    /* Закрытие после перехода по любой ссылке меню */
    nav.addEventListener('click', function (event) {
      var link = event.target.closest ? event.target.closest('a[href]') : null;
      if (link && menuOpen) setMenu(false);
    });

    /* Escape и удержание фокуса внутри панели */
    header.addEventListener('keydown', function (event) {
      if (!menuOpen) return;

      if (event.key === 'Escape' || event.key === 'Esc') {
        event.preventDefault();
        event.stopPropagation();
        setMenu(false, { returnFocus: true });
        return;
      }

      if (event.key !== 'Tab') return;

      var items = navFocusables();
      items.push(toggle);
      if (!items.length) return;

      var first = items[0];
      var last = items[items.length - 1];
      var active = doc.activeElement;

      if (event.shiftKey) {
        if (active === first || items.indexOf(active) === -1) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || items.indexOf(active) === -1) {
        event.preventDefault();
        first.focus();
      }
    });

    /* При переходе на десктопную ширину меню закрывается без возврата фокуса */
    if (desktopQuery) {
      var onBreakpoint = function (mq) {
        if (mq.matches && menuOpen) setMenu(false);
      };
      if (desktopQuery.addEventListener) desktopQuery.addEventListener('change', onBreakpoint);
      else if (desktopQuery.addListener) desktopQuery.addListener(onBreakpoint);
    }
  }

  /* ---------- 3. FAQ-аккордеон: открыт только один вопрос ---------- */
  var faqItems = $$('.faq-item');
  faqItems.forEach(function (item) {
    item.addEventListener('toggle', function () {
      if (!item.open) return;
      faqItems.forEach(function (other) {
        if (other !== item && other.open) other.open = false;
      });
    });
  });

  /* ---------- 4. Появление блоков при прокрутке ---------- */
  var revealEls = $$('[data-reveal]');
  if ('IntersectionObserver' in window) {
    var revealObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          revealObserver.unobserve(entry.target);
        }
      });
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.06 });
    revealEls.forEach(function (el) { revealObserver.observe(el); });
  } else {
    revealEls.forEach(function (el) { el.classList.add('is-visible'); });
  }

  /* ---------- 5. Sticky-шапка, scrollspy, кнопка «наверх» ---------- */
  var navLinks = $$('.nav__link[href^="#"]');
  var spyItems = navLinks.map(function (link) {
    return { link: link, section: doc.getElementById(link.getAttribute('href').slice(1)) };
  }).filter(function (item) { return !!item.section; });

  var currentSpyId = null;

  function updateSpy() {
    if (!spyItems.length) return;
    var headerH = header ? header.getBoundingClientRect().height : 0;
    var probe = window.scrollY + headerH + Math.min(window.innerHeight * 0.32, 240);
    var active = null;

    spyItems.forEach(function (item) {
      var top = item.section.getBoundingClientRect().top + window.scrollY;
      if (top <= probe) active = item.section.id;
    });

    /* В самом верху страницы активный раздел не подсвечиваем */
    if (window.scrollY < 40) active = null;

    if (active === currentSpyId) return;
    currentSpyId = active;

    spyItems.forEach(function (item) {
      var on = item.section.id === active;
      item.link.classList.toggle('is-active', on);
      if (on) item.link.setAttribute('aria-current', 'location');
      else item.link.removeAttribute('aria-current');
    });
  }

  var footer = doc.getElementById('footer');

  function updateOnScroll() {
    if (header) header.classList.toggle('is-scrolled', window.scrollY > 8);

    if (toTop) {
      /* Кнопка «наверх» не перекрывает подвал: у нижнего края страницы она скрывается */
      var footerTop = footer ? footer.getBoundingClientRect().top + window.scrollY : Infinity;
      var nearFooter = window.scrollY + window.innerHeight > footerTop + 140;
      var show = window.scrollY > window.innerHeight * 0.85 && !nearFooter;
      if (show) toTop.removeAttribute('hidden');
      else toTop.setAttribute('hidden', '');
    }

    updateSpy();
  }

  var ticking = false;
  function requestScrollUpdate() {
    if (ticking) return;
    ticking = true;
    window.requestAnimationFrame(function () {
      ticking = false;
      updateOnScroll();
    });
  }

  window.addEventListener('scroll', requestScrollUpdate, { passive: true });
  window.addEventListener('resize', requestScrollUpdate);
  window.addEventListener('load', updateOnScroll);
  updateOnScroll();

  /* Кнопка «наверх»: после перехода фокус — на заголовок главного экрана */
  if (toTop) {
    toTop.addEventListener('click', function () {
      var top = doc.getElementById('top');
      if (top && typeof top.focus === 'function') {
        top.focus({ preventScroll: true });
      }
    });
  }
})();
