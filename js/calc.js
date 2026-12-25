/* ==========================================================================
   «ФотоМомент» — калькулятор стоимости фотопечати.
   Позиции заказа (формат, бумага, целое количество 1–9999), срочность
   (стандарт / +30%), скидка 10% от 50 фото на весь заказ (после наценки),
   автопересчёт итогов с точностью до копейки, добавление и удаление позиций
   (минимум одна), сброс.

   Подготовка данных для Яндекс Формы:
   - скрытые поля формы #calc-form (name="calc_*");
   - window.FotoMomentCalc.getPayload() — снимок состава и сумм заказа;
   - событие document «fotomoment:calc-change» с тем же снимком в detail.
   Передачу данных в iframe Яндекс Формы выполняет js/order.js.
   ========================================================================== */
(function () {
  'use strict';

  var doc = document;
  var card = doc.querySelector('[data-calc]');
  if (!card) return;

  /* ---------- Тарифы и условия (цены — в рублях за 1 фото) ---------- */
  var PRICES = {
    '10x15': { gloss: 20, matte: 25 },
    '13x18': { gloss: 35, matte: 40 },
    '15x21': { gloss: 50, matte: 60 },
    '20x30': { gloss: 100, matte: 120 }
  };
  var FORMAT_LABELS = {
    '10x15': '10 × 15 см',
    '13x18': '13 × 18 см',
    '15x21': '15 × 21 см',
    '20x30': '20 × 30 см'
  };
  var PAPER_LABELS = { gloss: 'Глянцевая', matte: 'Матовая' };
  var URGENCY_LABELS = { standard: 'Стандартная', urgent: 'Срочная' };
  var URGENT_RATE = 30;
  var DISCOUNT_RATE = 10;
  var DISCOUNT_FROM = 50;
  var QTY_MIN = 1;
  var QTY_MAX = 9999;

  var NBSP = '\u00A0';
  var MINUS = '\u2212';

  var form = doc.getElementById('calc-form');
  var itemsEl = card.querySelector('[data-calc-items]');
  var template = doc.getElementById('calc-item-template');
  var addBtn = card.querySelector('[data-calc-add]');
  var resetBtn = card.querySelector('[data-calc-reset]');
  var urgencyInputs = Array.prototype.slice.call(card.querySelectorAll('[data-calc-urgency]'));

  if (!form || !itemsEl || !template || !addBtn || !resetBtn) return;

  var output = {
    quantity: card.querySelector('[data-calc-quantity]'),
    base: card.querySelector('[data-calc-base]'),
    markup: card.querySelector('[data-calc-markup]'),
    discount: card.querySelector('[data-calc-discount]'),
    total: card.querySelector('[data-calc-total]'),
    hint: card.querySelector('[data-calc-hint]'),
    warning: card.querySelector('[data-calc-warning]'),
    mode: card.querySelector('[data-calc-mode]'),
    cta: card.querySelector('[data-calc-checkout]')
  };

  var fields = {};
  Array.prototype.forEach.call(card.querySelectorAll('[data-calc-field]'), function (input) {
    fields[input.getAttribute('data-calc-field')] = input;
  });

  var itemSeq = 0;
  var lastPayload = null;

  function $(selector, context) {
    return (context || doc).querySelector(selector);
  }

  function $$(selector, context) {
    return Array.prototype.slice.call((context || doc).querySelectorAll(selector));
  }

  function matches(el, selector) {
    return !!el && typeof el.matches === 'function' && el.matches(selector);
  }

  /* ---------- Деньги: все расчёты в целых копейках ---------- */
  function formatKop(kop) {
    var rub = Math.floor(kop / 100);
    var rest = kop % 100;
    var rubStr = String(rub).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
    return rubStr + ',' + (rest < 10 ? '0' : '') + rest;
  }

  function money(kop) {
    return formatKop(kop) + NBSP + '₽';
  }

  function kopToDecimal(kop) {
    var rest = kop % 100;
    return Math.floor(kop / 100) + '.' + (rest < 10 ? '0' : '') + rest;
  }

  function kopToNumber(kop) {
    return Math.round(kop) / 100;
  }

  /* ---------- Проверка количества: только целое 1–9999 ---------- */
  function validateQty(raw) {
    var value = String(raw == null ? '' : raw).trim();

    if (value === '') {
      return { ok: false, message: 'Укажите количество — целое число от 1 до 9999.' };
    }
    if (!/^[0-9]+$/.test(value)) {
      return { ok: false, message: 'Только целое число от 1 до 9999 — без букв, пробелов, дробей и знаков.' };
    }

    var num = parseInt(value, 10);
    if (num === 0) {
      return { ok: false, message: 'Минимум 1 фотография в одной позиции.' };
    }
    if (num > QTY_MAX) {
      return { ok: false, message: 'Максимум 9999 фотографий в одной позиции.' };
    }
    return { ok: true, value: num };
  }

  /* ---------- Позиции заказа ---------- */
  function createItem(values) {
    itemSeq += 1;

    var fragment = template.content.cloneNode(true);
    var item = $('[data-calc-item]', fragment);
    var errorEl = $('[data-calc-error]', item);
    var qtyInput = $('[data-calc-qty]', item);
    var formatSelect = $('[data-calc-format]', item);
    var paperSelect = $('[data-calc-paper]', item);

    errorEl.id = 'calc-item-' + itemSeq + '-error';
    qtyInput.setAttribute('aria-describedby', errorEl.id);

    if (values) {
      if (values.format && PRICES[values.format]) formatSelect.value = values.format;
      if (values.paper && PAPER_LABELS[values.paper]) paperSelect.value = values.paper;
      qtyInput.value = String(values.qty == null ? 1 : values.qty);
    }

    itemsEl.appendChild(item);
    return item;
  }

  function renumber() {
    var nodes = $$('[data-calc-item]', itemsEl);
    nodes.forEach(function (item, index) {
      var n = index + 1;
      var name = $('[data-calc-item-name]', item);
      var removeBtn = $('[data-calc-remove]', item);
      if (name) name.textContent = 'Позиция ' + n;
      if (removeBtn) {
        removeBtn.disabled = nodes.length <= 1;
        removeBtn.setAttribute('aria-label', 'Удалить позицию ' + n);
      }
    });
  }

  function getUrgency() {
    var urgent = urgencyInputs.some(function (input) {
      return input.checked && input.value === 'urgent';
    });
    return urgent ? 'urgent' : 'standard';
  }

  function collectItems() {
    return $$('[data-calc-item]', itemsEl).map(function (item, index) {
      var formatSelect = $('[data-calc-format]', item);
      var paperSelect = $('[data-calc-paper]', item);
      var qtyInput = $('[data-calc-qty]', item);
      var format = PRICES[formatSelect.value] ? formatSelect.value : '10x15';
      var paper = PAPER_LABELS[paperSelect.value] ? paperSelect.value : 'gloss';
      var check = validateQty(qtyInput.value);
      var unitKop = PRICES[format][paper] * 100;

      return {
        el: item,
        index: index,
        format: format,
        paper: paper,
        qtyInput: qtyInput,
        sumEl: $('[data-calc-item-sum]', item),
        errorEl: $('[data-calc-error]', item),
        unitKop: unitKop,
        check: check,
        qty: check.ok ? check.value : null,
        lineKop: check.ok ? unitKop * check.value : null
      };
    });
  }

  function setField(name, value) {
    if (fields[name]) fields[name].value = value;
  }

  function clearTransferFields(urgencyLabel) {
    [
      'calc_total', 'calc_quantity', 'calc_base', 'calc_markup',
      'calc_discount', 'calc_composition', 'calc_items_json'
    ].forEach(function (name) { setField(name, ''); });
    setField('calc_valid', 'false');
    if (urgencyLabel != null) setField('calc_urgency', urgencyLabel);
  }

  function clonePayload(payload) {
    return JSON.parse(JSON.stringify(payload));
  }

  function recalc() {
    var items = collectItems();
    var urgency = getUrgency();
    var urgent = urgency === 'urgent';

    var totalQty = 0;
    var baseKop = 0;
    var invalid = [];

    items.forEach(function (item) {
      var validItem = item.check.ok;

      item.el.classList.toggle('is-invalid', !validItem);

      if (validItem) {
        item.qtyInput.removeAttribute('aria-invalid');
        item.errorEl.textContent = '';
        item.errorEl.hidden = true;
        item.sumEl.textContent = money(item.unitKop) + '/шт. × ' + item.qty + NBSP + 'шт. = ' + money(item.lineKop);
        totalQty += item.qty;
        baseKop += item.lineKop;
      } else {
        item.qtyInput.setAttribute('aria-invalid', 'true');
        item.errorEl.textContent = item.check.message;
        item.errorEl.hidden = false;
        item.sumEl.textContent = money(item.unitKop) + '/шт. · сумма не рассчитана';
        invalid.push(item.index + 1);
      }
    });

    var valid = invalid.length === 0;

    var markupKop = urgent ? Math.round(baseKop * URGENT_RATE / 100) : 0;
    var afterMarkupKop = baseKop + markupKop;
    var discountKop = valid && totalQty >= DISCOUNT_FROM
      ? Math.round(afterMarkupKop * DISCOUNT_RATE / 100)
      : 0;
    var totalKop = afterMarkupKop - discountKop;

    /* Бейдж режима печати */
    if (output.mode) {
      output.mode.textContent = urgent ? 'Срочно +30%' : 'Стандарт';
      output.mode.classList.toggle('is-urgent', urgent);
    }

    if (valid) {
      if (output.quantity) output.quantity.textContent = totalQty + NBSP + 'шт.';
      if (output.base) output.base.textContent = money(baseKop);
      if (output.markup) {
        output.markup.textContent = markupKop > 0 ? '+' + money(markupKop) : money(0);
        output.markup.classList.toggle('is-positive', markupKop > 0);
      }
      if (output.discount) {
        output.discount.textContent = discountKop > 0 ? MINUS + money(discountKop) : money(0);
        output.discount.classList.toggle('is-positive', discountKop > 0);
      }
      if (output.total) output.total.textContent = money(totalKop);

      if (output.hint) {
        output.hint.hidden = false;
        if (totalQty >= DISCOUNT_FROM) {
          output.hint.textContent = 'Скидка 10% применена: в заказе ' + totalQty + NBSP + 'фото.';
          output.hint.classList.add('is-active');
        } else {
          output.hint.textContent = 'До скидки 10% осталось добавить ' + (DISCOUNT_FROM - totalQty) + NBSP + 'фото.';
          output.hint.classList.remove('is-active');
        }
      }
      if (output.warning) {
        output.warning.textContent = '';
        output.warning.hidden = true;
      }
      if (output.cta) {
        output.cta.classList.remove('is-disabled');
        output.cta.removeAttribute('aria-disabled');
      }
    } else {
      if (output.quantity) output.quantity.textContent = '—';
      if (output.base) output.base.textContent = '—';
      if (output.markup) {
        output.markup.textContent = '—';
        output.markup.classList.remove('is-positive');
      }
      if (output.discount) {
        output.discount.textContent = '—';
        output.discount.classList.remove('is-positive');
      }
      if (output.total) output.total.textContent = '—';

      if (output.hint) output.hint.hidden = true;
      if (output.warning) {
        output.warning.textContent = invalid.length === 1
          ? 'Итог не рассчитан: проверьте количество в позиции ' + invalid[0] + '.'
          : 'Итог не рассчитан: проверьте количество в позициях ' + invalid.join(', ') + '.';
        output.warning.hidden = false;
      }
      if (output.cta) {
        output.cta.classList.add('is-disabled');
        output.cta.setAttribute('aria-disabled', 'true');
      }
    }

    /* Снимок состава и сумм для передачи в Яндекс Форму */
    var payloadItems = items.map(function (item, index) {
      var validItem = item.check.ok;
      return {
        position: index + 1,
        format: item.format,
        formatLabel: FORMAT_LABELS[item.format],
        paper: item.paper,
        paperLabel: PAPER_LABELS[item.paper],
        quantity: validItem ? item.qty : null,
        unitPrice: kopToNumber(item.unitKop),
        lineTotal: validItem ? kopToNumber(item.lineKop) : null
      };
    });

    var composition = payloadItems.map(function (item, index) {
      if (item.quantity == null) return (index + 1) + ') ' + item.formatLabel + ', ' + item.paperLabel.toLowerCase() + ' — количество не прошло проверку';
      var unitKop = PRICES[item.format][item.paper] * 100;
      var lineKop = unitKop * item.quantity;
      return (index + 1) + ') ' + item.formatLabel + ', ' + item.paperLabel.toLowerCase() + ' — ' +
        item.quantity + ' шт. × ' + money(unitKop) + ' = ' + money(lineKop);
    }).join('; ');

    var payload = {
      valid: valid,
      urgency: urgency,
      urgencyLabel: URGENCY_LABELS[urgency],
      urgencyRate: urgent ? URGENT_RATE : 0,
      discountRate: DISCOUNT_RATE,
      discountFrom: DISCOUNT_FROM,
      discountApplied: valid && totalQty >= DISCOUNT_FROM,
      totalQuantity: valid ? totalQty : null,
      base: valid ? kopToNumber(baseKop) : null,
      markup: valid ? kopToNumber(markupKop) : null,
      discount: valid ? kopToNumber(discountKop) : null,
      total: valid ? kopToNumber(totalKop) : null,
      currency: 'RUB',
      items: payloadItems,
      composition: composition
    };

    /* Скрытые поля — значения для отправки вместе с заказом */
    if (valid) {
      setField('calc_total', kopToDecimal(totalKop));
      setField('calc_quantity', String(totalQty));
      setField('calc_base', kopToDecimal(baseKop));
      setField('calc_markup', kopToDecimal(markupKop));
      setField('calc_discount', kopToDecimal(discountKop));
      setField('calc_urgency', URGENCY_LABELS[urgency]);
      setField('calc_composition', composition);
      setField('calc_items_json', JSON.stringify(payloadItems));
      setField('calc_valid', 'true');
    } else {
      clearTransferFields(URGENCY_LABELS[urgency]);
    }

    lastPayload = payload;

    try {
      doc.dispatchEvent(new CustomEvent('fotomoment:calc-change', { detail: clonePayload(payload) }));
    } catch (err) { /* пользовательское событие — не критично */ }

    return payload;
  }

  /* ---------- Сброс калькулятора ---------- */
  function resetCalc() {
    urgencyInputs.forEach(function (input) {
      input.checked = input.value === 'standard';
    });

    itemsEl.innerHTML = '';
    createItem({ format: '10x15', paper: 'gloss', qty: 1 });
    renumber();
    recalc();
  }

  /* ---------- События ---------- */
  addBtn.addEventListener('click', function () {
    var item = createItem({ format: '10x15', paper: 'gloss', qty: 1 });
    renumber();
    recalc();

    var firstField = $('[data-calc-format]', item);
    if (firstField) firstField.focus();
  });

  resetBtn.addEventListener('click', resetCalc);

  itemsEl.addEventListener('input', function (event) {
    if (matches(event.target, '[data-calc-qty]')) recalc();
  });

  itemsEl.addEventListener('change', function (event) {
    var target = event.target;
    if (!target || typeof target.matches !== 'function') return;

    if (target.matches('[data-calc-qty]')) {
      var check = validateQty(target.value);
      if (check.ok) target.value = String(check.value);
    }
    if (target.matches('[data-calc-qty], [data-calc-format], [data-calc-paper]')) recalc();
  });

  itemsEl.addEventListener('click', function (event) {
    var removeBtn = event.target && event.target.closest
      ? event.target.closest('[data-calc-remove]')
      : null;
    if (!removeBtn || !itemsEl.contains(removeBtn) || removeBtn.disabled) return;

    var nodes = $$('[data-calc-item]', itemsEl);
    if (nodes.length <= 1) return;

    var item = removeBtn.closest('[data-calc-item]');
    var index = nodes.indexOf(item);
    if (index === -1) return;

    itemsEl.removeChild(item);
    renumber();
    recalc();

    var remaining = $$('[data-calc-item]', itemsEl);
    var focusTarget = remaining[Math.min(index, remaining.length - 1)];
    var focusEl = focusTarget ? $('[data-calc-format]', focusTarget) : addBtn;
    if (focusEl) focusEl.focus();
  });

  form.addEventListener('change', function (event) {
    if (matches(event.target, '[data-calc-urgency]')) recalc();
  });

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    var active = doc.activeElement;
    if (matches(active, '[data-calc-qty]')) {
      var check = validateQty(active.value);
      if (check.ok) active.value = String(check.value);
    }
    recalc();
  });

  if (output.cta) {
    output.cta.addEventListener('click', function (event) {
      if (!output.cta.classList.contains('is-disabled')) return;
      event.preventDefault();
      var firstInvalid = $('.calc-item.is-invalid [data-calc-qty]', itemsEl);
      if (firstInvalid) firstInvalid.focus();
    });
  }

  /* ---------- Публичный интерфейс для интеграции с Яндекс Формой ---------- */
  window.FotoMomentCalc = {
    getPayload: function () {
      return lastPayload ? clonePayload(lastPayload) : null;
    },
    recalculate: function () {
      return clonePayload(recalc());
    },
    reset: resetCalc,
    addItem: function () {
      addBtn.click();
    }
  };

  /* ---------- Стартовое состояние: одна позиция 10 × 15, глянцевая, 1 шт. ---------- */
  createItem({ format: '10x15', paper: 'gloss', qty: 1 });
  renumber();
  recalc();
})();
