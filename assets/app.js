import { analogs, compareProducts, mealCategories, meals, products, sources, stages, tasks } from "./data.js";
import {
  cleanNumber, confirmedOffers, effectiveMeals, fishEstimate, groupExpenses, mealQuantities,
  necessaryQuantities, offerFor, purchaseDate, purchaseLines, publicOffer, quoteFor, quoteStatus,
  readState, selectOffer, storageKey, totals, tripEstimate, unitPrice, updateItem,
} from "./model.js";
import { recipeEstimate } from "./planner.js";
import { asBackup, asCsv, dateOnly, normalizeState, parseBackup } from "./state-io.js";

const paths = {
  sprig: '<path d="M5 21c4-5 7-10 13-16M10 15C5 15 3 12 4 9c4 0 6 2 6 6Zm4-5c-3-3-2-6 1-8 2 3 2 6-1 8Zm-3 6c3-4 7-5 10-3-1 4-5 5-10 3Zm5-7c1-3 3-5 6-5 0 3-3 5-6 5Z"/>',
  pin: '<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18m-13 5h2m4 0h2m-8 3h2"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/><circle cx="9" cy="7" r="4"/>',
  utensils: '<path d="M3 2v7a4 4 0 0 0 8 0V2M7 2v20m14 0V2c-3 0-6 4-6 8v3h6"/>',
  wallet: '<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M21 10h-5a2 2 0 1 0 0 4h5m-6-2h1"/>',
  catalog: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h2m3 0h3m-8 4h2m3 0h3m-8 4h2m3 0h3"/>',
  basket: '<path d="m5 11 4-7m10 7-4-7M3 10h18l-2 9a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1l-2-9Zm6 4 1 3m5-3-1 3"/>',
  minus: '<path d="M5 12h14"/>',
  plus: '<path d="M5 12h14m-7-7v14"/>',
  down: '<path d="M12 5v14m-6-6 6 6 6-6"/>',
  "arrow-right": '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="m20 20-4.8-4.8"/>',
  share: '<path d="M12 15V3m-4 4 4-4 4 4M5 11H4v9h16v-9h-1"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  calculator: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 8h8m-8 4h1m3 0h1m3 0h.01M8 16h1m3 0h1m3 0h.01"/>',
  fish: '<path d="M2 12c4-6 12-6 16 0-4 6-12 6-16 0Zm16 0 4-4v8l-4-4ZM7 11h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
};

const byId = id => document.getElementById(id);
const icon = name => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths[name] + '</svg>';
const food = id => "./assets/food/" + id + ".webp";
const escape = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
const number = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 });
const money = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });
const formatPrice = value => money.format(value) + " ₽";
const countRules = new Intl.PluralRules("ru");
const word = (amount, forms) => forms[countRules.select(amount)];
const dishForms = { one: "блюдо", few: "блюда", many: "блюд", other: "блюда" };
const sizeText = (size, unit) => size < 1 && (unit === "кг" || unit === "л")
  ? number.format(size * 1000) + (unit === "кг" ? " г" : " мл")
  : number.format(size) + " " + unit;
const option = (value, label, selected) => '<option value="' + escape(value) + '"' + (selected ? " selected" : "") + '>' + escape(label) + '</option>';
const summaryValue = (sum, unknown) => sum || !unknown ? formatPrice(sum) : "Без цен";
const activeAliases = { compare: "plan", fish: "plan", check: "plan", sources: "smart", catalog: "smart", "cart-budget": "basket" };
const storage = {
  getItem(key) { return window.localStorage.getItem(key); },
};
const state = normalizeState(readState(storage));
let mealCategory = "all";
let recipeId = "";
let noticeTimer;
let activeView;
let family;
let extras;
let familyLoader;
let extrasLoader;
let shoppingMode = false;
let catalogReady = false;
const openCart = new Set();

function persist() {
  if (family?.active) {
    family.capture(state);
    return;
  }
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    // All values remain usable for the current page.
  }
}

function announce(message) {
  const box = byId("notice");
  clearTimeout(noticeTimer);
  box.textContent = message;
  noticeTimer = setTimeout(() => { box.textContent = ""; }, 3200);
}

function currentHash() {
  return location.hash.slice(1).split("?")[0];
}

function route() {
  const hash = currentHash();
  if (hash === "main") return;
  const id = activeAliases[hash] || (["menu", "smart", "basket", "plan", "family"].includes(hash) ? hash : "menu");
  if (id === "smart" && !catalogReady) initCatalog();
  if (id === "plan") loadExtras();
  if (id === "family") loadFamily();
  document.querySelectorAll(".view").forEach(view => { view.hidden = view.id !== id; });
  document.querySelectorAll(".nav-inner a").forEach(link => {
    if (link.hash === "#" + id) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  const detail = hash === "sources" ? byId("price-sources").parentElement : byId(hash);
  if (detail instanceof HTMLDetailsElement) {
    detail.open = true;
    detail.scrollIntoView({ block: "start" });
  } else if (activeView !== id) {
    window.scrollTo(0, 0);
    if (activeView) {
      const title = byId(id).querySelector("h1");
      title.tabIndex = -1;
      title.focus({ preventScroll: true });
    }
  }
  activeView = id;
}

function renderMeals() {
  byId("meal-filters").innerHTML = mealCategories.map(([id, name]) =>
    `<button type="button" class="chip" data-category="${id}" aria-pressed="${id === mealCategory}">${name}</button>`
  ).join("");
  byId("meal-grid").innerHTML = effectiveMeals(state).filter(meal => mealCategory === "all" || meal.category === mealCategory).map(meal =>
    `<article class="meal-card" data-meal-id="${meal.id}" data-selected="false">
      <button type="button" class="meal-thumb" data-recipe="${meal.id}" aria-label="Состав блюда «${escape(meal.name)}»">
        ${meals.some(entry => entry.id === meal.id) ? `<img src="${food(meal.id + "-thumb")}" width="252" height="252" loading="lazy" decoding="async" alt="">` : icon("utensils")}
      </button>
      <div class="meal-info"><h3 class="meal-title">${escape(meal.name)}</h3>
        <button type="button" data-recipe="${meal.id}">Состав ${icon("chevron")}</button>
      </div>
      <button type="button" class="icon-button" data-select="${meal.id}" aria-label="${escape(meal.name)}"></button>
    </article>`
  ).join("");
  updateMeals();
}

function updateMeals() {
  byId("guest-count").value = state.guests;
  document.querySelector('[data-action="guests-less"]').disabled = state.guests <= 1;
  document.querySelector('[data-action="guests-more"]').disabled = state.guests >= 250;
  byId("meal-count").textContent = state.selected.length + " " + word(state.selected.length, dishForms);
  for (const card of document.querySelectorAll("[data-meal-id]")) {
    const chosen = state.selected.includes(card.dataset.mealId);
    card.dataset.selected = chosen;
    const button = card.querySelector("[data-select]");
    button.setAttribute("aria-pressed", chosen);
    button.innerHTML = icon(chosen ? "check" : "plus");
  }
  if (recipeId) renderRecipe();
}

function renderRecipe() {
  const meal = effectiveMeals(state).find(entry => entry.id === recipeId);
  if (!meal) return;
  byId("recipe-heading").textContent = meal.name;
  const image = byId("recipe-image");
  image.hidden = !meals.some(entry => entry.id === meal.id);
  if (!image.hidden) image.src = food(meal.id);
  const settings = state.mealSettings[meal.id];
  const servings = settings?.servings ?? state.guests;
  byId("recipe-portions").textContent = "Ингредиенты · " + servings + " " +
    word(servings, { one: "порция", few: "порции", many: "порций", other: "порции" });
  byId("recipe-options").innerHTML = `<label>Порции<input id="recipe-servings" type="number" min="1" max="250" step="1" value="${settings?.servings ?? ""}" placeholder="${state.guests} по гостям"></label>` +
    (meal.ready ? `<label>Способ<select id="recipe-mode">${option("cook", "Готовить дома", settings?.mode !== "ready")}${option("ready", "Купить готовое", settings?.mode === "ready")}</select></label>` : "");
  const quantities = mealQuantities(state, meal);
  byId("recipe-ingredients").innerHTML = Object.entries(quantities).map(([id, quantity]) => {
    const product = products[id];
    const need = ["шт.", "уп."].includes(product.unit) ? Math.ceil(quantity) : quantity;
    return `<li><span>${product.name}${state.selected.includes(meal.id) && !state.items[id]?.omitted ? " · в списке" : ""}</span><strong>${sizeText(need, product.unit)}</strong></li>`;
  }).join("");
  const estimate = quantities => {
    const price = recipeEstimate(state, quantities);
    return summaryValue(price.total, price.unknown) + (price.unknown ? " · позиций без цены: " + price.unknown : "");
  };
  byId("recipe-price").textContent = meal.ready
    ? "Дома: " + estimate(Object.fromEntries(Object.entries(meal.ingredients).map(([id, n]) => [id, n * servings / 6]))) + " · Готовое: " + estimate({ [meal.ready]: servings * .17 })
    : "Покупка ингредиентов: " + estimate(quantities);
  byId("dialog-select").dataset.select = meal.id;
  byId("dialog-select").textContent = state.selected.includes(meal.id) ? "Убрать из меню" : "Добавить в меню";
}

function changeMeal(id) {
  const selected = state.selected.includes(id);
  state.selected = selected ? state.selected.filter(entry => entry !== id) : [...state.selected, id];
  updateMeals();
  updateCart();
  announce(selected ? "Блюдо убрано. Корзина пересчитана." : "Блюдо добавлено. Ингредиенты в корзине.");
}

function filterText(value) {
  return value.toLocaleLowerCase("ru").replace(/ё/g, "е").trim();
}

function initCatalog() {
  catalogReady = true;
  const categories = [...new Set(Object.values(products).map(product => product.category))].sort((a, b) => a.localeCompare(b, "ru"));
  const stores = [...new Set(Object.values(products).flatMap(product => product.offers.map(offer => offer.store)))].sort((a, b) => a.localeCompare(b, "ru"));
  byId("catalog-category").insertAdjacentHTML("beforeend", categories.map(label => option(label, label)).join(""));
  byId("catalog-store").insertAdjacentHTML("beforeend", stores.map(label => option(label, label)).join(""));
  byId("price-sources").innerHTML = `<p>Последняя проверка 7 декабря 2026 года. Сводка показывает цену одной упаковки или весовой единицы. Внутри предложения есть цена за кг, литр или штуку и сведения об источнике.</p>
    <p>Корзина сравнивает полную стоимость нужной партии. Акции с известным сроком учитываются в пределах этого срока. Через 14 дней цена без срока требует перепроверки. Цены Food City на 27 декабря уточняются у продавцов.</p>
    <ul class="source-list">${sources.map(([name, url]) => `<li><a class="text-link" href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(name)}</a></li>`).join("")}</ul>`;
  for (const id of ["catalog-category", "catalog-store", "catalog-stage", "catalog-sort", "catalog-verified", "catalog-sale", "catalog-needed"]) {
    byId(id).addEventListener("change", renderCatalog);
  }
  byId("catalog-search").addEventListener("input", renderCatalog);
  renderCatalog();
}

const statuses = {
  published: "Опубликованная цена", unavailable: "Цена не опубликована",
  market: "Ориентир рынка", archive: "Архив предложения", reference: "Наличие уточнить",
  stale: "Нужно перепроверить цену", future: "Акция ещё не началась",
};

function offerMarkup(product, offer, amount = null) {
  const label = statuses[quoteStatus(offer)];
  const price = offer.range ? offer.range + " ₽/кг" : offer.price == null ? "Цена неизвестна" : formatPrice(offer.price);
  const perUnit = unitPrice(offer);
  const linkLabel = offer.sourceType === "card" ? "Карточка товара" : offer.sourceType === "listing" ? "Каталог магазина" : "Открыть источник";
  return `<div class="offer">
    <div class="offer-main">
      <strong>${escape(offer.store)} · ${escape(offer.title)}</strong>
      <span class="offer-unit">${escape(offer.pack || (offer.size ? sizeText(offer.size, product.unit) : "Фасовку уточнить"))}${perUnit != null ? " · " + formatPrice(perUnit) + "/" + (offer.weight ? "кг" : product.unit) : ""}</span>
      <span class="offer-status" data-public="${publicOffer(offer)}">${label}${offer.condition ? " · " + escape(offer.condition) : ""}</span>
      <a class="text-link" href="${escape(offer.url)}" target="_blank" rel="noopener noreferrer">${linkLabel}</a>
    </div>
    <div class="offer-action"><span>${price}</span>
      ${amount !== null ? `<button class="button button-light" type="button" data-pick="${offer.key}" data-product-id="${product.id}">Выбрать</button>` : `<button class="button button-light" type="button" data-add-product="${product.id}" data-offer="${offer.key}">В корзину</button>`}
    </div>
    <p class="offer-note">${[
      amount === null ? "" : (quoteFor(product,offer,amount,state.cards) ? formatPrice(quoteFor(product,offer,amount,state.cards).total) + " за нужный объём" : "Условия или цена требуют уточнения"),
      offer.regularPrice ? "Обычная цена " + formatPrice(offer.regularPrice) : "",
      offer.minQuantity ? "От " + offer.minQuantity + (offer.loose ? " " + product.unit : " уп.") : "",
      offer.maker ? "Производитель " + offer.maker : "", "Проверено " + offer.checkedAt, offer.region,
      offer.availability === "in" ? "В наличии в источнике" : offer.availability === "out" ? "Товар закончился" : "Наличие уточняется",
      offer.validFrom ? "С " + offer.validFrom : "", offer.validTo ? "До " + offer.validTo : "", offer.note,
    ].filter(Boolean).map(escape).join(" · ")}</p>
  </div>`;
}

function renderCatalog() {
  const query = filterText(byId("catalog-search").value);
  const category = byId("catalog-category").value;
  const store = byId("catalog-store").value;
  const stage = byId("catalog-stage").value;
  const sort = byId("catalog-sort").value;
  const verified = byId("catalog-verified").checked;
  const sale = byId("catalog-sale").checked;
  const needed = byId("catalog-needed").checked ? necessaryQuantities(state) : null;
  const opened = new Set([...byId("catalog-list").querySelectorAll("details[open]")].map(el => el.dataset.product));
  const result = Object.values(products).flatMap(product => {
    if (category && product.category !== category) return [];
    if (stage && product.stage !== stage) return [];
    if (needed && !needed[product.id]) return [];
    const offers = product.offers.filter(offer => (!store || offer.store === store) && (!verified || quoteStatus(offer) === "published") &&
      (!sale || quoteStatus(offer) === "published" && (offer.card || (offer.regularPrice > offer.price) || offer.minQuantity)));
    if ((store || verified || sale) && !offers.length) return [];
    const queryWords = query.split(/\s+/).filter(Boolean);
    const searchable = filterText([product.name, product.category, ...offers.map(offer => offer.title + " " + offer.store)].join(" "));
    if (!queryWords.every(token => searchable.includes(token))) return [];
    const compatible = offers.filter(offer => quoteStatus(offer) === "published").sort((a,b) => a.price - b.price);
    const best = compatible[0];
    const quick = compatible.find(offer => quoteFor(product,offer,offer.size,state.cards));
    return [{ product, offers, best, quick }];
  });
  result.sort((a, b) => {
    if (sort === "name") return a.product.name.localeCompare(b.product.name, "ru");
    if (!a.best || !b.best) return Number(!a.best) - Number(!b.best) || a.product.name.localeCompare(b.product.name, "ru");
    return sort === "desc" ? b.best.price - a.best.price : a.best.price - b.best.price;
  });

  byId("catalog-count").textContent = result.length + " из " + Object.keys(products).length;
  byId("catalog-list").innerHTML = result.map(({ product, offers, best, quick }) => {
    const archive = offers.filter(offer => quoteStatus(offer) === "archive");
    const present = offers.filter(offer => !archive.includes(offer));
    return `
    <div class="catalog-entry">
    <details class="catalog-row" data-product="${product.id}" ${opened.has(product.id) ? "open" : ""}>
      <summary>
        <span class="catalog-name">${product.name}<small>${stages[product.stage].short} · ${offers.length} предл.</small></span>
        <span class="catalog-price"><strong>${best ? formatPrice(best.price) : "Цена неизвестна"}</strong>${best ? "<small>" + escape(best.store) + (best.card ? " · по карте" : best.condition ? " · условия" : "") + "</small>" : ""}</span>
      </summary>
      <div class="offers">
        ${best ? offerMarkup(product, best) : ""}
        ${present.filter(offer => offer !== best).map(offer => offerMarkup(product, offer)).join("")}
        ${archive.length ? `<details class="nested-panel"><summary>История цен</summary><div>${archive.map(offer => offerMarkup(product,offer)).join("")}</div></details>` : ""}
        ${offers.length ? "" : `<p class="empty">Сопоставимое предложение с опубликованной ценой пока не найдено.</p>
          <button type="button" class="button button-light" data-add-product="${product.id}">Добавить без цены</button>`}
      </div>
    </details>
    <button class="icon-button catalog-add" type="button" aria-label="Добавить ${escape(product.name)}" data-add-product="${product.id}" ${quick ? 'data-offer="' + quick.key + '"' : ""}>${icon("plus")}</button>
    </div>`;
  }).join("") || '<p class="empty">По этому запросу ничего не найдено.</p>';
}

const stageOptions = active => option("", "Выбрать дату", !active) + Object.entries(stages).map(([key, stage]) => option(key, stage.dates, key === active)).join("");
const input = (label, key, value, max = 1000000, min = 0, step = "any") =>
  `<label>${label}<input type="number" min="${min}" max="${max}" step="${step}" data-field="${key}" value="${escape(value)}"></label>`;

function cartMarkup(line) {
  const { offer, product, id, name, recipeQuantity, bought } = line;
  const item = state.items[id];
  const pack = offer?.size && line.packs ? " × " + sizeText(offer.size, product.unit) : "";
  const quantity = product ? (line.packs ? number.format(line.quantity) + " уп." + pack : sizeText(line.quantity, product.unit)) : number.format(line.quantity) + " шт.";
  const note = [quantity, line.stage || line.date ? purchaseDate(line) : "", line.home ? "Уже дома" : ""].filter(Boolean).join(" · ");
  const choices = product ? `<label class="wide">Предложение<select data-field="offer">
    ${option("", "Без выбранного товара или магазина", !offer)}
    ${product.offers.map(entry => option(entry.key, entry.store + " · " + entry.title + (entry.price !== null && publicOffer(entry) ? " · " + formatPrice(entry.price) : ""), entry.key === offer?.key)).join("")}
    </select></label>` : `<label class="wide">Магазин<input data-field="store" maxlength="60" value="${escape(line.store)}"></label>`;
  const priceLabel = line.packs ? "Цена упаковки, ₽" : product ? "Цена за " + product.unit + ", ₽" : "Цена за штуку, ₽";
  return `<article class="cart-row" data-cart-id="${escape(id)}" data-bought="${Boolean(bought)}">
    <div class="cart-row-top">
      <label class="check-inline"><input type="checkbox" data-field="bought" ${bought ? "checked" : ""}><span class="cart-name">${escape(name)}<small>${escape(note)}</small></span></label>
      ${product ? `<button type="button" class="row-total cart-price-button" data-action="offer-choices" aria-label="Предложения для ${escape(name)}">${line.total === null ? "Без цены" : formatPrice(line.total)}<small>${escape(line.store || "Выбрать магазин")}</small></button>` : `<strong class="row-total">${line.total === null ? "Без цены" : formatPrice(line.total)}</strong>`}
    </div>
    ${offer?.url ? `<div class="cart-meta"><a class="text-link" href="${escape(offer.url)}" target="_blank" rel="noopener noreferrer">${offer.sourceType === "card" ? "Карточка товара" : "Источник цены"}</a><span>${line.price == null ? "" : formatPrice(line.price) + (line.packs ? " / уп." : product ? " / " + product.unit : " / шт.")}</span></div>` : ""}
    <details class="cart-editor" ${shoppingMode || openCart.has(id) ? "open" : ""}>
      <summary>Редактировать</summary>
      <div class="cart-fields">
        ${choices}
        ${input(line.packs ? "Упаковок" : product ? "Количество, " + product.unit : "Количество", "quantity", line.quantity, 10000, 0.001, line.packs ? 1 : "any")}
        ${input(priceLabel, "price", line.price, 1000000, 0, ".01")}
        ${input("Фактическая цена за единицу, ₽", "actualPrice", line.actualPrice, 1000000, 0, ".01")}
        <label class="check-inline"><input data-field="home" type="checkbox" ${line.home ? "checked" : ""}> Уже дома</label>
        <label class="wide">План покупки<select data-field="stage">${stageOptions(line.stage)}</select></label>
        <label class="wide">Конкретная дата<input type="date" data-field="date" value="${escape(line.date)}"></label>
        ${product && recipeQuantity ? `<p class="muted wide">По меню нужно ${sizeText(recipeQuantity, product.unit)}.</p>` : ""}
        ${product && analogs[id]?.length ? `<label class="wide">Аналог<select data-field="substitute">${option("", "Использовать исходный продукт")}${analogs[id].map(sku => option(sku, products[sku].name)).join("")}</select></label>` : ""}
        ${publicOffer(offer) && item?.price !== undefined ? '<button type="button" class="button button-light" data-action="reset-price">Взять цену магазина</button>' : ""}
        <button type="button" class="button button-plain remove" data-action="remove">Убрать</button>
      </div>
    </details>
  </article>`;
}

function updateCart(preserveFocus = false) {
  const previous = document.activeElement;
  const previousId = previous?.closest("[data-cart-id]")?.dataset.cartId;
  const previousField = previous?.dataset.field;
  for (const editor of byId("cart-list").querySelectorAll(".cart-editor")) {
    const id = editor.closest("[data-cart-id]").dataset.cartId;
    if (editor.open) openCart.add(id);
    else openCart.delete(id);
  }
  const lines = purchaseLines(state);
  const { sum, unknown, perPerson, remaining, actual, saving } = totals(lines, state);
  const bought = lines.filter(line => line.bought || line.home).length;
  const field = byId("shop-filter");
  const shop = field.value;
  field.innerHTML = option("", "Все магазины", shop === "") + [...new Set(lines.map(line => line.store || "Без выбранного магазина"))].map(store => option(store, store, store === shop)).join("");
  const search = filterText(byId("shop-search").value);
  const stage = byId("shop-stage").value;
  const day = byId("shop-day").value;
  const visible = shoppingMode ? lines.filter(line => (!field.value || field.value === (line.store || "Без выбранного магазина")) &&
    (stage === "all" || stage === (line.stage || "")) && (!day || day === line.date) && filterText(line.name).includes(search)) : lines;
  byId("cart-list").innerHTML = visible.map(cartMarkup).join("") || (lines.length
    ? '<p class="empty">Подходящих позиций нет.</p>'
    : '<p class="empty">Корзина пуста. Выберите блюда в <a class="text-link" href="#menu">меню</a> или товары в <a class="text-link" href="#smart">каталоге</a>.</p>');
  if (preserveFocus && previousId && previousField) {
    const row = [...byId("cart-list").children].find(element => element.dataset.cartId === previousId);
    row?.querySelector('[data-field="' + previousField + '"]')?.focus({ preventScroll: true });
  }
  byId("cart-mini-total").textContent = summaryValue(sum, unknown);
  byId("cart-mini-person").textContent = "На гостя · " + summaryValue(perPerson, unknown);
  byId("cart-total").textContent = summaryValue(sum, unknown);
  byId("menu-total").textContent = summaryValue(sum, unknown);
  byId("cart-per-person").textContent = "На гостя · " + summaryValue(perPerson, unknown);
  byId("cart-actual").textContent = "Введённые фактические расходы · " + formatPrice(actual);
  byId("cart-saving").textContent = saving ? (saving > 0 ? "Экономия по введённым ценам · " : "Перерасход по введённым ценам · ") + formatPrice(Math.abs(saving)) : "";
  byId("cart-remaining").textContent = (remaining < 0 ? "Сверх бюджета · " : "Остаток бюджета · ") + formatPrice(Math.abs(remaining));
  byId("cart-actual-remaining").textContent = lines.some(line => line.actual != null) ? "Бюджет минус фактические расходы · " + formatPrice(state.budget - actual) : "";
  byId("cart-unknown").textContent = unknown ? "Позиций без цены: " + unknown + ". Сумма предварительная." : "";
  byId("bought-count").textContent = "Куплено " + bought + " из " + lines.length;
  byId("bought-progress").max = lines.length || 1;
  byId("bought-progress").value = bought;
  byId("budget-progress").value = state.budget ? Math.min(100, 100 * sum / state.budget) : sum ? 100 : 0;
  byId("cart-badge").hidden = !lines.length;
  byId("cart-badge").textContent = lines.length;
  const breakdown = (field, title) => `<div><strong>${title}</strong><ul>${groupExpenses(lines, field).map(([name, group]) =>
    `<li><span>${escape(name)}${group.unpriced ? " · без цены: " + group.unpriced : ""}</span><strong>${summaryValue(group.amount, group.unpriced)}</strong></li>`
  ).join("")}</ul></div>`;
  byId("cart-breakdown").innerHTML = lines.length ? '<div class="expenses">' + breakdown("store", "Магазины") + breakdown("stage", "Даты") + "</div>" : '<p class="muted">Когда добавите продукты, здесь появятся суммы.</p>';
  byId("telegram-list").href = "https://t.me/share/url?" + new URLSearchParams({ url:new URL(".",location.href).href, text:shoppingText(lines) });
  if (activeView === "plan") extras?.render(lines);
  persist();
}

function updateCartField(field) {
  const id = field.closest("[data-cart-id]").dataset.cartId;
  const key = field.dataset.field;
  const value = field.value;
  const line = purchaseLines(state).find(row => row.id === id);
  if (!line) return;
  if (key === "quantity" && (!field.checkValidity() || !cleanNumber(value))) {
    field.value = line.quantity;
    return;
  }
  if (["price","actualPrice"].includes(key) && !field.checkValidity()) {
    field.value = line[key] ?? "";
    return;
  }

  if (line.product) {
    if (key === "offer") selectOffer(state, id, line.product.offers.find(offer => offer.key === value), false);
    if (key === "bought") updateItem(state, id, { bought: field.checked });
    if (key === "home") updateItem(state, id, { home: field.checked });
    if (key === "price") updateItem(state, id, { price: cleanNumber(value, 1e6), offerKey: line.offer?.key ?? null });
    if (key === "actualPrice") updateItem(state, id, { actualPrice: cleanNumber(value, 1e6) });
    if (key === "substitute" && analogs[id]?.includes(value)) {
      updateItem(state, id, { substitute: value });
      if (!line.recipeQuantity) {
        updateItem(state, id, { omitted: true });
        updateItem(state, value, { omitted: false, extra: (state.items[value]?.extra || 0) + line.amount });
      }
      announce(line.name + " → " + products[value].name);
    }
    if (key === "stage") updateItem(state, id, { stage: value });
    if (key === "date") updateItem(state, id, { date: dateOnly(value) ? value : undefined });
    if (key === "quantity") updateItem(state, id, { extra: Number(value) * line.size - line.recipeQuantity, offerKey: line.offer?.key ?? null });
  } else {
    const row = state.custom.find(entry => entry.id === id);
    row[key] = ["bought","home"].includes(key) ? field.checked : ["quantity","price","actualPrice"].includes(key) ? cleanNumber(value) : value.trim();
  }
  updateCart(true);
}

function shoppingText(lines = purchaseLines(state)) {
  const total = totals(lines, state);
  return [
    "Новогодний стол 2027 · " + state.guests + " чел.",
    ...lines.map(line => {
      const qty = line.product ? (line.packs ? number.format(line.quantity) + " уп." + (line.offer?.size ? " × " + sizeText(line.size, line.product.unit) : "") : sizeText(line.quantity, line.product.unit)) : number.format(line.quantity) + " шт.";
      return `[${line.bought ? "✓" : " "}] ${line.name} — ${qty}${line.store ? " · " + line.store : ""}${line.stage || line.date ? " · " + purchaseDate(line) : ""} · ${line.total == null ? "цена неизвестна" : formatPrice(line.total)}${line.home ? " · есть дома" : ""}`;
    }),
    "Сумма по указанным ценам: " + formatPrice(total.sum) + (total.unknown ? " · Без цены: " + total.unknown : ""),
  ].join("\n");
}

function download(content, filename, type = "text/plain;charset=utf-8") {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
  announce("Список подготовлен к скачиванию.");
}

function downloadList() {
  download(shoppingText(), "novogodniy-spisok-2027.txt");
}

async function shareList(text = shoppingText()) {
  try {
    if (navigator.share) {
      await navigator.share({ title: "Новогодний список покупок", text });
      return;
    }
  } catch (error) {
    if (error.name === "AbortError") return;
  }
  try {
    await navigator.clipboard.writeText(text);
    announce("Список покупок скопирован.");
  } catch {
    download(text, "novogodniy-spisok-2027.txt");
  }
}

function initPlan() {
  byId("timeline").innerHTML = Object.entries(stages).map(([key, stage]) => `
    <li><time datetime="${stage.date}">${stage.day}<span>декабря</span></time>
    <div><h3>${stage.title}</h3><p>${stage.description}</p><a class="text-link" href="#smart" data-show-stage="${key}">Смотреть продукты</a></div></li>`).join("");
  byId("tasks").innerHTML = tasks.map((task, index) => `<label class="check-inline task"><input type="checkbox" data-task="${index}">${task}</label>`).join("");
  byId("tasks").addEventListener("change", ({ target }) => {
    const index = Number(target.dataset.task);
    state.tasks = target.checked ? [...new Set([...state.tasks, index])] : state.tasks.filter(entry => entry !== index);
    updateTaskStatus();
  });
  byId("comparison-rows").innerHTML = compareProducts.map((id, i) => {
    const product = products[id];
    const market = product.offers.find(offer => offer.kind === "market");
    const local = retailForTrip(product);
    const hint = [market?.range ? "Открытый прайс рынка: " + market.range + " ₽/кг" : "",
      local ? local.store + ": " + formatPrice(unitPrice(local)) + "/кг" : ""].filter(Boolean).join(" · ");
    return `<div class="compare-row">
    <h3>${product.name}</h3>${hint ? '<p class="muted price-hint">' + escape(hint) + '</p>' : ''}
    <div class="filter-grid">
    ${input("Вес, кг", "compare-" + i + "-0", state.compare[i][0], 500)}
    ${input("Рынок, ₽/кг", "compare-" + i + "-1", state.compare[i][1])}
    ${input("У дома, ₽/кг", "compare-" + i + "-2", state.compare[i][2])}
    </div></div>`;
  }).join("");
  byId("travel-fields").innerHTML = input("Дорога, ₽", "travel", state.travel) + input("Другие расходы, ₽", "waste", state.waste);
  const fishLabels = ["Вес тушки, кг", "Целая, ₽/кг", "Выход филе, %", "Нарезка, ₽/кг"];
  byId("fish-fields").innerHTML = fishLabels.map((label, index) => input(label, "fish-" + index, state.fish[index], index === 2 ? 100 : 1000000)).join("");
  byId("plan").addEventListener("input", ({ target }) => {
    if (!target.dataset.field) return;
    const [type, i, j] = target.dataset.field.split("-");
    const value = cleanNumber(target.value, Number(target.max));
    if (type === "compare") state.compare[i][j] = value;
    else if (type === "fish") state.fish[i] = value;
    else state[type] = value;
    updateCalculators();
  });
  updateTaskStatus();
  updateCalculators();
}

function retailForTrip(product) {
  return confirmedOffers(product).find(offer => quoteStatus(offer) === "published" && offer.loose && offer.size === 1 && !offer.condition);
}

function updateTaskStatus() {
  byId("task-count").textContent = state.tasks.length + " из " + tasks.length;
  byId("task-progress").max = tasks.length;
  byId("task-progress").value = state.tasks.length;
  for (const checkbox of byId("tasks").querySelectorAll("input")) checkbox.checked = state.tasks.includes(Number(checkbox.dataset.task));
  persist();
}

function updateCalculators() {
  const trip = tripEstimate(state);
  byId("comparison-result").innerHTML = trip.count ? `<strong>${trip.difference > 0 ? "Поездка дешевле на " + formatPrice(trip.difference) : trip.difference < 0 ? "Покупка у дома дешевле на " + formatPrice(-trip.difference) : "Расходы одинаковы"}</strong>
    <p>Рынок ${formatPrice(trip.market)} · У дома ${formatPrice(trip.local)} · Доп. расходы ${formatPrice(trip.extra)}</p><p>Учтено товаров: ${trip.count} из ${compareProducts.length}.</p>`
    : "<p>Заполните вес и обе цены хотя бы для одного товара.</p>";
  const fish = fishEstimate(state.fish);
  byId("fish-result").innerHTML = fish ? `<strong>${formatPrice(fish.filletPerKg)}/кг сырого филе</strong>
    <p>Выход ${sizeText(fish.yieldKg, "кг")} · Тушка ${formatPrice(fish.whole)}.</p>
    ${fish.sliced === null ? "<p>Укажите цену готовой нарезки для сравнения.</p>" : `<p>Столько же нарезки стоит ${formatPrice(fish.sliced)}. ${fish.difference > 0 ? "Тушка дешевле на " + formatPrice(fish.difference) : fish.difference < 0 ? "Нарезка дешевле на " + formatPrice(-fish.difference) : "Расходы одинаковы"}.</p>`}`
    : "<p>Укажите вес, цену за кг тушки и выход филе.</p>";
  persist();
}

function showAction(title, markup) {
  byId("action-heading").textContent = title;
  byId("action-body").innerHTML = markup;
  if (!byId("action-dialog").open) byId("action-dialog").showModal();
  return byId("action-body");
}

function openOfferOptions(id) {
  const line = purchaseLines(state).find(row => row.id === id);
  if (!line?.product) return;
  const best = offerFor(line.product, null, line.amount, state.cards);
  showAction(line.name, `<div class="action-toolbar">
    ${best ? `<button class="button" type="button" data-pick="${best.key}" data-product-id="${id}">Самый выгодный</button>` : ""}
    <button class="button button-light" type="button" data-pick="" data-product-id="${id}">Своя цена</button>
    </div><div class="offers">${line.product.offers.map(offer => offerMarkup(line.product, offer, line.amount)).join("")}</div>`);
}

function editRecipe(id) {
  const meal = effectiveMeals(state).find(item => item.id === id);
  if (byId("recipe-dialog").open) byId("recipe-dialog").close();
  const options = Object.values(products).sort((a,b) => a.name.localeCompare(b.name,"ru"))
    .map(item => [item.id, item.name + " · " + item.unit]);
  const row = (sku, quantity) => `<div class="recipe-edit-row">
    <label>Продукт<select name="ingredient">${option("", "Выбрать продукт", !sku)}${options.map(([key,label]) => option(key,label,key === sku)).join("")}</select></label>
    <label>Количество<input name="amount" type="number" step="any" min=".001" max="500" value="${escape(quantity)}"></label>
    <button class="icon-button recipe-del" type="button" aria-label="Убрать ингредиент">×</button></div>`;
  const body = showAction(meal ? "Изменить рецепт" : "Своё блюдо", `<form class="action-form">
    <label>Название<input name="title" maxlength="90" value="${escape(meal?.name)}" required></label>
    <p class="muted">Укажите количество для шести порций в единицах рядом с продуктом.</p>
    <div class="recipe-edit-rows">${meal ? Object.entries(meal.ingredients).map(([sku,n]) => row(sku,n)).join("") : row("", "")}</div>
    <p class="muted action-error" role="status"></p><div class="action-toolbar">
    <button type="button" class="button button-light append-ingredient">Добавить ингредиент</button>
    <button type="submit" class="button">Сохранить рецепт</button></div></form>`);
  const form = body.querySelector("form");
  form.addEventListener("click", event => {
    if (event.target.closest(".append-ingredient") && form.querySelectorAll(".recipe-edit-row").length < 40) {
      form.querySelector(".recipe-edit-rows").insertAdjacentHTML("beforeend", row("", ""));
      form.querySelector(".recipe-edit-row:last-child select").focus();
    }
    event.target.closest(".recipe-del")?.closest(".recipe-edit-row")?.remove();
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    const data = new FormData(form);
    const name = data.get("title").trim();
    const ingredients = Object.create(null);
    const amounts = data.getAll("amount");
    data.getAll("ingredient").forEach((sku,i) => {
      const number = cleanNumber(amounts[i],500);
      if (Object.hasOwn(products,sku) && number) ingredients[sku] = (ingredients[sku] || 0) + number;
    });
    if (!name || !Object.keys(ingredients).length) {
      form.querySelector(".action-error").textContent = "Укажите название и количество хотя бы одного ингредиента.";
      return;
    }
    state.recipes[meal?.id || "recipe-" + crypto.randomUUID()] = { name, ingredients };
    mealCategory = "all";
    byId("action-dialog").close();
    renderMeals();
    updateCart();
    announce("Рецепт сохранён.");
  });
}

function showRemoved() {
  const rows = [
    ...Object.entries(state.items).flatMap(([id,item]) => item.omitted || item.substitute ? [[id,products[id].name]] : []),
    ...state.custom.filter(item => item.omitted).map(item => [item.id,item.name]),
  ];
  showAction("Убранные и заменённые позиции", rows.length ? `<ul class="plain-rows">${rows.map(([id,name]) =>
    `<li><span>${escape(name)}</span><button class="button button-light" type="button" data-restore-item="${escape(id)}">Вернуть</button></li>`).join("")}</ul>`
    : '<p class="empty">Список пуст.</p>');
}

function adoptState(raw) {
  const latest = normalizeState(raw);
  const previousRecipes = JSON.stringify(state.recipes);
  Object.assign(state, latest);
  if (JSON.stringify(state.recipes) !== previousRecipes) renderMeals();
  else updateMeals();
  byId("budget-input").value = state.budget;
  for (const field of byId("plan").querySelectorAll("[data-field]")) {
    if (field === document.activeElement) continue;
    const [key,i,j] = field.dataset.field.split("-");
    field.value = (key === "compare" ? state.compare[i][j] : key === "fish" ? state.fish[i] : state[key]) ?? "";
  }
  updateTaskStatus();
  updateCalculators();
  updateCart();
  if (catalogReady && activeView === "smart") renderCatalog();
}

function loadExtras() {
  if (!extrasLoader) extrasLoader = import("./plan-ui.js").then(({ mountPlan }) => {
    extras = mountPlan({ state, escape, byId, option, formatPrice, sizeText, updateCart, announce,
      showAction, download, shareList, shoppingText, icon });
    extras.render(purchaseLines(state));
  }).catch(() => { announce("Не удалось открыть дополнительные инструменты. Попробуйте перезагрузить страницу."); extrasLoader = null; });
  else extras?.render(purchaseLines(state));
}

function loadFamily() {
  if (familyLoader) return;
  familyLoader = import("./family-ui.js").then(({ mountFamily }) => {
    family = mountFamily({ state, root:byId("family-panel"), escape, announce, adoptState });
    family.start();
  }).catch(() => { byId("family-panel").textContent = "Семейный раздел не загрузился. Перезагрузите страницу."; familyLoader = null; });
}

function protectViewer(event) {
  if (family?.canEdit !== false) return;
  const target = event.target;
  const editing = event.type === "click"
    ? target.closest("[data-select],[data-add-product],[data-pick],[data-restore-item],[data-trip-size],#optimizer-apply,[data-map-move],#barcode-add,[data-action=guests-more],[data-action=guests-less],[data-action=new-recipe],[data-action=edit-recipe],[data-action=reset-price],[data-action=remove],[data-action=reset-tasks]")
    : target.closest("#cart-list,#budget-input,#backup-file,#manual-form,#calendar-panel,#recipe-options,#check,#comparison-rows,#travel-fields,#fish-fields,#optimizer,#maps-panel");
  if (!editing) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (event.type !== "click") adoptState(state);
  announce("В семейном списке у вас доступ для просмотра.");
}
["click","change","submit","input"].forEach(type => document.addEventListener(type,protectViewer,true));

document.querySelectorAll("[data-icon]").forEach(node => { node.innerHTML = icon(node.dataset.icon); });
renderMeals();
initPlan();
byId("budget-input").value = state.budget;
byId("budget-input").addEventListener("change", ({ target }) => {
  state.budget = cleanNumber(target.value) ?? state.budget;
  target.value = state.budget;
  updateCart();
});
byId("cart-list").addEventListener("change", ({ target }) => { if (target.dataset.field) updateCartField(target); });
byId("manual-form").addEventListener("submit", event => {
  event.preventDefault();
  const form = event.currentTarget;
  const fields = new FormData(form);
  const name = fields.get("name").trim();
  if (!name) {
    form.elements.name.focus();
    announce("Введите название покупки.");
    return;
  }
  state.custom.push({
    id: "custom-" + crypto.randomUUID(), name, quantity: cleanNumber(fields.get("quantity")),
    price: cleanNumber(fields.get("price")), store: fields.get("store").trim(), stage: fields.get("stage"), bought: false,
  });
  form.reset();
  byId("manual-details").open = false;
  byId("manual-details").querySelector("summary").focus();
  updateCart();
  announce("Покупка добавлена.");
});
byId("recipe-dialog").addEventListener("close", () => { recipeId = ""; });
byId("recipe-options").addEventListener("change", ({ target }) => {
  if (!recipeId || !target.checkValidity()) return;
  const settings = { ...state.mealSettings[recipeId] };
  if (target.id === "recipe-servings") settings.servings = cleanNumber(target.value,250);
  if (target.id === "recipe-mode") settings.mode = target.value;
  state.mealSettings[recipeId] = settings;
  const id = target.id;
  renderRecipe();
  byId(id)?.focus();
  updateCart();
});
byId("shop-filter").addEventListener("change", () => updateCart());
byId("shop-stage").addEventListener("change", () => updateCart());
byId("shop-day").addEventListener("change", () => updateCart());
byId("shop-search").addEventListener("input", () => updateCart());
byId("backup-file").addEventListener("change", async ({ target }) => {
  const file = target.files[0];
  if (!file) return;
  target.value = "";
  try {
    if (file.size > 750000) throw new Error("Максимальный размер файла — 750 КБ.");
    const backup = parseBackup(await file.text(), file.name);
    const body = showAction("Восстановить из файла", `<p>${backup.full ? "JSON заменит текущее меню, покупки и настройки." : "Позиции из файла будут добавлены к текущим покупкам."}</p>
      <button class="button" type="button" id="confirm-restore">Восстановить</button>`);
    body.querySelector("#confirm-restore").onclick = () => {
      byId("action-dialog").close();
      adoptState(backup.full ? backup.state : { ...state, custom: [...state.custom, ...backup.state.custom] });
      announce("Список восстановлен.");
    };
  } catch (error) { announce(error instanceof SyntaxError ? "Файл JSON повреждён." : error.message); }
});

document.addEventListener("click", event => {
  const button = event.target.closest("[data-action],[data-category],[data-recipe],[data-select],[data-add-product],[data-show-stage],[data-trip-size],[data-pick],[data-restore-item]");
  if (!button) return;
  const data = button.dataset;
  if (data.category) {
    mealCategory = data.category;
    renderMeals();
    byId("meal-filters").querySelector('[data-category="' + mealCategory + '"]').focus({ preventScroll: true });
  }
  if (data.recipe) {
    recipeId = data.recipe;
    renderRecipe();
    byId("recipe-dialog").showModal();
  }
  if (data.select) changeMeal(data.select);
  if (data.addProduct) {
    const product = products[data.addProduct];
    selectOffer(state, product.id, product.offers.find(offer => offer.key === data.offer), true);
    updateCart();
    announce(product.name + " · в корзине.");
  }
  if (data.pick !== undefined) {
    const product = products[data.productId];
    selectOffer(state, product.id, product.offers.find(offer => offer.key === data.pick), false);
    if (!data.pick) openCart.add(product.id);
    byId("action-dialog").close();
    updateCart();
  }
  if (data.restoreItem) {
    if (Object.hasOwn(products,data.restoreItem)) updateItem(state,data.restoreItem,{ omitted:false, substitute:undefined });
    else {
      const row = state.custom.find(item => item.id === data.restoreItem);
      if (row) row.omitted = false;
    }
    updateCart();
    showRemoved();
  }
  if (data.showStage) {
    if (!catalogReady) initCatalog();
    byId("catalog-stage").value = data.showStage;
    byId("catalog-category").value = "";
    byId("catalog-store").value = "";
    byId("catalog-verified").checked = false;
    byId("catalog-search").value = "";
    renderCatalog();
  }
  if (data.tripSize) {
    [5, 3, 3, 5].forEach((quantity, i) => {
      state.compare[i][0] = quantity * Number(data.tripSize);
      byId("comparison-rows").querySelector('[data-field="compare-' + i + '-0"]').value = state.compare[i][0];
    });
    updateCalculators();
  }
  switch (data.action) {
    case "jump-menu": {
      const picker = byId("meal-picker");
      picker.focus({ preventScroll: true });
      picker.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      break;
    }
    case "guests-more":
    case "guests-less":
      state.guests = Math.max(1, Math.min(250, state.guests + (data.action === "guests-more" ? 1 : -1)));
      updateMeals();
      updateCart();
      break;
    case "close-recipe":
      byId("recipe-dialog").close();
      break;
    case "close-action":
      byId("action-dialog").close();
      break;
    case "new-recipe":
      editRecipe();
      break;
    case "edit-recipe":
      editRecipe(recipeId);
      break;
    case "offer-choices":
      openOfferOptions(button.closest("[data-cart-id]").dataset.cartId);
      break;
    case "shopping-mode":
      shoppingMode = !shoppingMode;
      button.setAttribute("aria-pressed",shoppingMode);
      byId("shopping-controls").hidden = !shoppingMode;
      byId("cart-list").classList.toggle("shopping-mode",shoppingMode);
      updateCart();
      break;
    case "show-removed":
      showRemoved();
      break;
    case "share":
      shareList();
      break;
    case "export":
      downloadList();
      break;
    case "export-json":
      download(asBackup(state),"novogodniy-stol-2027.json","application/json");
      break;
    case "export-csv":
      download(asCsv(purchaseLines(state)),"pokupki-2027.csv","text/csv;charset=utf-8");
      break;
    case "share-menu":
      shareList("Новогодний стол · " + state.guests + " чел.\n" + effectiveMeals(state).filter(meal => state.selected.includes(meal.id))
        .map(meal => meal.name + " · " + (state.mealSettings[meal.id]?.servings ?? state.guests) + " порц.").join("\n"));
      break;
    case "show-sources":
      event.preventDefault();
      location.hash = "sources";
      break;
    case "show-budget": {
      event.preventDefault();
      const card = byId("cart-budget");
      card.focus({ preventScroll: true });
      card.scrollIntoView({ block: "start" });
      break;
    }
    case "fill-retail":
      compareProducts.forEach((id, i) => {
        const price = unitPrice(retailForTrip(products[id]));
        if (price == null) return;
        state.compare[i][2] = price;
        byId("comparison-rows").querySelector('[data-field="compare-' + i + '-2"]').value = price;
      });
      updateCalculators();
      announce("Добавлены цены из розничных каталогов.");
      break;
    case "reset-tasks":
      state.tasks = [];
      updateTaskStatus();
      break;
    case "reset-price": {
      const id = button.closest("[data-cart-id]").dataset.cartId;
      updateItem(state, id, { price: undefined });
      updateCart();
      byId("cart-list").querySelector('[data-cart-id="' + id + '"] [data-field="price"]')?.focus({ preventScroll: true });
      break;
    }
    case "remove": {
      const id = button.closest("[data-cart-id]").dataset.cartId;
      if (Object.hasOwn(products,id)) updateItem(state, id, { omitted: true, bought: false });
      else state.custom.find(row => row.id === id).omitted = true;
      openCart.delete(id);
      updateCart();
      announce("Покупка убрана из корзины.");
      break;
    }
  }
});

window.addEventListener("hashchange", route);
try {
  if (JSON.parse(localStorage.getItem("ny27-family-v1"))?.active) loadFamily();
} catch { /* An unreadable preference should not prevent opening the local list. */ }
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  const install = () => navigator.serviceWorker.register("./sw.js").catch(() => {});
  window.addEventListener("load", () => {
    if ("requestIdleCallback" in window) requestIdleCallback(install,{timeout:1600});
    else setTimeout(install,350);
  },{once:true});
}
route();
updateCart();
