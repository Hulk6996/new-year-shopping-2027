import { meals, stages, tasks } from "./data.js";
import { cleanNumber, emptyState } from "./model.js";
import { calendarEvents, scenarioLabels } from "./planner.js";
import { catalogProducts, entityId, isoDay, normalizeLibrary, normalizeLineMetadata, numberOrNull, photoRef } from "./library.js";

const own = (map, key) => Object.hasOwn(map, key);
const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const take = (value, limit) => typeof value === "string" ? value.trim().slice(0, limit) : "";
const positive = (value, max) => cleanNumber(value, max) || null;
export const dateOnly = isoDay;
const recipeId = id => meals.some(meal => meal.id === id) || entityId(id,"recipe");

export function normalizeState(raw) {
  if (!record(raw)) throw new TypeError("Файл должен содержать объект планировщика.");
  const clean = emptyState();
  normalizeLibrary(clean,raw);
  const products = catalogProducts(clean);
  const catalogStores = new Set([...Object.values(products).flatMap(product => product.offers.map(offer => offer.store)),
    ...Object.values(clean.stores).filter(store => !store.deleted).map(store => store.name)]);
  const ingredientsOf = values => Object.fromEntries(Object.entries(record(values) ? values : {}).flatMap(([sku, qty]) => {
    const amount = numberOrNull(qty,10000);
    return own(products,sku) && amount != null ? [[sku,amount]] : [];
  }));
  clean.guests = Math.max(1, Math.round(positive(raw.guests, 250) ?? clean.guests));
  clean.budget = cleanNumber(raw.budget) ?? clean.budget;
  clean.recipes = Object.fromEntries(Object.entries(record(raw.recipes) ? raw.recipes : {}).slice(0, 120).flatMap(([id, recipe]) => {
    if (!recipeId(id) || !record(recipe)) return [];
    const seed = meals.find(meal=>meal.id === id);
    const ingredients = ingredientsOf(recipe.ingredients ?? seed?.ingredients);
    const name = take(recipe.name,90) || seed?.name;
    if (!name) return [];
    const next = { name,ingredients,category:take(recipe.category,65) || seed?.category || "other",
      description:take(recipe.description,600),deleted:recipe.deleted === true };
    if (own(recipe,"photo")) next.photo = photoRef(recipe.photo);
    if (meals.some(meal=>meal.id === recipe.seedImage)) next.seedImage = recipe.seedImage;
    return [[id,next]];
  }));
  const mealExists = id => meals.some(meal => meal.id === id) || own(clean.recipes, id);
  clean.menuRecipes = Object.fromEntries(Object.entries(record(raw.menuRecipes) ? raw.menuRecipes : {}).slice(0,140)
    .filter(([id,value])=>mealExists(id) && record(value)).map(([id,value])=>[id,{ingredients:ingredientsOf(value.ingredients)}]));
  clean.cartGroups = Object.fromEntries(Object.entries(record(raw.cartGroups) ? raw.cartGroups : {}).slice(0,80).flatMap(([id,group])=>{
    const name = take(group?.name,80);
    return entityId(id,"group") && name ? [[id,{name,deleted:group.deleted === true}]] : [];
  }));
  clean.groupItems = Object.fromEntries(Object.entries(record(raw.groupItems) ? raw.groupItems : {}).filter(([id])=>own(clean.cartGroups,id))
    .map(([id,value])=>[id,ingredientsOf(value)]));
  clean.selected = Array.isArray(raw.selected) ? [...new Set(raw.selected.filter(mealExists))] : [];
  clean.mealSettings = Object.fromEntries(Object.entries(record(raw.mealSettings) ? raw.mealSettings : {}).flatMap(([id, item]) =>
    mealExists(id) && record(item) ? [[id, {
      servings: positive(item.servings, 250) == null ? null : Math.max(1, Math.round(positive(item.servings, 250))),
      mode: item.mode === "ready" && meals.some(meal => meal.id === id && meal.ready) ? "ready" : "cook",
    }]] : []));
  clean.items = Object.fromEntries(Object.entries(record(raw.items) ? raw.items : {}).flatMap(([id, item]) => {
    if (!own(products,id) || !record(item)) return [];
    const next = normalizeLineMetadata(item);
    if (item.extra != null && Number.isFinite(Number(item.extra))) next.extra = Math.max(-10000, Math.min(10000, Number(item.extra)));
    if (item.offerKey === null || products[id].offers.some(offer => offer.key === item.offerKey)) next.offerKey = item.offerKey;
    if (item.price !== undefined) next.price = cleanNumber(item.price, 1e6);
    if (item.actualPrice !== undefined) next.actualPrice = cleanNumber(item.actualPrice, 1e6);
    if (item.stage === "" || own(stages, item.stage)) next.stage = item.stage;
    if (dateOnly(item.date)) next.date = item.date;
    for (const flag of ["bought","omitted","home"]) if (item[flag] !== undefined) next[flag] = item[flag] === true;
    if (id !== item.substitute && own(products,item.substitute) && products[id].unit === products[item.substitute].unit) next.substitute = item.substitute;
    return [[id,next]];
  }));
  const used = new Set();
  clean.custom = (Array.isArray(raw.custom) ? raw.custom : []).slice(0, 500).flatMap(row => {
    if (!record(row)) return [];
    const name = take(row.name, 100);
    const quantity = positive(row.quantity, 10000);
    if (!name || !quantity) return [];
    const candidate = take(row.id, 80);
    const id = /^(legacy-\d+|custom-[\da-f-]{36})$/i.test(candidate) && !used.has(candidate) ? candidate : "custom-" + crypto.randomUUID();
    used.add(id);
    return [{ ...normalizeLineMetadata(row), id, name, quantity, store: take(row.store, 80), stage: own(stages,row.stage) ? row.stage : "", date: dateOnly(row.date) ? row.date : "",
      price: cleanNumber(row.price, 1e6), actualPrice: cleanNumber(row.actualPrice, 1e6), home: row.home === true,
      bought: row.bought === true, omitted: row.omitted === true }];
  });
  clean.tasks = Array.isArray(raw.tasks) ? [...new Set(raw.tasks.filter(i => Number.isInteger(i) && Boolean(tasks[i])))] : [];
  clean.compare = clean.compare.map((row, i) => row.map((field, j) => cleanNumber(raw.compare?.[i]?.[j]) ?? (j === 0 ? field : null)));
  clean.fish = clean.fish.map((field, i) => cleanNumber(raw.fish?.[i], i === 2 ? 100 : 1e6) ?? field);
  clean.travel = cleanNumber(raw.travel);
  clean.waste = cleanNumber(raw.waste);
  for (const key of ["cards","preferred"]) clean[key] = Array.isArray(raw[key]) ? [...new Set(raw[key].filter(store => catalogStores.has(store)))] : [];
  clean.scenario = own(scenarioLabels, raw.scenario) ? raw.scenario : "cost";
  clean.transport = ["auto","mt","pd"].includes(raw.transport) ? raw.transport : "auto";
  clean.area = take(raw.area, 100);
  clean.routeOrder = Array.isArray(raw.routeOrder) ? [...new Set(raw.routeOrder.slice(0,30).map(s => take(s,80)).filter(Boolean))] : [];
  clean.logistics = Object.fromEntries(Object.entries(record(raw.logistics) ? raw.logistics : {}).slice(0,50).flatMap(([name, item]) =>
    record(item) && take(name,80) ? [[take(name,80), { address: take(item.address,180), hours: take(item.hours,80),
      minutes: cleanNumber(item.minutes,1440), distance: cleanNumber(item.distance,1000), cost: cleanNumber(item.cost,100000),
      visited: item.visited === true, excluded: item.excluded === true }]] : []));
  clean.calendar = Object.fromEntries(Object.entries(record(raw.calendar) ? raw.calendar : {}).flatMap(([key, event]) =>
    own(calendarEvents,key) && record(event) && dateOnly(event.date) ? [[key, { date:event.date, time: /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(event.time) ? event.time : "" }]] : []));
  clean.comments = (Array.isArray(raw.comments) ? raw.comments : []).slice(-120).flatMap(item =>
    record(item) && /^[\da-f-]{36}$/i.test(item.id) && take(item.text,400) ? [{ id:item.id,text:take(item.text,400) }] : []);
  return clean;
}

export function asBackup(state) {
  return JSON.stringify({ schema: "ny27-shopping", version: 1, data: normalizeState(state) }, null, 2);
}

function csvCell(value) {
  const text = String(value ?? "");
  return '"' + (/^[=+\-@\t\r]/.test(text) ? "'" : "") + text.replaceAll('"','""') + '"';
}

export function asCsv(lines) {
  return "\ufeff" + [
    ["Название","Количество","Плановая цена","Фактическая цена","Магазин","Этап","Куплено","Есть дома","Дата"],
    ...lines.map(line => [line.name,line.quantity,line.price,line.actualPrice,line.store,line.stage,line.bought ? 1 : 0,line.home ? 1 : 0,line.date]),
  ].map(row => row.map(csvCell).join(";")).join("\r\n");
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (character === '"') {
      if (quoted && text[index + 1] === '"') { field += '"'; index++; }
      else quoted = !quoted;
    } else if (!quoted && (character === ";" || character === "\n")) {
      row.push(field.replace(/\r$/, ""));
      field = "";
      if (character === "\n") { rows.push(row); row = []; }
    } else field += character;
  }
  if (quoted) throw new Error("Проверьте кавычки в CSV.");
  if (row.length || field) rows.push([...row, field]);
  if (rows[0]?.[0] !== "Название") throw new Error("Выберите CSV, выгруженный из приложения.");
  return rows.slice(1).map(([name, quantity, price, actualPrice, store, stage, bought, home, date]) => ({
    name, quantity, price, actualPrice, store, stage, date, bought: bought === "1", home: home === "1",
  }));
}

export function parseBackup(text, filename) {
  if (text.length > 750000) throw new Error("Максимальный размер файла — 750 КБ.");
  const content = text.replace(/^\ufeff/, "");
  if (/\.json$/i.test(filename)) {
    const root = JSON.parse(content);
    if (root?.schema !== "ny27-shopping" || root.version !== 1) throw new Error("Выберите JSON-копию из этого приложения.");
    return { full: true, state: normalizeState(root.data) };
  }
  if (!/\.(csv|txt)$/i.test(filename)) throw new Error("Поддерживаются JSON, CSV и TXT.");
  const custom = /\.csv$/i.test(filename) ? parseCsv(content) : content.split(/\r?\n/).flatMap(line => {
    const text = line.trim();
    if (!text || /^(Новогодний стол 2027|Сумма по указанным ценам)/.test(text)) return [];
    const check = /^\[([✓ xX])\]\s+/.exec(text);
    const [name, description] = text.replace(/^\[[✓ xX]\]\s+/, "").split(" — ");
    const quantity = Number(description?.match(/^([\d.,]+)/)?.[1]?.replace(",", ".")) || 1;
    return [{ name, quantity, bought: Boolean(check && check[1] !== " ") }];
  });
  const result = normalizeState({ custom }).custom;
  if (!result.length) throw new Error("В файле нет позиций для импорта.");
  return { full: false, state: { custom: result } };
}

export function asIcs(calendar) {
  const escapeIcs = value => value.replace(/([\\,;])/g, "\\$1").replace(/\r?\n/g, "\\n");
  const utc = date => date.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const stamp = utc(new Date());
  const rows = ["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Novogodniy Stol//Shopping 2027//RU","CALSCALE:GREGORIAN"];
  for (const [id, [title, fallback]] of Object.entries(calendarEvents)) {
    const {date,time} = calendar[id] || { date:fallback, time:"" };
    rows.push("BEGIN:VEVENT","UID:ny27-" + id + "@shopping.local","DTSTAMP:" + stamp,"SUMMARY:" + escapeIcs(title));
    if (time) {
      const start = new Date(date + "T" + time + ":00+03:00");
      rows.push("DTSTART:" + utc(start), "DTEND:" + utc(new Date(start.getTime() + 3600000)));
    } else {
      const end = new Date(Date.parse(date) + 86400000).toISOString().slice(0,10);
      rows.push("DTSTART;VALUE=DATE:" + date.replaceAll("-",""),"DTEND;VALUE=DATE:" + end.replaceAll("-",""));
    }
    rows.push("END:VEVENT");
  }
  return rows.concat("END:VCALENDAR", "").join("\r\n");
}
