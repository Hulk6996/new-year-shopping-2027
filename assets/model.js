import { compareProducts, meals, stages, tasks } from "./data.js";
import { catalogProducts } from "./library.js";

export const storageKey = "ny27plannerV4";
export const cleanNumber = (value, limit = 1e7) => {
  if (value === "" || value == null || !Number.isFinite(Number(value))) return null;
  return Math.min(limit, Math.max(0, Number(value)));
};
const round = value => Math.round(value * 10000) / 10000;

export function emptyState() {
  return {
    guests: 6, budget: 12000, selected: [], items: {}, custom: [], tasks: [],
    compare: [[5, null, null], [3, null, null], [3, null, null], [5, null, null]],
    travel: null, waste: null, fish: [null, null, 60, null],
    recipes: {}, mealSettings: {}, cards: [], preferred: [], logistics: {}, comments: [],
    calendar: {}, routeOrder: [], transport: "auto", area: "", scenario: "cost",
    catalog: {}, userOffers: {}, stores: {}, menuRecipes: {}, cartGroups:{}, groupItems:{},
  };
}

export function readState(storage) {
  const state = emptyState();
  try {
    const current = storage.getItem(storageKey) || storage.getItem("ny27plannerV3");
    if (current) {
      const stored = JSON.parse(current);
      return { ...state, ...stored };
    }
    const legacy = JSON.parse(storage.getItem("ny27menuV2") || "null");
    if (!legacy) return state;
    state.guests = Math.max(1, Math.min(250, Math.round(cleanNumber(legacy.guests) ?? 6)));
    state.budget = cleanNumber(legacy.budget) ?? state.budget;
    state.tasks = [...new Set((legacy.done ?? []).filter(i => Number.isInteger(i) && tasks[i]))];
    state.custom = (legacy.cart ?? []).map((row, i) => ({
      id: "legacy-" + i, name: String(row.name || "Покупка"), quantity: cleanNumber(row.qty) ?? 1,
      price: cleanNumber(row.price), store: String(row.store || ""),
      stage: row.store === "Food City" ? "market" : "", bought: Boolean(row.done),
    }));
    if (Array.isArray(legacy.compare) && legacy.compare.length === compareProducts.length) {
      state.compare = legacy.compare.map(row => row.map(n => cleanNumber(n)));
    }
    if (Array.isArray(legacy.fish) && legacy.fish.length === 4) state.fish = legacy.fish.map(n => cleanNumber(n));
    state.travel = cleanNumber(legacy.travel);
    state.waste = cleanNumber(legacy.waste);
  } catch {
    // The planner remains usable when storage is disabled or unreadable.
  }
  return state;
}

export const publicOffer = offer => Boolean(offer?.kind === "published" && Number.isFinite(offer.price));
export const unitPrice = offer => offer?.price != null && (offer.weight || offer.size) > 0 ? offer.price / (offer.weight || offer.size) : null;
export const currentDay = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Moscow" });

export function quoteStatus(offer, day = currentDay()) {
  if (!publicOffer(offer) && offer?.kind !== "user") return offer?.kind || "unavailable";
  if (offer.availability === "out") return "unavailable";
  if (offer.validFrom && day < offer.validFrom) return "future";
  if (offer.validTo && day > offer.validTo) return "archive";
  if (!offer.validTo && offer.checkedAt && Date.parse(day) - Date.parse(offer.checkedAt) > 14 * 86400000) return "stale";
  return offer.kind;
}

export function confirmedOffers(product, offers = product.offers) {
  return offers.filter(publicOffer).sort((a, b) => (unitPrice(a) ?? Infinity) - (unitPrice(b) ?? Infinity));
}

export function purchaseQuantity(product, offer, amount) {
  const size = offer?.size || 1;
  const packs = offer?.size ? !offer.loose : !["кг", "л"].includes(product.unit);
  return packs ? Math.ceil(round(amount / size)) : round(amount / size);
}

export function quoteFor(product, offer, amount, cards = []) {
  const status = quoteStatus(offer);
  if (!offer?.size || !["published","user"].includes(status)) return null;
  const quantity = purchaseQuantity(product, offer, amount);
  const eligible = (!offer.card || cards.includes(offer.store)) && (!offer.minQuantity || quantity >= offer.minQuantity);
  const knownCondition = status === "user" || !offer.condition || offer.card || offer.minQuantity;
  const price = eligible && knownCondition ? offer.price : offer.regularPrice ?? null;
  if (price == null) return null;
  return { offer, price, quantity, total: round(quantity * price), remains: Math.max(0, round(quantity * offer.size - amount)) };
}

export function offerFor(product, item, amount, cards = []) {
  if (item?.offerKey !== undefined) return product.offers.find(offer => offer.key === item.offerKey);
  return product.offers.filter(offer => offer.kind !== "user" || !offer.condition || offer.minQuantity)
    .map(offer => quoteFor(product, offer, amount, cards)).filter(Boolean)
    .sort((a, b) => Number(a.offer.kind === "user") - Number(b.offer.kind === "user") ||
      a.total - b.total || a.remains - b.remains)[0]?.offer;
}

export function effectiveMeals(state, includeDeleted = false) {
  const known = meals.map(meal => ({ ...meal, ...state.recipes?.[meal.id] }));
  const custom = Object.entries(state.recipes || {}).filter(([id]) => !meals.some(meal => meal.id === id))
    .map(([id, recipe]) => ({ id, category: "other", ...recipe }));
  return [...known, ...custom].filter(meal => includeDeleted || !meal.deleted);
}

export function mealIngredients(state, meal, scope = "menu") {
  return scope === "menu" ? state.menuRecipes?.[meal.id]?.ingredients ?? meal.ingredients : meal.ingredients;
}

export function mealQuantities(state, meal, scope = "menu") {
  const settings = state.mealSettings?.[meal.id];
  const servings = settings?.servings ?? state.guests;
  if (settings?.mode === "ready" && meal.ready) return { [meal.ready]: servings * .17 };
  return Object.fromEntries(Object.entries(mealIngredients(state,meal,scope))
    .filter(([,amount]) => amount > 0).map(([id, amount]) => [id, round(amount * servings / 6)]));
}

export function ingredientDetails(state, catalog = catalogProducts(state)) {
  const groups = new Map();
  for (const meal of effectiveMeals(state)) {
    if (!state.selected.includes(meal.id)) continue;
    for (const [sku, quantity] of Object.entries(mealQuantities(state, meal))) {
      if (!catalog[sku]) continue;
      const substitute = state.items[sku]?.substitute;
      const id = Object.hasOwn(catalog,substitute) && catalog[substitute].unit === catalog[sku].unit ? substitute : sku;
      if (!groups.has(id)) groups.set(id,[]);
      groups.get(id).push({ mealId:meal.id, name:meal.name, quantity, sku, ready:state.mealSettings[meal.id]?.mode === "ready" && meal.ready === sku });
    }
  }
  for (const [groupId, group] of Object.entries(state.cartGroups || {})) {
    if (group.deleted) continue;
    for (const [sku, quantity] of Object.entries(state.groupItems[groupId] || {})) {
      if (!catalog[sku] || !quantity) continue;
      const substitute = state.items[sku]?.substitute;
      const id = Object.hasOwn(catalog,substitute) && catalog[substitute].unit === catalog[sku].unit ? substitute : sku;
      if (!groups.has(id)) groups.set(id,[]);
      groups.get(id).push({ groupId, name:group.name, quantity, sku });
    }
  }
  return groups;
}

export function necessaryQuantities(state) {
  return Object.fromEntries([...ingredientDetails(state)].map(([id, rows]) => [id, round(rows.reduce((sum,row) => sum + row.quantity,0))]));
}

export function purchaseLines(state) {
  const catalog = catalogProducts(state);
  const needed = ingredientDetails(state,catalog);
  const known = Object.values(catalog).flatMap(product => {
    const item = state.items[product.id];
    const contributions = needed.get(product.id) || [];
    const recipeQuantity = round(contributions.reduce((sum,row) => sum + row.quantity,0));
    const automatic = Math.max(0, round(recipeQuantity + (item?.extra || 0)));
    const amount = item?.amountOverride ?? automatic;
    if (!amount || item?.omitted) return [];
    const offer = offerFor(product, item, amount, state.cards);
    const size = item?.packSize || offer?.size || product.packSize || 1;
    const packs = Boolean(item?.packSize || item?.packCount != null || (offer ? !offer.loose : product.packSize || !["кг", "л"].includes(product.unit)));
    const quantity = item?.packCount ?? (packs ? Math.ceil(round(amount / size)) : round(amount / size));
    const compatible = (!item?.store || item.store === offer?.store) && (!item?.packSize || item.packSize === offer?.size);
    const price = item?.price !== undefined ? item.price : offer && compatible
      ? quoteFor(product, offer, quantity * size, state.cards)?.price ?? null : null;
    return [{
      id: product.id, name: item?.name || product.name, stage: item?.stage ?? product.stage, product, offer,
      date: item?.date || "",
      store: item?.store ?? offer?.store ?? "", price, quantity, packs, size,
      amount, recipeQuantity, bought: Boolean(item?.bought), home: Boolean(item?.home),
      actualPrice: item?.actualPrice ?? null, excluded:Boolean(item?.excluded),
      contributions, extra:item?.extra || 0, overridden:item?.amountOverride != null || item?.packCount != null,
      url:item?.url ?? (compatible ? offer?.url : "") ?? "", photo:item && Object.hasOwn(item,"photo") ? item.photo : offer?.photo || product.photo,
      note:item?.note || "",
    }];
  });
  return [...known, ...state.custom.filter(line => !line.omitted)].map(line => ({
    ...line,
    total: line.home || line.excluded ? 0 : line.price == null ? null : Math.round(100 * line.quantity * line.price) / 100,
    actual: line.home || line.excluded || line.actualPrice == null ? null : Math.round(100 * line.quantity * line.actualPrice) / 100,
  }));
}

export function updateItem(state, id, updates) {
  const item = state.items[id] ?? {};
  Object.assign(item, updates);
  state.items[id] = item;
}

export function selectOffer(state, id, offer, add) {
  const amount = purchaseLines(state).find(line => line.id === id);
  const item = state.items[id];
  const added = add ? offer?.size || 1 : 0;
  const extra = (item?.extra || 0) + (item?.amountOverride != null ? 0 : added);
  updateItem(state, id, {
    offerKey: offer?.key ?? null, price: undefined, store:undefined, packSize:undefined, packCount:undefined, extra, omitted: false, excluded:false,
    amountOverride:item?.amountOverride != null ? item.amountOverride + added : undefined,
    bought: add ? false : item?.bought, stage: add && offer?.stage ? offer.stage : item?.stage,
  });
  if (!add && amount && !amount.recipeQuantity && !extra) updateItem(state, id, { extra: amount.amount });
}

export function totals(lines, state) {
  const sum = Math.round(lines.reduce((acc, line) => acc + (line.total ?? 0), 0) * 100) / 100;
  const unknown = lines.filter(line => line.total === null).length;
  const actual = Math.round(lines.reduce((acc, line) => acc + (line.actual ?? 0), 0) * 100) / 100;
  const saving = Math.round(lines.reduce((acc, line) => acc + (line.actual != null && line.total != null ? line.total - line.actual : 0), 0) * 100) / 100;
  return { sum, unknown, actual, saving, perPerson: sum / state.guests, remaining: state.budget - sum };
}

export function groupExpenses(lines, field) {
  const groups = new Map();
  for (const line of lines) {
    const label = field === "stage" ? purchaseDate(line) : line.store || "Магазин не выбран";
    const group = groups.get(label) ?? { amount: 0, unpriced: 0 };
    group.amount += line.total ?? 0;
    group.unpriced += Number(line.total === null);
    groups.set(label, group);
  }
  return [...groups];
}

export function purchaseDate(line) {
  return line.date ? line.date.split("-").reverse().join(".") : stages[line.stage]?.dates || "Дата не выбрана";
}

export function tripEstimate(state) {
  const rows = state.compare.filter(([kg, market, local]) => kg > 0 && market != null && local != null);
  const extra = (state.travel ?? 0) + (state.waste ?? 0);
  const market = rows.reduce((sum, [kg, cost]) => sum + kg * cost, 0);
  const local = rows.reduce((sum, [kg, , cost]) => sum + kg * cost, 0);
  const difference = Math.round((local - market - extra) * 100) / 100;
  return { count: rows.length, extra, market, local, difference };
}

export function fishEstimate([weight, unitCost, percentage, readyCost]) {
  if (!(weight > 0 && percentage > 0 && percentage <= 100) || unitCost === null) return null;
  const yieldKg = round(weight * percentage / 100);
  if (!yieldKg) return null;
  const whole = weight * unitCost;
  const sliced = readyCost === null ? null : readyCost * yieldKg;
  return { yieldKg, whole, filletPerKg: whole / yieldKg, sliced, difference: sliced === null ? null : sliced - whole };
}
