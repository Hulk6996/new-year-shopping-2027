import { compareProducts, meals, products, stages, tasks } from "./data.js";

export const storageKey = "ny27plannerV3";
export const cleanNumber = (value, limit = 1e7) => {
  if (value === "" || value == null || !Number.isFinite(Number(value))) return null;
  return Math.min(limit, Math.max(0, Number(value)));
};
const round = value => Math.round(value * 10000) / 10000;

function emptyState() {
  return {
    guests: 6, budget: 12000, selected: [], items: {}, custom: [], tasks: [],
    compare: [[5, null, null], [3, null, null], [3, null, null], [5, null, null]],
    travel: null, waste: null, fish: [null, null, 60, null],
  };
}

export function readState(storage) {
  const state = emptyState();
  try {
    const current = storage.getItem(storageKey);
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

export const publicOffer = offer => offer && offer.kind === "published" && offer.price !== null;
export const unitPrice = offer => offer?.price != null && offer.size > 0 ? offer.price / offer.size : null;

export function confirmedOffers(product, offers = product.offers) {
  return offers.filter(publicOffer).sort((a, b) => (unitPrice(a) ?? Infinity) - (unitPrice(b) ?? Infinity));
}

function purchaseQuantity(product, offer, amount) {
  const size = offer?.size || 1;
  const packs = offer?.size ? !offer.loose : !["кг", "л"].includes(product.unit);
  return packs ? Math.ceil(round(amount / size)) : round(amount / size);
}

export function offerFor(product, item, amount) {
  if (item?.offerKey !== undefined) return product.offers.find(offer => offer.key === item.offerKey);
  return confirmedOffers(product)
    .filter(offer => offer.size > 0 && !offer.condition)
    .sort((a, b) => purchaseQuantity(product, a, amount) * a.price - purchaseQuantity(product, b, amount) * b.price)[0];
}

export function necessaryQuantities(state) {
  const amounts = {};
  for (const meal of meals) {
    if (!state.selected.includes(meal.id)) continue;
    for (const [id, quantity] of Object.entries(meal.ingredients)) {
      amounts[id] = (amounts[id] || 0) + quantity * state.guests / 6;
    }
  }
  return amounts;
}

export function purchaseLines(state) {
  const needed = necessaryQuantities(state);
  const known = Object.values(products).flatMap(product => {
    const item = state.items[product.id];
    const recipeQuantity = round(needed[product.id] || 0);
    const amount = Math.max(0, round(recipeQuantity + (item?.extra || 0)));
    if (!amount || item?.omitted) return [];
    const offer = offerFor(product, item, amount);
    const size = offer?.size || 1;
    const packs = offer?.size ? !offer.loose : !["кг", "л"].includes(product.unit);
    const quantity = purchaseQuantity(product, offer, amount);
    const price = item?.price !== undefined ? item.price : publicOffer(offer) && offer.size ? offer.price : null;
    return [{
      id: product.id, name: product.name, stage: item?.stage ?? product.stage, product, offer,
      store: offer?.store || "", price, quantity, packs, size,
      amount, recipeQuantity, bought: Boolean(item?.bought),
    }];
  });
  return [...known, ...state.custom].map(line => ({
    ...line, total: line.price === null ? null : Math.round(100 * line.quantity * line.price) / 100,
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
  const extra = (item?.extra || 0) + (add ? offer?.size || 1 : 0);
  updateItem(state, id, {
    offerKey: offer?.key ?? null, price: undefined, extra, omitted: false,
    bought: add ? false : item?.bought, stage: add && offer?.stage ? offer.stage : item?.stage,
  });
  if (!add && amount && !amount.recipeQuantity && !extra) updateItem(state, id, { extra: amount.amount });
}

export function totals(lines, state) {
  const sum = Math.round(lines.reduce((acc, line) => acc + (line.total ?? 0), 0) * 100) / 100;
  const unknown = lines.filter(line => line.price === null).length;
  return { sum, unknown, perPerson: sum / state.guests, remaining: state.budget - sum };
}

export function groupExpenses(lines, field) {
  const groups = new Map();
  for (const line of lines) {
    const label = field === "stage" ? stages[line.stage]?.dates || "Дата не выбрана" : line.store || "Магазин не выбран";
    const group = groups.get(label) ?? { amount: 0, unpriced: 0 };
    group.amount += line.total ?? 0;
    group.unpriced += Number(line.total === null);
    groups.set(label, group);
  }
  return [...groups];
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
