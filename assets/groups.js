import { effectiveMeals, mealIngredients, purchaseDate } from "./model.js";
import { stages } from "./data.js";

export const groupingModes = [
  ["flat","Единый список"],["meals","По блюдам"],["stores","По магазинам"],["categories","По категориям"],["dates","По датам"],
];

const round = quantity => Math.round(quantity * 10000) / 10000;
const cents = total => Math.round(total * 100);

function splitAmount(total, shares) {
  if (total == null) return shares.map(() => null);
  const sum = shares.reduce((value, share) => value + share,0);
  if (!sum) return shares.map(() => 0);
  const exact = shares.map(value => cents(total) * value / sum);
  const amounts = exact.map(Math.floor);
  const left = cents(total) - amounts.reduce((value,amount) => value + amount,0);
  const order = exact.map((value,i) => [i,value - amounts[i]]).sort((a,b) => b[1] - a[1]);
  for (const [i] of order.slice(0,left)) amounts[i]++;
  return amounts.map(value=>value / 100);
}

export function mealGroups(state) {
  return [
    ...effectiveMeals(state).filter(meal=>state.selected.includes(meal.id)).map(meal=>({
      id:meal.id, name:meal.name, meal, servings:state.mealSettings[meal.id]?.servings ?? state.guests,
    })),
    ...Object.entries(state.cartGroups || {}).filter(([,group])=>!group.deleted).map(([id,group])=>({id,name:group.name,custom:true})),
  ];
}

export function groupQuantity(state, groupId, sku) {
  const group = mealGroups(state).find(row=>row.id === groupId);
  if (!group) return 0;
  if (group.custom) return state.groupItems[groupId]?.[sku] || 0;
  if (state.mealSettings[groupId]?.mode === "ready" && group.meal.ready) return 0;
  return round((mealIngredients(state,group.meal)[sku] || 0) * group.servings / 6);
}

export function setGroupQuantity(state, groupId, sku, quantity) {
  const group = mealGroups(state).find(row=>row.id === groupId);
  if (!group) return false;
  if (group.custom) state.groupItems[groupId] = { ...state.groupItems[groupId], [sku]:round(quantity) };
  else {
    if (state.mealSettings[groupId]?.mode === "ready" && group.meal.ready) return false;
    state.menuRecipes[groupId] = { ingredients:{ ...mealIngredients(state,group.meal), [sku]:quantity * 6 / group.servings } };
  }
  return true;
}

export function checkoutAllocations(line) {
  if (!line.product) return [{group:"extra",line,quantity:line.quantity,allocated:line.total}];
  const contributions = line.contributions || [];
  const need = contributions.reduce((sum,row)=>sum+row.quantity,0);
  const manual = Math.max(0,line.extra || 0);
  const planned = need + manual;
  const purchased = round(line.quantity * line.size);
  const available = Math.min(line.amount,purchased);
  const coverage = planned > 0 ? Math.min(1,available/planned) : 1;
  const shares = contributions.map(row=>({ group:row.mealId || row.groupId,line,contribution:row,quantity:row.quantity, covered:row.quantity*coverage }));
  const extra = Math.max(0,available - planned);
  if (manual || extra || !shares.length) {
    shares.push({group:"extra",line,quantity:round(manual + extra),covered:manual * coverage + extra});
  }
  const remainder = Math.max(0,round(purchased - available));
  if (remainder) shares.push({group:"remainder",line,quantity:remainder,covered:remainder});
  const amounts = splitAmount(line.total,shares.map(share=>share.covered));
  return shares.map((share,index)=>({...share,allocated:amounts[index]}));
}

export function groupedCart(state, lines, mode) {
  if (mode === "flat") return [{id:"flat",name:"",entries:lines}];
  const groups = new Map();
  if (mode === "meals") {
    for (const section of mealGroups(state)) groups.set(section.id,{...section,entries:[]});
    groups.set("extra",{id:"extra",name:"Дополнительные покупки",entries:[]});
    for (const line of lines) for (const entry of checkoutAllocations(line)) {
      if (!groups.has(entry.group)) groups.set(entry.group,{id:entry.group,name:"Остаток упаковок",entries:[]});
      groups.get(entry.group).entries.push(entry);
    }
    return [...groups.values()];
  }
  for (const line of lines) {
    const name = mode === "stores" ? line.store || "Без выбранного магазина"
      : mode === "categories" ? line.product?.category || "Свои покупки" : purchaseDate(line);
    if (!groups.has(name)) groups.set(name,{id:mode + ":" + name,name,entries:[],
      order:line.date || stages[line.stage]?.date || "9999"});
    groups.get(name).entries.push(line);
  }
  return [...groups.values()].sort((a,b)=>mode === "dates" ? a.order.localeCompare(b.order) || a.name.localeCompare(b.name,"ru")
    : a.name.localeCompare(b.name,"ru"));
}

export function groupAmounts(group, mode) {
  let total = 0;
  let unknown = 0;
  const eligible = new Map();
  for (const entry of group.entries) {
    const line = mode === "meals" ? entry.line : entry;
    const value = mode === "meals" ? entry.allocated : entry.total;
    total += value == null ? 0 : cents(value);
    unknown += Number(value == null);
    if (!line.excluded) eligible.set(line.id,line);
  }
  return { total:total/100,unknown,count:eligible.size, done:[...eligible.values()].filter(line=>line.bought || line.home).length };
}
