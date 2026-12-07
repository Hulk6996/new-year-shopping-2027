import { stages } from "./data.js";
import { offerFor, purchaseLines, quoteFor } from "./model.js";
import { catalogProducts } from "./library.js";

export function rankingForPlan(state, lines = purchaseLines(state)) {
  return lines.filter(line => !line.home && !line.bought && !line.excluded).map(line => {
    const choices = new Map();
    for (const offer of line.product?.offers || []) {
      if (offer.kind === "user") continue;
      if (state.logistics[offer.store]?.excluded) continue;
      const quote = quoteFor(line.product, offer, line.amount, state.cards);
      if (!quote) continue;
      const previous = choices.get(offer.store);
      if (!previous || quote.total < previous.total || quote.total === previous.total && quote.remains < previous.remains) {
        choices.set(offer.store, { ...quote, store: offer.store, id: line.id });
      }
    }
    return { line, choices };
  });
}

export function optimize(state, mode = state.scenario) {
  const preferred = new Set(state.preferred);
  const rows = rankingForPlan(state);
  const applicable = rows.map(row => ({
    ...row, options: [...row.choices.values()].filter(q => mode !== "selected" || preferred.has(q.store))
      .sort((a, b) => a.total - b.total || a.remains - b.remains || a.store.localeCompare(b.store, "ru")),
  }));
  const known = applicable.filter(row => row.options.length);
  const unknown = applicable.filter(row => !row.options.length);
  const stores = [...new Set(known.flatMap(row => row.options.map(choice => choice.store)))];
  const baseline = known.map(row => row.options[0]);
  const evaluate = picks => {
    const visited = [...new Set(picks.map(q => q.store))];
    const total = picks.reduce((sum, q) => sum + q.total, 0);
    const transport = visited.reduce((sum, store) => sum + (state.logistics[store]?.cost || 0), 0);
    const times = visited.map(store => state.logistics[store]?.minutes);
    const distances = visited.map(store => state.logistics[store]?.distance);
    const minutes = times.some(v => v == null) ? null : times.reduce((a, b) => a + b, 0);
    const distance = distances.some(v => v == null) ? null : distances.reduce((a, b) => a + b, 0);
    return { picks, visited, total, transport, minutes, distance };
  };
  if (!known.length) return { ...evaluate([]), unknown: unknown.map(row => row.line), baseline: 0 };
  const initial = evaluate(baseline);
  const routeKey = mode === "time" ? "minutes" : mode === "distance" ? "distance" : "";
  const eligible = routeKey ? stores.filter(store => state.logistics[store]?.[routeKey] != null) : stores;
  const routeMissing = Boolean(routeKey && known.some(row => !row.options.some(q => eligible.includes(q.store))));
  const scoring = plan => mode === "stores" ? [plan.visited.length, plan.total + plan.transport]
    : mode === "balance" ? [plan.total + plan.transport + 100 * plan.visited.length, plan.visited.length]
    : routeKey ? [plan[routeKey], plan.total + plan.transport]
    : [plan.total, plan.visited.length];
  const isBetter = (a, b) => {
    const lhs = scoring(a);
    const rhs = scoring(b);
    return lhs[0] < rhs[0] || lhs[0] === rhs[0] && lhs[1] < rhs[1];
  };
  let best = routeKey ? null : initial;
  if ((mode === "stores" || mode === "balance" || routeKey) && !routeMissing) {
    // Enumerate only retailer combinations. For a fixed combination each SKU takes its cheapest packing.
    const options = eligible.slice(0, 15);
    for (let mask = 1; mask < 2 ** options.length; mask++) {
      const chosen = new Set(options.filter((_, index) => mask & (1 << index)));
      const picks = known.map(row => row.options.find(q => chosen.has(q.store)));
      if (picks.some(q => !q)) continue;
      const plan = evaluate(picks);
      if (!best || isBetter(plan, best)) best = plan;
    }
  }
  return {
    ...(best || initial), baseline: initial.total, routeMissing: routeMissing || Boolean(routeKey && !best),
    unknown: unknown.map(row => row.line),
  };
}

export function recipeEstimate(state, quantities) {
  const catalog = catalogProducts(state);
  let total = 0;
  let unknown = 0;
  for (const [id, amount] of Object.entries(quantities)) {
    const product = catalog[id];
    if (!product) { unknown++; continue; }
    const offer = offerFor(product, null, amount, state.cards);
    const cost = offer && quoteFor(product, offer, amount, state.cards);
    if (cost) total += cost.total;
    else unknown++;
  }
  return { total, unknown };
}

export const scenarioLabels = {
  cost: "Минимум по ценам товаров", stores: "Меньше магазинов", balance: "Баланс расходов и поездок",
  selected: "Только выбранные магазины", time: "Меньше времени", distance: "Меньше расстояния",
};

export const calendarEvents = {
  early: ["Предварительные закупки", stages.early.date],
  market: ["Поездка на Food City", stages.market.date],
  late: ["Покупка свежих продуктов", stages.late.date],
  prep: ["Подготовка ингредиентов", "2026-12-30"],
  cook: ["Приготовление праздничных блюд", "2026-12-31"],
};
