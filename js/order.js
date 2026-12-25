/* ==========================================================================
   «ФотоМомент» — подключение Яндекс Формы к калькулятору.
   - При нажатии «Перейти к оформлению» передаёт итоговую сумму (order_total)
     и подробный состав заказа (order_details) GET-параметрами в iframe формы.
     В составе каждая позиция и каждый параметр (количество фотографий,
     срочность, базовая стоимость, наценка, скидка, итог) — с новой строки.
   - При ошибке в калькуляторе оформление не запускается.
   - При изменении расчёта после передачи показывает предупреждение, но сама
     форма не перезагружается, чтобы не потерять введённые контакты.
   - Резервная ссылка открывает ту же форму (с переданными данными) в новой
     вкладке, если iframe не отображается.
   ========================================================================== */
(function () {
  'use strict';

  var doc = document;
  var card = doc.querySelector('[data-calc]');
  var iframe = doc.querySelector('[data-order-iframe]');
  var checkout = card ? card.querySelector('[data-calc-checkout]') : null;

  if (!card || !iframe || !checkout || !window.FotoMomentCalc ||
      typeof window.FotoMomentCalc.getPayload !== 'function') return;

  var FORM_URL = 'https://forms.yandex.ru/u/6b2825086d2d735cfb6e294f/';
  var NBSP = '\u00A0';
  var MINUS = '\u2212';
  var calcNotice = card.querySelector('[data-calc-sync]');
  var orderNotice = doc.querySelector('[data-order-notice]');
  var fallback = doc.querySelector('[data-order-fallback]');

  var synced = false;   /* форма уже получала данные из калькулятора */
  var syncedUrl = '';   /* URL, с которым форма была загружена последний раз */

  var MESSAGES = {
    changed: {
      calc: 'Расчёт изменился — нажмите «Перейти к оформлению», чтобы обновить данные в форме.',
      order: 'Расчёт изменился. Чтобы обновить сумму и состав в форме, снова нажмите «Перейти к оформлению» в калькуляторе. Форма перезагрузится — проверьте введённые в неё данные.'
    },
    invalid: {
      calc: 'Расчёт содержит ошибки — данные в форме устарели. Исправьте количество в калькуляторе и снова нажмите «Перейти к оформлению».',
      order: 'Расчёт в калькуляторе содержит ошибки. Исправьте количество и снова нажмите «Перейти к оформлению» — сумма и состав в форме обновятся.'
    }
  };

  function isUsable(payload) {
    return !!(payload &&
      payload.valid === true &&
      typeof payload.total === 'number' &&
      isFinite(payload.total) &&
      payload.total >= 0 &&
      typeof payload.composition === 'string' &&
      payload.composition.length > 0);
  }

  function formatRub(value) {
    var kop = Math.round(Number(value) * 100);
    if (!isFinite(kop)) kop = 0;
    var sign = kop < 0 ? MINUS : '';
    kop = Math.abs(kop);
    var rub = Math.floor(kop / 100);
    var rest = kop % 100;
    var rubStr = String(rub).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
    return sign + rubStr + ',' + (rest < 10 ? '0' : '') + rest + NBSP + '₽';
  }

  /* Многострочный состав заказа для поля «Состав заказа» Яндекс Формы */
  function buildDetails(payload) {
    var lines = [];

    (payload.items || []).forEach(function (item, index) {
      var line = (index + 1) + ') ' + item.formatLabel + ', ' + String(item.paperLabel).toLowerCase();
      if (item.quantity == null || item.lineTotal == null) {
        lines.push(line + ' — количество не прошло проверку');
      } else {
        lines.push(line + ' — ' + item.quantity + ' шт. × ' + formatRub(item.unitPrice) + ' = ' + formatRub(item.lineTotal));
      }
    });

    lines.push('Фотографий: ' + payload.totalQuantity + ' шт.');
    lines.push('Срочность: ' + payload.urgencyLabel + (payload.urgencyRate ? ' (+' + payload.urgencyRate + '%)' : ''));
    lines.push('Базовая стоимость: ' + formatRub(payload.base));
    lines.push('Наценка за срочность: ' + (payload.markup ? '+' : '') + formatRub(payload.markup));
    lines.push('Скидка ' + payload.discountRate + '%: ' + (payload.discount ? MINUS : '') + formatRub(payload.discount));
    lines.push('Итого к оплате: ' + formatRub(payload.total));

    return lines.join('\n');
  }

  function buildFormUrl(payload, embed) {
    var parts = [];
    if (embed) parts.push('iframe=1');
    parts.push('order_total=' + encodeURIComponent(payload.total.toFixed(2)));
    parts.push('order_details=' + encodeURIComponent(buildDetails(payload)));
    return FORM_URL + '?' + parts.join('&');
  }

  function setNotice(el, text) {
    if (!el) return;
    if (text) {
      el.textContent = text;
      el.hidden = false;
    } else {
      el.textContent = '';
      el.hidden = true;
    }
  }

  function setStale(kind) {
    var msg = kind && MESSAGES[kind] ? MESSAGES[kind] : null;
    setNotice(calcNotice, msg ? msg.calc : '');
    setNotice(orderNotice, msg ? msg.order : '');
  }

  /* Изменение расчёта: не трогаем iframe, только предупреждаем о рассинхроне */
  doc.addEventListener('fotomoment:calc-change', function (event) {
    if (!synced) return;

    var payload = event && event.detail ? event.detail : window.FotoMomentCalc.getPayload();
    if (!isUsable(payload)) {
      setStale('invalid');
      return;
    }

    if (buildFormUrl(payload, true) === syncedUrl) setStale(null);
    else setStale('changed');
  });

  /* Клик по CTA: передаём данные в форму (перезагружаем iframe только при отличии) */
  checkout.addEventListener('click', function (event) {
    var payload = window.FotoMomentCalc.getPayload();
    if (!isUsable(payload)) {
      event.preventDefault();
      return;
    }

    var embedUrl = buildFormUrl(payload, true);
    var directUrl = buildFormUrl(payload, false);

    if (fallback) fallback.setAttribute('href', directUrl);

    if (!synced || embedUrl !== syncedUrl) {
      syncedUrl = embedUrl;
      iframe.setAttribute('src', embedUrl);
    }

    synced = true;
    setStale(null);
  });
})();
