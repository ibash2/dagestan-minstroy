(function () {
  "use strict";

  var DATA = window.SITE_DATA || { news: [], documents: [], pages: [] };
  var NEWS = (DATA.news || []).slice().sort(function (a, b) {
    return String(b.date).localeCompare(String(a.date));
  });
  var DOCS = (DATA.documents || []).slice();

  var DOC_CATS = {
    npa: "Нормативные правовые акты",
    projects: "Проекты правовых актов",
    regulations: "Административные регламенты",
    forms: "Формы и образцы документов",
    opendata: "Открытые данные",
    protocols: "Протоколы"
  };
  var DOC_CAT_ORDER = ["npa", "projects", "regulations", "forms", "opendata", "protocols"];

  var A11Y_KEY = "minstroy-a11y";
  var A11Y_SIZES = [16, 20, 24, 28, 32];

  var searchState = { open: false, close: null };
  var mobileMenuApi = null;

  function $(sel, ctx) {
    return (ctx || document).querySelector(sel);
  }

  function $$(sel, ctx) {
    return Array.prototype.slice.call((ctx || document).querySelectorAll(sel));
  }

  function escapeHTML(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  function stripTags(html) {
    var div = document.createElement("div");
    div.innerHTML = html || "";
    return div.textContent || "";
  }

  function norm(value) {
    return String(value || "").toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();
  }

  function debounce(fn, ms) {
    var timer = null;
    return function () {
      var ctx = this;
      var args = arguments;
      clearTimeout(timer);
      timer = setTimeout(function () {
        fn.apply(ctx, args);
      }, ms);
    };
  }

  function byId(list, id) {
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) return list[i];
    }
    return null;
  }

  function prefersReduced() {
    return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function setQueryParam(key, value) {
    try {
      var url = new URL(window.location.href);
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
      var next = url.pathname + (url.search || "") + url.hash;
      window.history.replaceState(null, "", next);
    } catch (err) {}
  }

  /* ---------- Оверлеи, фокус, модальные окна ---------- */

  var overlayStack = [];

  function getFocusable(container) {
    var selector =
      'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), ' +
      'select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    return Array.prototype.slice.call(container.querySelectorAll(selector)).filter(function (el) {
      return !el.hidden && el.getClientRects().length > 0 && el.getAttribute("aria-hidden") !== "true";
    });
  }

  function trapFocus(e, container) {
    var items = getFocusable(container);
    if (!items.length) {
      e.preventDefault();
      return;
    }
    var first = items[0];
    var last = items[items.length - 1];
    var active = document.activeElement;
    if (e.shiftKey) {
      if (active === first || !container.contains(active)) {
        e.preventDefault();
        last.focus();
      }
    } else if (active === last || !container.contains(active)) {
      e.preventDefault();
      first.focus();
    }
  }

  function hasOpenOverlay() {
    return (
      !!document.querySelector(".modal:not([hidden])") ||
      searchState.open ||
      !!(mobileMenuApi && mobileMenuApi.isOpen())
    );
  }

  function syncBodyLock() {
    document.body.classList.toggle("modal-open", hasOpenOverlay());
  }

  function openOverlay(el, opts) {
    if (!el) return;
    opts = opts || {};
    if (overlayStack.some(function (item) { return item.el === el; })) return;
    var lastFocus = document.activeElement;
    el.hidden = false;
    overlayStack.push({ el: el, lastFocus: lastFocus });
    syncBodyLock();
    var focusTarget = opts.focus || getFocusable(el)[0];
    if (focusTarget && typeof focusTarget.focus === "function") {
      try {
        focusTarget.focus({ preventScroll: true });
      } catch (err) {
        focusTarget.focus();
      }
    }
  }

  function closeOverlay(el, opts) {
    if (!el) return;
    opts = opts || {};
    el.hidden = true;
    var index = -1;
    for (var i = 0; i < overlayStack.length; i++) {
      if (overlayStack[i].el === el) {
        index = i;
        break;
      }
    }
    var entry = null;
    if (index !== -1) entry = overlayStack.splice(index, 1)[0];
    syncBodyLock();
    if (opts.restoreFocus !== false && entry && entry.lastFocus && document.contains(entry.lastFocus)) {
      try {
        entry.lastFocus.focus({ preventScroll: true });
      } catch (err) {}
    }
  }

  /* ---------- Читалка новостей и документов ---------- */

  var readerModal = $("#reader-modal");
  var reader = readerModal
    ? {
        eyebrow: $("#reader-eyebrow"),
        title: $("#reader-title"),
        meta: $("#reader-meta"),
        body: $("#reader-body"),
        foot: $("#reader-foot"),
        scroll: $("#reader-scroll"),
        printBtn: $("[data-reader-print]", readerModal)
      }
    : null;
  var privacyModal = $("#privacy-modal");

  function openReader(config) {
    if (!reader) return;
    reader.eyebrow.textContent = config.eyebrow || "";
    reader.title.textContent = config.title || "";
    reader.meta.innerHTML = config.meta || "";
    reader.body.innerHTML = config.body || "";
    reader.foot.innerHTML = config.foot || "";
    reader.printBtn.hidden = !config.printable;
    reader.scroll.scrollTop = 0;
    openOverlay(readerModal, { focus: $(".icon-btn", readerModal) });
  }

  function closeModal(el) {
    if (!el) return;
    if (el === readerModal) {
      closeOverlay(readerModal);
      setQueryParam("item", "");
      setQueryParam("doc", "");
      return;
    }
    closeOverlay(el);
  }

  function openNews(id) {
    var item = byId(NEWS, id);
    if (!item) return;
    setQueryParam("item", id);
    openReader({
      eyebrow: "Новости · " + item.category,
      title: item.title,
      meta:
        '<span class="doc-badge">' + escapeHTML(item.category) + "</span>" +
        '<time datetime="' + escapeHTML(item.date) + '">' + escapeHTML(item.dateLabel) + "</time>",
      body: item.body,
      foot:
        "<p>Материал подготовлен по данным официального сайта Минстроя Дагестана — " +
        '<span class="nowrap">minstroy.e-dag.ru</span>. Демонстрационная версия публикации.</p>',
      printable: true
    });
  }

  function openDoc(id) {
    var doc = byId(DOCS, id);
    if (!doc) return;
    setQueryParam("doc", id);
    var categoryLabel = DOC_CATS[doc.category] || "Документ";
    openReader({
      eyebrow: "Документы · " + categoryLabel,
      title: doc.title,
      meta:
        '<span class="doc-badge">' + escapeHTML(categoryLabel) + "</span>" +
        (doc.type && doc.type !== categoryLabel ? "<span>" + escapeHTML(doc.type) + "</span>" : "") +
        (doc.number && doc.number !== "—" ? "<span>" + escapeHTML(doc.number) + "</span>" : "") +
        '<time datetime="' + escapeHTML(doc.date) + '">' + escapeHTML(doc.dateLabel) + "</time>" +
        "<span>" + escapeHTML(doc.size || "") + "</span>",
      body: doc.body,
      foot:
        "<p>Демонстрационная версия документа. Актуальный текст и официальные файлы размещаются на официальном сайте Минстроя Дагестана — " +
        '<span class="nowrap">minstroy.e-dag.ru</span>.</p>',
      printable: true
    });
  }

  function initModals() {
    $$(".modal").forEach(function (modal) {
      $$("[data-modal-close]", modal).forEach(function (btn) {
        btn.addEventListener("click", function () {
          closeModal(modal);
        });
      });
    });
  }

  /* ---------- Карточки новостей ---------- */

  function newsCardHTML(item) {
    var url = "news.html?item=" + encodeURIComponent(item.id);
    return (
      '<article class="news-card">' +
      '<a class="news-card__media news-card__media--' + escapeHTML(item.tone || "blue") + '" href="' + url + '" tabindex="-1" aria-hidden="true">' +
      '<svg class="icon" aria-hidden="true"><use href="#' + escapeHTML(item.icon || "i-doc") + '"></use></svg>' +
      '<span class="news-card__badge">' + escapeHTML(item.category) + "</span>" +
      "</a>" +
      '<div class="news-card__body">' +
      '<div class="news-card__meta"><time datetime="' + escapeHTML(item.date) + '">' + escapeHTML(item.dateLabel) + "</time></div>" +
      '<h3 class="news-card__title"><a href="' + url + '" data-news-open="' + escapeHTML(item.id) + '">' + escapeHTML(item.title) + "</a></h3>" +
      '<p class="news-card__excerpt">' + escapeHTML(item.excerpt) + "</p>" +
      '<a class="link-arrow" href="' + url + '" data-news-open="' + escapeHTML(item.id) + '">Читать материал ' +
      '<svg class="icon" aria-hidden="true"><use href="#i-arrow-right"></use></svg></a>' +
      "</div></article>"
    );
  }

  function featuredHTML(item) {
    var url = "news.html?item=" + encodeURIComponent(item.id);
    return (
      '<article class="news-featured">' +
      '<a class="news-featured__media news-card__media--' + escapeHTML(item.tone || "blue") + '" href="' + url + '" tabindex="-1" aria-hidden="true">' +
      '<svg class="icon" aria-hidden="true"><use href="#' + escapeHTML(item.icon || "i-doc") + '"></use></svg>' +
      '<span class="news-card__badge">' + escapeHTML(item.category) + "</span>" +
      "</a>" +
      '<div class="news-featured__body">' +
      '<div class="news-featured__meta"><time datetime="' + escapeHTML(item.date) + '">' + escapeHTML(item.dateLabel) + "</time><span>Главная публикация</span></div>" +
      '<h2 class="news-featured__title"><a href="' + url + '" data-news-open="' + escapeHTML(item.id) + '">' + escapeHTML(item.title) + "</a></h2>" +
      '<p class="news-featured__excerpt">' + escapeHTML(item.excerpt) + "</p>" +
      '<a class="link-arrow" href="' + url + '" data-news-open="' + escapeHTML(item.id) + '">Читать материал ' +
      '<svg class="icon" aria-hidden="true"><use href="#i-arrow-right"></use></svg></a>' +
      "</div></article>"
    );
  }

  /* ---------- Страница новостей ---------- */

  function initNewsPage() {
    var grid = $("#news-grid");
    if (!grid) return;

    var featuredEl = $("#news-featured");
    var filtersEl = $("#news-filters");
    var countEl = $("#news-count");
    var emptyEl = $("#news-empty");
    var loadMoreBtn = $("#news-load-more");
    var searchInput = $("#news-search");
    var resetBtn = $("#news-reset");

    var categories = ["Строительство", "ЖКХ", "Городская среда", "Официально", "Объявления"];
    NEWS.forEach(function (item) {
      if (categories.indexOf(item.category) === -1) categories.push(item.category);
    });

    var state = { category: "all", query: "", limit: 6 };

    function chipHTML(value, label, count, active) {
      return (
        '<button type="button" class="chip' + (active ? " is-active" : "") + '" data-news-cat="' + escapeHTML(value) + '" aria-pressed="' + (active ? "true" : "false") + '">' +
        escapeHTML(label) + ' <span class="chip__count">' + count + "</span></button>"
      );
    }

    function renderFilters() {
      var html = chipHTML("all", "Все", NEWS.length, state.category === "all");
      categories.forEach(function (cat) {
        var count = NEWS.filter(function (item) {
          return item.category === cat;
        }).length;
        if (count) html += chipHTML(cat, cat, count, state.category === cat);
      });
      filtersEl.innerHTML = html;
    }

    function matchesQuery(item, q) {
      if (!q) return true;
      var haystack = norm(item.title + " " + item.excerpt + " " + stripTags(item.body) + " " + item.category);
      return haystack.indexOf(q) !== -1;
    }

    function render() {
      var q = norm(state.query);
      var list = NEWS.filter(function (item) {
        var catOk = state.category === "all" || item.category === state.category;
        return catOk && matchesQuery(item, q);
      });

      var showFeatured = state.category === "all" && !q && list.length > 0;
      if (showFeatured) {
        featuredEl.innerHTML = featuredHTML(list[0]);
        list = list.slice(1);
      } else {
        featuredEl.innerHTML = "";
      }

      var shown = list.slice(0, state.limit);
      grid.innerHTML = shown.map(newsCardHTML).join("");
      grid.hidden = shown.length === 0;

      var isEmpty = list.length === 0 && !showFeatured;
      emptyEl.hidden = !isEmpty;

      if (isEmpty) {
        countEl.textContent = "";
      } else if (showFeatured) {
        countEl.textContent = "Всего материалов: " + NEWS.length;
      } else {
        countEl.textContent = "Найдено материалов: " + list.length;
      }

      loadMoreBtn.hidden = list.length <= state.limit;
    }

    filtersEl.addEventListener("click", function (e) {
      var btn = e.target.closest("[data-news-cat]");
      if (!btn) return;
      state.category = btn.getAttribute("data-news-cat");
      state.limit = 6;
      renderFilters();
      render();
    });

    if (searchInput) {
      searchInput.addEventListener(
        "input",
        debounce(function () {
          state.query = searchInput.value;
          state.limit = 6;
          render();
        }, 140)
      );
    }

    if (loadMoreBtn) {
      loadMoreBtn.addEventListener("click", function () {
        state.limit += 6;
        render();
      });
    }

    if (resetBtn) {
      resetBtn.addEventListener("click", function () {
        state.category = "all";
        state.query = "";
        state.limit = 6;
        if (searchInput) searchInput.value = "";
        renderFilters();
        render();
        if (searchInput) searchInput.focus();
      });
    }

    renderFilters();
    render();
  }

  /* ---------- Страница документов ---------- */

  function docRowHTML(doc) {
    var categoryLabel = DOC_CATS[doc.category] || "Документ";
    var url = "documents.html?doc=" + encodeURIComponent(doc.id);
    return (
      '<a class="doc-row" href="' + url + '" data-doc-open="' + escapeHTML(doc.id) + '">' +
      '<span class="doc-row__icon"><svg class="icon" aria-hidden="true"><use href="#i-doc"></use></svg></span>' +
      '<span class="doc-row__main">' +
      '<span class="doc-row__title">' + escapeHTML(doc.title) + "</span>" +
      '<span class="doc-row__meta">' +
      '<span class="doc-badge">' + escapeHTML(categoryLabel) + "</span>" +
      "<span>" + escapeHTML(doc.dateLabel) + "</span>" +
      (doc.number && doc.number !== "—" ? "<span>" + escapeHTML(doc.number) + "</span>" : "") +
      "<span>" + escapeHTML(doc.size || "") + "</span>" +
      "</span>" +
      '<span class="doc-row__excerpt">' + escapeHTML(doc.excerpt) + "</span>" +
      "</span>" +
      '<span class="doc-row__action">Открыть <svg class="icon" aria-hidden="true"><use href="#i-arrow-right"></use></svg></span>' +
      "</a>"
    );
  }

  function initDocumentsPage() {
    var listEl = $("#doc-list");
    if (!listEl) return;

    var filtersEl = $("#doc-filters");
    var countEl = $("#doc-count");
    var emptyEl = $("#doc-empty");
    var searchInput = $("#doc-search");
    var sortSelect = $("#doc-sort");
    var resetBtn = $("#doc-reset");

    var urlCat = null;
    try {
      urlCat = new URLSearchParams(window.location.search).get("cat");
    } catch (err) {}

    var state = {
      category: urlCat && DOC_CATS[urlCat] ? urlCat : "all",
      query: "",
      sort: "newest"
    };

    function chipHTML(value, label, count, active) {
      return (
        '<button type="button" class="chip' + (active ? " is-active" : "") + '" data-doc-cat="' + escapeHTML(value) + '" aria-pressed="' + (active ? "true" : "false") + '">' +
        escapeHTML(label) + ' <span class="chip__count">' + count + "</span></button>"
      );
    }

    function renderFilters() {
      var html = chipHTML("all", "Все", DOCS.length, state.category === "all");
      DOC_CAT_ORDER.forEach(function (key) {
        var count = DOCS.filter(function (doc) {
          return doc.category === key;
        }).length;
        if (count) html += chipHTML(key, DOC_CATS[key], count, state.category === key);
      });
      filtersEl.innerHTML = html;
    }

    function filteredDocs() {
      var q = norm(state.query);
      var list = DOCS.filter(function (doc) {
        var catOk = state.category === "all" || doc.category === state.category;
        if (!catOk) return false;
        if (!q) return true;
        var haystack = norm(
          doc.title + " " + doc.excerpt + " " + (doc.type || "") + " " + (doc.number || "") + " " +
          (DOC_CATS[doc.category] || "") + " " + stripTags(doc.body)
        );
        return haystack.indexOf(q) !== -1;
      });

      list.sort(function (a, b) {
        if (state.sort === "alphabet") return String(a.title).localeCompare(String(b.title), "ru");
        return String(b.date).localeCompare(String(a.date));
      });
      return list;
    }

    function render() {
      var list = filteredDocs();
      listEl.innerHTML = list.map(docRowHTML).join("");
      listEl.hidden = list.length === 0;
      emptyEl.hidden = list.length !== 0;

      var hasFilter = state.category !== "all" || !!state.query.trim();
      countEl.textContent = list.length
        ? (hasFilter ? "Найдено документов: " : "Всего документов: ") + list.length
        : "";
    }

    filtersEl.addEventListener("click", function (e) {
      var btn = e.target.closest("[data-doc-cat]");
      if (!btn) return;
      state.category = btn.getAttribute("data-doc-cat");
      setQueryParam("cat", state.category === "all" ? "" : state.category);
      renderFilters();
      render();
    });

    if (searchInput) {
      searchInput.addEventListener(
        "input",
        debounce(function () {
          state.query = searchInput.value;
          render();
        }, 120)
      );
    }

    if (sortSelect) {
      sortSelect.addEventListener("change", function () {
        state.sort = sortSelect.value;
        render();
      });
    }

    if (resetBtn) {
      resetBtn.addEventListener("click", function () {
        state.category = "all";
        state.query = "";
        state.sort = "newest";
        if (searchInput) searchInput.value = "";
        if (sortSelect) sortSelect.value = "newest";
        setQueryParam("cat", "");
        renderFilters();
        render();
        if (searchInput) searchInput.focus();
      });
    }

    renderFilters();
    render();
  }

  /* ---------- Электронная приёмная ---------- */

  function initAppealForm() {
    var form = $("#appeal-form");
    if (!form) return;

    var success = $("#appeal-success");
    var numberEl = $("#appeal-number");
    var resetSuccess = $("#appeal-reset");
    var counter = $("#f-message-counter");

    var fields = {
      name: {
        input: $("#f-name"),
        error: $("#f-name-error"),
        validate: function (value) {
          var v = value.trim();
          if (v.length < 3) return "Укажите фамилию, имя и отчество";
          if (!/[А-Яа-яЁёA-Za-z]/.test(v)) return "Укажите фамилию, имя и отчество буквами";
          return "";
        }
      },
      email: {
        input: $("#f-email"),
        error: $("#f-email-error"),
        validate: function (value) {
          var v = value.trim();
          if (!v) return "Укажите адрес электронной почты";
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return "Введите корректный адрес электронной почты";
          return "";
        }
      },
      phone: {
        input: $("#f-phone"),
        error: $("#f-phone-error"),
        validate: function (value) {
          var v = value.trim();
          if (!v) return "";
          var digits = v.replace(/\D/g, "");
          if (digits.length < 10 || digits.length > 15) return "Укажите корректный номер телефона (не менее 10 цифр)";
          return "";
        }
      },
      topic: {
        input: $("#f-topic"),
        error: $("#f-topic-error"),
        validate: function (value) {
          return value ? "" : "Выберите тему обращения";
        }
      },
      message: {
        input: $("#f-message"),
        error: $("#f-message-error"),
        validate: function (value) {
          var n = value.trim().length;
          if (n === 0) return "Опишите вопрос в тексте обращения";
          if (n < 20) return "Опишите вопрос подробнее — не менее 20 символов (сейчас " + n + ")";
          if (n > 2000) return "Текст обращения не должен превышать 2000 символов";
          return "";
        }
      },
      consent: {
        input: $("#f-consent"),
        error: $("#f-consent-error"),
        validate: function (value, input) {
          return input.checked ? "" : "Необходимо согласие на обработку персональных данных";
        }
      }
    };

    var submitted = false;

    function setError(key, message) {
      var field = fields[key];
      if (!field || !field.input) return;
      field.error.textContent = message || "";
      field.error.hidden = !message;
      if (message) field.input.setAttribute("aria-invalid", "true");
      else field.input.removeAttribute("aria-invalid");
      var wrap = field.input.closest(".field");
      if (wrap) wrap.classList.toggle("has-error", !!message);
    }

    function validateField(key) {
      var field = fields[key];
      if (!field || !field.input) return true;
      var message = field.validate(field.input.value, field.input);
      setError(key, message);
      return !message;
    }

    Object.keys(fields).forEach(function (key) {
      var field = fields[key];
      if (!field.input) return;
      var isChoice = field.input.tagName === "SELECT" || field.input.type === "checkbox";
      if (isChoice) {
        field.input.addEventListener("change", function () {
          if (key === "consent" || submitted || field.input.value) validateField(key);
        });
      } else {
        field.input.addEventListener("input", function () {
          if (!field.error.hidden) validateField(key);
        });
        field.input.addEventListener("blur", function () {
          if (submitted || field.input.value.trim()) validateField(key);
        });
      }
    });

    var messageInput = fields.message.input;
    function updateCounter() {
      if (counter && messageInput) counter.textContent = messageInput.value.length + " / 2000";
    }
    if (messageInput) {
      messageInput.setAttribute("maxlength", "2000");
      messageInput.addEventListener("input", updateCounter);
      updateCounter();
    }

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      submitted = true;
      var firstInvalid = null;
      Object.keys(fields).forEach(function (key) {
        var ok = validateField(key);
        if (!ok && !firstInvalid) firstInvalid = fields[key].input;
      });

      if (firstInvalid) {
        firstInvalid.focus();
        return;
      }

      var number = "МН-2026-" + String(Math.floor(10000 + Math.random() * 90000));
      if (numberEl) numberEl.textContent = number;

      var layout = form.closest(".appeal-layout");
      if (layout) layout.hidden = true;
      form.hidden = true;
      if (success) {
        success.hidden = false;
        try {
          success.focus({ preventScroll: true });
        } catch (err) {
          success.focus();
        }
        if (!prefersReduced() && success.scrollIntoView) {
          success.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }
    });

    if (resetSuccess) {
      resetSuccess.addEventListener("click", function () {
        form.reset();
        submitted = false;
        Object.keys(fields).forEach(function (key) {
          setError(key, "");
        });
        updateCounter();
        if (success) success.hidden = true;
        form.hidden = false;
        var layout = form.closest(".appeal-layout");
        if (layout) layout.hidden = false;
        if (fields.name.input) fields.name.input.focus();
      });
    }
  }

  /* ---------- Навигация по разделам страницы «Деятельность» ---------- */

  function initActivityNav() {
    var nav = $(".activity-nav");
    if (!nav) return;
    var links = $$(".activity-nav__list a", nav);
    var sections = [];

    links.forEach(function (link) {
      var id = (link.getAttribute("href") || "").replace("#", "");
      var section = id ? document.getElementById(id) : null;
      if (section) sections.push(section);
    });
    if (!sections.length) return;

    function setActive(id) {
      links.forEach(function (link) {
        var active = link.getAttribute("href") === "#" + id;
        link.classList.toggle("is-active", active);
        if (active) link.setAttribute("aria-current", "true");
        else link.removeAttribute("aria-current");
      });
    }

    links.forEach(function (link) {
      link.addEventListener("click", function () {
        var id = (link.getAttribute("href") || "").replace("#", "");
        if (id) setActive(id);
      });
    });

    if ("IntersectionObserver" in window) {
      var visibility = {};
      var observer = new IntersectionObserver(
        function (entries) {
          entries.forEach(function (entry) {
            visibility[entry.target.id] = entry.isIntersecting;
          });
          for (var i = 0; i < sections.length; i++) {
            if (visibility[sections[i].id]) {
              setActive(sections[i].id);
              break;
            }
          }
        },
        { rootMargin: "-150px 0px -62% 0px", threshold: 0 }
      );
      sections.forEach(function (section) {
        observer.observe(section);
      });
    }
  }

  /* ---------- Поиск по сайту ---------- */

  function initSearch() {
    var modal = $("#search-modal");
    if (!modal) return;

    var input = $("#search-input");
    var resultsEl = $("#search-results");
    var clearBtn = $("[data-search-clear]", modal);
    var panel = $(".search-modal__panel", modal);
    var lastFocus = null;

    var TYPE_ORDER = { "Раздел": 0, "Страница": 1, "Новость": 2, "Документ": 3 };
    var index = [];

    (DATA.pages || []).forEach(function (page) {
      index.push({
        title: page.title,
        type: page.type || "Раздел",
        url: page.url,
        text: page.text || "",
        attrs: ""
      });
    });

    NEWS.forEach(function (item) {
      index.push({
        title: item.title,
        type: "Новость",
        url: "news.html?item=" + encodeURIComponent(item.id),
        text: item.excerpt + " " + stripTags(item.body),
        attrs: 'data-news-open="' + escapeHTML(item.id) + '"'
      });
    });

    DOCS.forEach(function (doc) {
      index.push({
        title: doc.title,
        type: "Документ",
        url: "documents.html?doc=" + encodeURIComponent(doc.id),
        text: doc.excerpt + " " + stripTags(doc.body) + " " + (DOC_CATS[doc.category] || ""),
        attrs: 'data-doc-open="' + escapeHTML(doc.id) + '"'
      });
    });

    index.forEach(function (entry) {
      entry._title = norm(entry.title);
      entry._all = norm(entry.title + " " + entry.text + " " + entry.type);
    });

    function escapeRegExp(value) {
      return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }

    function highlight(text, tokens) {
      var clean = tokens.filter(function (t) {
        return t.length >= 2;
      }).map(escapeRegExp);
      if (!clean.length) return escapeHTML(text);
      var re;
      try {
        re = new RegExp(clean.join("|"), "gi");
      } catch (err) {
        return escapeHTML(text);
      }
      var out = "";
      var last = 0;
      var match;
      while ((match = re.exec(text)) !== null) {
        if (match.index === re.lastIndex) re.lastIndex++;
        out += escapeHTML(text.slice(last, match.index));
        out += "<mark>" + escapeHTML(match[0]) + "</mark>";
        last = match.index + match[0].length;
      }
      out += escapeHTML(text.slice(last));
      return out;
    }

    function search(query) {
      var q = norm(query);
      var tokens = q.split(" ").filter(Boolean);
      if (!tokens.length) return [];
      return index
        .map(function (entry) {
          var ok = tokens.every(function (token) {
            return entry._all.indexOf(token) !== -1;
          });
          if (!ok) return null;
          var rank = 3;
          if (entry._title === q) rank = 0;
          else if (entry._title.indexOf(q) !== -1) rank = 1;
          else if (tokens.every(function (token) { return entry._title.indexOf(token) !== -1; })) rank = 2;
          return { entry: entry, rank: rank };
        })
        .filter(Boolean)
        .sort(function (a, b) {
          if (a.rank !== b.rank) return a.rank - b.rank;
          var ta = TYPE_ORDER[a.entry.type] == null ? 9 : TYPE_ORDER[a.entry.type];
          var tb = TYPE_ORDER[b.entry.type] == null ? 9 : TYPE_ORDER[b.entry.type];
          if (ta !== tb) return ta - tb;
          return a.entry.title.localeCompare(b.entry.title, "ru");
        });
    }

    function renderResults(query) {
      var q = query.trim();
      if (clearBtn) clearBtn.hidden = !q;

      if (norm(q).length < 2) {
        resultsEl.innerHTML =
          '<div class="search-results__empty">Введите запрос из двух и более символов — например, «чистая вода» или «капитальный ремонт».</div>';
        return;
      }

      var found = search(q);
      var tokens = norm(q).split(" ").filter(Boolean);

      if (!found.length) {
        resultsEl.innerHTML =
          '<div class="search-results__empty">По запросу «' + escapeHTML(q) + "» ничего не найдено. Попробуйте изменить формулировку.</div>";
        return;
      }

      var top = found.slice(0, 8);
      var html = top
        .map(function (result) {
          var entry = result.entry;
          var text = stripTags(entry.text);
          var lower = text.toLowerCase();
          var pos = -1;
          for (var i = 0; i < tokens.length; i++) {
            pos = lower.indexOf(tokens[i]);
            if (pos !== -1) break;
          }
          var snippet = text;
          if (pos > 60) {
            snippet = "…" + text.slice(Math.max(0, pos - 50), pos + 130) + "…";
          } else if (text.length > 170) {
            snippet = text.slice(0, 170) + "…";
          }
          return (
            '<a class="search-result" href="' + entry.url + '" ' + entry.attrs + ">" +
            '<span class="search-result__type">' + escapeHTML(entry.type) + "</span>" +
            "<span>" +
            '<span class="search-result__title">' + highlight(entry.title, tokens) + "</span>" +
            '<span class="search-result__snippet">' + highlight(snippet, tokens) + "</span>" +
            "</span></a>"
          );
        })
        .join("");

      if (found.length > top.length) {
        html += '<div class="search-more">Показаны первые ' + top.length + " из " + found.length + " результатов. Уточните запрос, чтобы увидеть больше.</div>";
      }

      resultsEl.innerHTML = html;
    }

    function openSearch() {
      if (searchState.open) return;
      lastFocus = document.activeElement;
      searchState.open = true;
      modal.hidden = false;
      if (input) input.value = "";
      renderResults("");
      syncBodyLock();
      setTimeout(function () {
        if (input) input.focus();
      }, 30);
    }

    function closeSearch(restoreFocus) {
      if (!searchState.open) return;
      searchState.open = false;
      modal.hidden = true;
      syncBodyLock();
      if (restoreFocus !== false && lastFocus && document.contains(lastFocus)) {
        try {
          lastFocus.focus({ preventScroll: true });
        } catch (err) {}
      }
    }

    searchState.close = closeSearch;

    $$("[data-search-open]").forEach(function (btn) {
      btn.addEventListener("click", openSearch);
    });

    $$("[data-search-close]", modal).forEach(function (btn) {
      btn.addEventListener("click", function () {
        closeSearch();
      });
    });

    if (input) {
      input.addEventListener("input", function () {
        renderResults(input.value);
      });
      input.addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          var first = $(".search-result", resultsEl);
          if (first) first.click();
        }
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener("click", function () {
        if (input) {
          input.value = "";
          input.focus();
        }
        renderResults("");
      });
    }

    $$("[data-search-suggest]", modal).forEach(function (btn) {
      btn.addEventListener("click", function () {
        var value = btn.getAttribute("data-search-suggest") || "";
        if (input) {
          input.value = value;
          input.focus();
        }
        renderResults(value);
      });
    });

    if (resultsEl) {
      resultsEl.addEventListener("click", function (e) {
        var link = e.target.closest("a.search-result");
        if (!link) return;
        if (link.hasAttribute("data-news-open") || link.hasAttribute("data-doc-open")) {
          closeSearch(false);
        }
      });
    }

    document.addEventListener("keydown", function (e) {
      var target = e.target || {};
      var tag = (target.tagName || "").toLowerCase();
      if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (tag === "input" || tag === "textarea" || tag === "select" || target.isContentEditable) return;
        e.preventDefault();
        openSearch();
      } else if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === "k") {
        e.preventDefault();
        openSearch();
      }
    });
  }

  /* ---------- Мобильное меню ---------- */

  function initMobileMenu() {
    var menu = $("#mobile-menu");
    var openBtn = $("[data-menu-open]");
    if (!menu || !openBtn) return;

    var closeBtns = $$("[data-menu-close]", menu);
    var panel = $(".mobile-menu__panel", menu);
    var isOpen = false;
    var lastFocus = null;
    var hideTimer = null;

    function openMenu() {
      clearTimeout(hideTimer);
      lastFocus = document.activeElement;
      menu.hidden = false;
      openBtn.setAttribute("aria-expanded", "true");
      isOpen = true;
      syncBodyLock();
      requestAnimationFrame(function () {
        menu.classList.add("is-open");
      });
      setTimeout(function () {
        var closeBtn = $(".icon-btn", menu);
        if (closeBtn) closeBtn.focus();
      }, 60);
    }

    function closeMenu(restoreFocus) {
      if (!isOpen) return;
      isOpen = false;
      menu.classList.remove("is-open");
      openBtn.setAttribute("aria-expanded", "false");
      syncBodyLock();
      clearTimeout(hideTimer);
      hideTimer = setTimeout(function () {
        menu.hidden = true;
      }, 300);
      if (restoreFocus !== false && lastFocus && document.contains(lastFocus)) {
        try {
          lastFocus.focus({ preventScroll: true });
        } catch (err) {}
      }
    }

    openBtn.addEventListener("click", function () {
      if (isOpen) closeMenu();
      else openMenu();
    });

    closeBtns.forEach(function (btn) {
      btn.addEventListener("click", function () {
        closeMenu();
      });
    });

    $$("a", panel).forEach(function (link) {
      link.addEventListener("click", function () {
        closeMenu(false);
      });
    });

    mobileMenuApi = {
      isOpen: function () {
        return isOpen;
      },
      close: closeMenu
    };
  }

  /* ---------- Версия для слабовидящих ---------- */

  function initA11y() {
    var root = document.documentElement;
    var state = { enabled: false, size: 1, theme: "default", images: "on" };

    try {
      var saved = JSON.parse(localStorage.getItem(A11Y_KEY) || "null");
      if (saved && typeof saved === "object") {
        state.enabled = !!saved.enabled;
        state.size = typeof saved.size === "number" && saved.size >= 0 && saved.size <= 4 ? saved.size : 1;
        state.theme = saved.theme === "white" || saved.theme === "dark" ? saved.theme : "default";
        state.images = saved.images === "off" ? "off" : "on";
      }
    } catch (err) {}

    function apply() {
      root.classList.toggle("a11y", !!state.enabled);
      root.setAttribute("data-a11y-size", String(state.size));
      root.setAttribute("data-a11y-theme", state.theme);
      root.setAttribute("data-a11y-images", state.images);
      root.style.fontSize = state.enabled ? A11Y_SIZES[state.size] + "px" : "";

      $$(".a11y-size").forEach(function (btn) {
        var active = Number(btn.getAttribute("data-a11y-size")) === state.size;
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-pressed", String(active));
      });

      $$(".a11y-theme").forEach(function (btn) {
        var active = btn.getAttribute("data-a11y-theme") === state.theme;
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-pressed", String(active));
      });

      var imagesToggle = $("input[data-a11y-images]");
      if (imagesToggle) imagesToggle.checked = state.images === "on";

      $$(".topbar__a11y").forEach(function (btn) {
        btn.setAttribute("aria-pressed", String(!!state.enabled));
      });
    }

    function persist() {
      try {
        localStorage.setItem(A11Y_KEY, JSON.stringify(state));
      } catch (err) {}
    }

    function update(patch) {
      Object.keys(patch).forEach(function (key) {
        state[key] = patch[key];
      });
      apply();
      persist();
    }

    $$("[data-a11y-toggle]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        update({ enabled: !state.enabled });
      });
    });

    $$(".a11y-size").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var size = Number(btn.getAttribute("data-a11y-size"));
        if (size >= 0 && size <= 4) update({ size: size });
      });
    });

    $$(".a11y-theme").forEach(function (btn) {
      btn.addEventListener("click", function () {
        update({ theme: btn.getAttribute("data-a11y-theme") || "default" });
      });
    });

    var imagesToggle = $("input[data-a11y-images]");
    if (imagesToggle) {
      imagesToggle.addEventListener("change", function () {
        update({ images: imagesToggle.checked ? "on" : "off" });
      });
    }

    apply();
  }

  /* ---------- Анимация появления блоков ---------- */

  function initReveal() {
    if (!("IntersectionObserver" in window) || prefersReduced()) return;
    var selector =
      ".section-head, .direction-card, .stat, .news-card, .program-tile, .resource-card, .fact-card, " +
      ".task-card, .timeline__item, .leader-card, .org-card, .about-brief__content, .programs__intro, " +
      ".program-card, .activity-section, .contact-card, .doc-row, .notice, .split-intro > *, " +
      ".structure__block, .cta-band__inner, .map-card, .visit-card, .appeal-form, .appeal-aside";
    var elements = $$(selector);
    if (!elements.length) return;

    elements.forEach(function (el) {
      el.classList.add("reveal");
    });

    var observer = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        });
      },
      { rootMargin: "0px 0px -6% 0px", threshold: 0.05 }
    );

    elements.forEach(function (el) {
      observer.observe(el);
    });
  }

  /* ---------- Кнопка «Наверх» ---------- */

  function initToTop() {
    var btn = $("[data-to-top]");
    if (!btn) return;
    function update() {
      btn.classList.toggle("is-visible", window.scrollY > 600);
    }
    window.addEventListener("scroll", update, { passive: true });
    update();
    btn.addEventListener("click", function () {
      window.scrollTo({ top: 0, behavior: prefersReduced() ? "auto" : "smooth" });
    });
  }

  /* ---------- Глобальные обработчики ---------- */

  function initGlobalHandlers() {
    document.addEventListener("click", function (e) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var target = e.target instanceof Element ? e.target : null;
      if (!target) return;

      var printBtn = target.closest("[data-reader-print]");
      if (printBtn) {
        e.preventDefault();
        window.print();
        return;
      }

      var privacyBtn = target.closest("[data-privacy-open]");
      if (privacyBtn) {
        e.preventDefault();
        openOverlay(privacyModal, { focus: getFocusable(privacyModal)[0] });
        return;
      }

      var link = target.closest("a[href]");
      if (!link) return;

      var href = link.getAttribute("href") || "";
      var itemId = link.getAttribute("data-news-open");
      var docId = link.getAttribute("data-doc-open");

      if (!itemId && href.indexOf("news.html?item=") !== -1) {
        try {
          itemId = new URL(link.href, window.location.href).searchParams.get("item");
        } catch (err) {}
      }
      if (!docId && href.indexOf("documents.html?doc=") !== -1) {
        try {
          docId = new URL(link.href, window.location.href).searchParams.get("doc");
        } catch (err) {}
      }

      if (itemId) {
        e.preventDefault();
        if (searchState.open && searchState.close) searchState.close(false);
        openNews(itemId);
        return;
      }
      if (docId) {
        e.preventDefault();
        if (searchState.open && searchState.close) searchState.close(false);
        openDoc(docId);
        return;
      }
    });

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        if (searchState.open && searchState.close) {
          searchState.close();
          return;
        }
        var openModals = $$(".modal:not([hidden])");
        if (openModals.length) {
          closeModal(openModals[openModals.length - 1]);
          return;
        }
        if (mobileMenuApi && mobileMenuApi.isOpen()) {
          mobileMenuApi.close();
        }
        return;
      }

      if (e.key === "Tab") {
        var container = null;
        if (searchState.open) {
          container = $(".search-modal__panel");
        } else {
          var modals = $$(".modal:not([hidden])");
          if (modals.length) container = modals[modals.length - 1];
          else if (mobileMenuApi && mobileMenuApi.isOpen()) container = $(".mobile-menu__panel");
        }
        if (container) trapFocus(e, container);
      }
    });
  }

  function initDeepLinks() {
    var params;
    try {
      params = new URLSearchParams(window.location.search);
    } catch (err) {
      return;
    }
    var item = params.get("item");
    var doc = params.get("doc");
    if (item && byId(NEWS, item)) {
      openNews(item);
    } else if (doc && byId(DOCS, doc)) {
      openDoc(doc);
    }
  }

  function init() {
    initA11y();
    initMobileMenu();
    initModals();
    initGlobalHandlers();
    initSearch();
    initNewsPage();
    initDocumentsPage();
    initAppealForm();
    initActivityNav();
    initReveal();
    initToTop();
    initDeepLinks();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
