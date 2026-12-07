import test from "node:test";
import assert from "node:assert/strict";
import { emptyState, quoteFor, quoteStatus, totals, updateItem, purchaseLines } from "../assets/model.js";
import { optimize } from "../assets/planner.js";
import { asBackup, asCsv, asIcs, normalizeState, parseBackup } from "../assets/state-io.js";
import { groupedCart, groupAmounts, setGroupQuantity } from "../assets/groups.js";

test("five views share one checkout with a separate allocation for unused packaging", () => {
  const state = emptyState();
  state.selected = ["olivier","shuba","gratin"];
  setGroupQuantity(state,"gratin","potato",2);
  updateItem(state,"potato",{packSize:1,price:100,store:"Пятёрочка",date:"2026-12-28"});
  const potatoes = value => purchaseLines(value).filter(line=>line.id === "potato");
  const lines = potatoes(state);
  assert.equal(lines.length,1);
  assert.deepEqual([lines[0].amount,lines[0].quantity,lines[0].total],[3.2,4,400]);
  const mapped = groupedCart(state,lines,"meals").map(group=>[group.id,groupAmounts(group,"meals").total]);
  assert.deepEqual(mapped,[["olivier",70],["shuba",50],["gratin",200],["extra",0],["remainder",80]]);
  for (const mode of ["flat","stores","categories","dates"]) {
    const groups = groupedCart(state,lines,mode);
    assert.equal(groups.length,1);
    assert.equal(groupAmounts(groups[0],mode).total,400);
  }
  updateItem(state,"potato",{price:1.03});
  const rounded = groupedCart(state,potatoes(state),"meals").map(group=>Math.round(groupAmounts(group,"meals").total * 100));
  assert.equal(rounded.reduce((sum,cents)=>sum + cents,0),412);
  setGroupQuantity(state,"olivier","potato",0);
  assert.deepEqual(potatoes(state)[0].contributions.map(row=>row.mealId),["shuba","gratin"]);
  updateItem(state,"potato",{amountOverride:7.5});
  state.mealSettings.shuba = {servings:18};
  const restored = normalizeState(JSON.parse(JSON.stringify(state)));
  assert.equal(potatoes(restored)[0].amount,7.5);
  assert.equal(potatoes(restored)[0].contributions[0].quantity,1.5);
});

test("pack cost, membership, minimum lot and quoted dates", () => {
  const product = {unit:"кг"};
  const offer = {size:.4, kind:"published", card:true, minQuantity:2, store:"Лента", price:60,regularPrice:100,condition:"По карте"};
  assert.equal(quoteFor(product,offer,.79,["Лента"]).total,120);
  assert.equal(quoteFor(product,offer,.2,["Лента"]).total,100);
  assert.equal(quoteFor(product,offer,.79,[]).total,200);
  assert.equal(quoteStatus({...offer,validTo:"2026-12-10"},"2026-12-11"),"archive");
  assert.equal(quoteStatus({...offer,checkedAt:"2026-12-07"},"2026-12-22"),"stale");
});

test("aggregation, home stocks, manual and actual expenses", () => {
  const state = emptyState();
  state.selected = ["olivier","shuba"];
  updateItem(state,"potato",{price:100,actualPrice:80,offerKey:"0"});
  assert.equal(purchaseLines(state).find(line=>line.id==="potato").amount,1.2);
  assert.equal(totals(purchaseLines(state),state).actual,96);
  assert.equal(totals(purchaseLines(state),state).saving,24);
  updateItem(state,"potato",{home:true});
  assert.equal(purchaseLines(state).find(line=>line.id==="potato").total,0);
  assert.equal(totals(purchaseLines(state),state).actual,0);
});

test("optimizer coverage and measured routes", () => {
  const state = emptyState();
  state.selected = ["olivier"];
  const cost = optimize(state,"cost");
  assert.ok(cost.picks.length>3);
  assert.ok(optimize(state,"stores").visited.length <= cost.visited.length);
  assert.ok(optimize(state,"time").routeMissing);
  state.preferred = ["Пятёрочка"];
  assert.ok(optimize(state,"selected").picks.every(pick=>pick.store==="Пятёрочка"));
  const retailers = [...new Set(cost.picks.map(pick=>pick.store))];
  for (const [i,store] of retailers.entries()) state.logistics[store] = {minutes:20+i,distance:5+i,cost:50};
  assert.ok(optimize(state,"time").minutes > 0);
  assert.ok(optimize(state,"distance").distance > 0);
  assert.ok(optimize(state,"balance").visited.length > 0);
});

test("JSON and CSV roundtrip, iCalendar UTC dates and validation", () => {
  const state = emptyState();
  state.calendar.market = {date:"2026-12-27",time:"11:00"};
  const events = asIcs(state.calendar);
  assert.match(events,/DTSTART:20261227T080000Z/);
  assert.match(events,/DTEND:20261227T090000Z/);
  state.custom.push({id:"legacy-0",name:"Тест; товар",quantity:2,price:50,actualPrice:30,date:"2026-12-27",store:"Рядом"});
  assert.equal(parseBackup(asBackup(state),"test.json").state.custom[0].name,"Тест; товар");
  assert.equal(parseBackup(asCsv(purchaseLines(state)),"test.csv").state.custom[0].actualPrice,30);
  assert.equal(parseBackup(asCsv(purchaseLines(state)),"test.csv").state.custom[0].date,"2026-12-27");
  assert.throws(()=>parseBackup('{"a":1}',"wrong.json"));
});
