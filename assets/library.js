import { products as researched, stages } from "./data.js";

export const units = ["кг", "л", "шт.", "уп."];
export const owns = (object, key) => Object.hasOwn(object, key);
export const isObject = value => Boolean(value && typeof value === "object" && !Array.isArray(value));
export const trimText = (value, limit) => typeof value === "string" ? value.trim().slice(0, limit) : "";
export const isoDay = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
export const uuid = value => typeof value === "string" && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value);
export const entityId = (value, prefix) => typeof value === "string" && value.startsWith(prefix + "-") && uuid(value.slice(prefix.length + 1));
export const numberOrNull = (value, max = 1000000) => {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 && number <= max ? number : null;
};

export function safeLink(value) {
  if (typeof value !== "string" || value.length > 2000) return "";
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.username || url.password) return "";
    const host = url.hostname.toLowerCase().replace(/\.$/,"");
    if (!host.includes(".") || host.includes(":") || /^[\d.]+$/.test(host) ||
        /(?:^|\.)(?:localhost|local|internal|test|invalid)$/.test(host)) return "";
    return url.href;
  } catch {
    return "";
  }
}

export function photoRef(value) {
  if (!isObject(value) || !uuid(value.id) || !(value.scope === "personal" || uuid(value.scope))) return null;
  return { id:value.id, scope:value.scope };
}

export function catalogProducts(state) {
  const all = { ...researched };
  const stores = state.stores || {};
  const offers = new Map();
  for (const entry of Object.entries(state.userOffers || {})) {
    const id = entry[1].product;
    if (!offers.has(id)) offers.set(id,[]);
    offers.get(id).push(entry);
  }
  for (const [id, patch] of Object.entries(state.catalog || {})) {
    if (!owns(researched,id) && !entityId(id,"product")) continue;
    all[id] = { id, stage:"early", offers:[], ...researched[id], ...patch };
  }
  for (const [id, entries] of offers) {
    if (!owns(all,id)) continue;
    const userOffers = entries.filter(([,offer]) => !offer.deleted && (!offer.storeId || stores[offer.storeId] && !stores[offer.storeId].deleted))
      .map(([key,offer]) => ({
        ...offer, key, kind:"user", sourceType:"family", availability:"unknown",
        store:offer.storeId ? stores[offer.storeId].name : offer.store, region:"Семейная запись",
      }));
    all[id] = { ...all[id], offers:[...all[id].offers,...userOffers] };
  }
  return all;
}

export function productReferenced(state, id, catalog, recipes) {
  return Boolean(catalog[id]?.offers.length || owns(state.items,id) ||
    [...Object.values(state.recipes), ...Object.values(state.menuRecipes)].some(recipe => owns(recipe.ingredients || {},id)) ||
    recipes.some(recipe => owns(recipe.ingredients,id)) ||
    Object.values(state.userOffers).some(offer => offer.product === id));
}

export function normalizeLibrary(state, raw) {
  const entries = (value, limit) => Object.entries(isObject(value) ? value : {}).slice(0,limit);
  state.stores = Object.fromEntries(entries(raw.stores,120).flatMap(([id,store]) => {
    const name = trimText(store?.name,80);
    if (!entityId(id,"store") || !name) return [];
    return [[id,{ name, deleted:store.deleted === true }]];
  }));
  state.catalog = Object.fromEntries(entries(raw.catalog,350).flatMap(([id,row]) => {
    if ((!owns(researched,id) && !entityId(id,"product")) || !isObject(row)) return [];
    const base = researched[id];
    const name = trimText(row.name,90) || base?.name;
    if (!name) return [];
    return [[id,{
      name, description:trimText(row.description,600), note:trimText(row.note,400),
      category:trimText(row.category,65) || base?.category || "Свои продукты",
      unit:units.includes(row.unit) ? row.unit : base?.unit || "шт.",
      stage:owns(stages,row.stage) ? row.stage : base?.stage || "early",
      packSize:numberOrNull(row.packSize,10000) || null, photo:photoRef(row.photo), deleted:row.deleted === true,
    }]];
  }));
  state.userOffers = Object.fromEntries(entries(raw.userOffers,600).flatMap(([id,offer]) => {
    if (!entityId(id,"offer") || !isObject(offer) || !(owns(researched,offer.product) || owns(state.catalog,offer.product))) return [];
    const storeId = owns(state.stores,offer.storeId) ? offer.storeId : "";
    const store = trimText(offer.store,80);
    const title = trimText(offer.title,130);
    const size = numberOrNull(offer.size,10000);
    if ((!storeId && !store) || !title || !size) return [];
    return [[id,{
      product:offer.product, title, store, storeId, url:safeLink(offer.url), photo:photoRef(offer.photo), size,
      price:numberOrNull(offer.price), condition:trimText(offer.condition,200), note:trimText(offer.note,400),
      checkedAt:isoDay(offer.checkedAt) ? offer.checkedAt : "", validTo:isoDay(offer.validTo) ? offer.validTo : "",
      minQuantity:numberOrNull(offer.minQuantity,10000) || null, loose:offer.loose === true, deleted:offer.deleted === true,
    }]];
  }));
}

export function normalizeLineMetadata(row) {
  const next = {};
  if (owns(row,"name")) next.name = trimText(row.name,100);
  if (owns(row,"note")) next.note = trimText(row.note,400);
  if (owns(row,"url")) next.url = safeLink(row.url);
  if (owns(row,"photo")) next.photo = photoRef(row.photo);
  if (owns(row,"excluded")) next.excluded = row.excluded === true;
  if (owns(row,"packSize")) next.packSize = numberOrNull(row.packSize,10000) || null;
  if (owns(row,"packCount")) next.packCount = numberOrNull(row.packCount,10000) || null;
  if (owns(row,"amountOverride")) next.amountOverride = numberOrNull(row.amountOverride,10000);
  if (owns(row,"store")) next.store = trimText(row.store,80);
  if (owns(row,"unit") && units.includes(row.unit)) next.unit = row.unit;
  return next;
}
