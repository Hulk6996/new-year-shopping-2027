import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { chromePath, dependency, serve } from "./serve.mjs";
import { createLocalFamily } from "./local-family.mjs";
import { supabaseConfig } from "../assets/family-config.js";

const { chromium } = await dependency("playwright-core","playwright-core/index.mjs");
const cloud = process.argv.includes("--cloud");
if (cloud && !supabaseConfig.url.startsWith("https://")) throw new Error("Укажите облачный проект в assets/family-config.js.");
const database = cloud ? null : await createLocalFamily();
const server = await serve({api:database?.handle});
const browser = await chromium.launch({executablePath:chromePath,headless:true});
const errors = [];
const runName = cloud ? "Проверка синхронизации " + new Date().toISOString().slice(5,19).replace("T"," ") : "Семейный стол";

async function member() {
  const context = await browser.newContext({viewport:{width:390,height:844},reducedMotion:"reduce"});
  const page = await context.newPage();
  page.on("pageerror",error => errors.push(error.message));
  return {context,page};
}
const go = (page,text) => page.getByRole("navigation").getByRole("link",{name:text,exact:true}).click();
const clickSummary = (page,text) => page.locator("summary").filter({hasText:text}).first().click();
const input = (page,field) => page.locator('#action-dialog input[name="'+field+'"]');
const product = (page,id) => page.locator('[data-cart-id="'+id+'"]');
const status = (page, text) => page.locator("#family-status").getByText(text,{exact:true}).waitFor();
const until = (page,selector,pattern) => page.waitForFunction(([selector,needle]) => new RegExp(needle).test(document.querySelector(selector)?.textContent || ""),[selector,pattern]);
const createInvite = async (page,role) => {
  const form = page.locator("#family-invite");
  if (!(await form.isVisible())) await clickSummary(page,"Участники и приглашения");
  await form.locator("select").selectOption(role);
  await form.getByRole("button",{name:"Создать одноразовую ссылку"}).click();
  const field = page.locator("#invite-link");
  await field.waitFor();
  return field.inputValue();
};
const join = async (page, url, label) => {
  await page.goto(url);
  const form = page.locator("#family-join");
  await form.waitFor();
  await form.locator("[name=label]").fill(label);
  await form.getByRole("button",{name:"Присоединиться по приглашению"}).click();
};
const saved = page => page.waitForFunction(() => document.querySelector("#family-status")?.textContent === "Сохранено");
const live = page => page.getByText("Обновления в реальном времени",{exact:true}).waitFor();
const cloudRequest = { endpoint:cloud ? supabaseConfig.url : "", key:cloud ? supabaseConfig.publishableKey : "" };
const edit = async (page,id,key,value) => {
  const row = product(page,id);
  const fields = row.locator(".cart-editor");
  if (!(await fields.evaluate(node=>node.open))) await fields.locator("summary").click();
  const field = row.locator('[data-field="'+key+'"]');
  await field.fill(value);
  await field.press("Tab");
};

try {
  const A = await member();
  const B = await member();
  const C = await member();
  const nobody = await member();
  await A.page.goto(server.url + "#family");
  await clickSummary(A.page,"Создать семейный список");
  const create = A.page.locator("#family-create");
  await create.locator("[name=name]").fill(runName);
  await create.locator("[name=label]").fill("Алекс");
  await create.getByRole("button",{name:"Создать список",exact:true}).click();
  await A.page.getByRole("heading",{name:runName,exact:true}).waitFor();
  await saved(A.page);
  const inviteB = await createInvite(A.page,"editor");
  await join(B.page,inviteB,"Саша");
  await B.page.getByRole("heading",{name:runName,exact:true}).waitFor();
  await saved(B.page);
  if (cloud) {
    await Promise.all([live(A.page),live(B.page)]);
    console.log("Два независимых подключения к Supabase Realtime подтверждены");
  }
  console.log("Создание пространства и одноразовое приглашение редактора");

  await go(A.page,"Меню");
  await A.page.getByRole("button",{name:"Оливье",exact:true}).click();
  await go(B.page,"Корзина");
  await product(B.page,"potato").waitFor();
  await edit(B.page,"potato","price","60");
  await go(A.page,"Корзина");
  await until(A.page,'[data-cart-id="potato"] .row-total',"42 ₽");
  console.log("Блюдо и цена видны второй сессии без перезагрузки");

  await Promise.all([edit(A.page,"potato","price","80"),edit(B.page,"carrot","price","35")]);
  await until(B.page,'[data-cart-id="potato"] .row-total',"56 ₽");
  await until(A.page,'[data-cart-id="carrot"] .row-total',"35 ₽");
  await Promise.all([A.page.reload(),B.page.reload()]);
  await until(A.page,'[data-cart-id="carrot"] .row-total',"35 ₽");
  await until(B.page,'[data-cart-id="potato"] .row-total',"56 ₽");
  console.log("Одновременные изменения разных позиций и восстановление сессий");

  await B.page.evaluate(() => navigator.serviceWorker.ready);
  await B.page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await B.context.setOffline(true);
  await edit(B.page,"carrot","price","75");
  await B.page.reload();
  await until(B.page,'[data-cart-id="carrot"] .row-total',"75 ₽");
  await B.context.setOffline(false);
  await until(A.page,'[data-cart-id="carrot"] .row-total',"75 ₽");
  console.log("Офлайн-изменение переживает перезагрузку и догоняет вторую сессию");

  await B.context.setOffline(true);
  await edit(B.page,"potato","price","90");
  await edit(A.page,"potato","price","100");
  await A.page.waitForTimeout(1000);
  await B.context.setOffline(false);
  await go(B.page,"Семья");
  await B.page.getByRole("heading",{name:"Конфликт изменений"}).waitFor();
  await B.page.getByRole("button",{name:"Оставить общее"}).click();
  await go(B.page,"Корзина");
  await until(B.page,'[data-cart-id="potato"] .row-total',"70 ₽");
  console.log("Конфликт одного поля обнаружен, серверная версия восстановлена");

  await go(A.page,"Семья");
  await saved(A.page);
  const inviteC = await createInvite(A.page,"viewer");
  await join(C.page,inviteC,"Ира");
  await C.page.getByText("У вас доступ для просмотра.",{exact:true}).waitFor();
  await go(C.page,"Меню");
  const before = await C.page.locator("#guest-count").innerText();
  await C.page.getByRole("button",{name:"Увеличить число гостей"}).click();
  assert.equal(await C.page.locator("#guest-count").innerText(),before);
  const spaceId = await A.page.evaluate(() => JSON.parse(localStorage.getItem("ny27-family-v1")).active);
  const forbidden = await C.page.evaluate(async ({space,endpoint,apiKey}) => {
    const key = Object.keys(localStorage).find(k=>k.includes(":auth:"));
    const session = JSON.parse(localStorage.getItem(key));
    const reply = await fetch(endpoint + "/rest/v1/rpc/ny27_write",{method:"POST",headers:{
      "Content-Type":"application/json",Authorization:"Bearer "+session.access_token,
      ...(apiKey ? {apikey:apiKey} : {}),
    },body:JSON.stringify({p_space:space,p_changes:[{key:"budget",id:crypto.randomUUID(),expected:0,value:{data:1}}]})});
    return reply.status;
  },{space:spaceId,endpoint:cloudRequest.endpoint,apiKey:cloudRequest.key});
  assert.equal(forbidden,403);

  const revokeLink = await createInvite(A.page,"editor");
  if (!(await A.page.locator("[data-revoke]").count())) await A.page.locator("[data-revoke]").first().waitFor();
  await A.page.getByRole("button",{name:"Отозвать",exact:true}).first().click();
  await join(nobody.page,revokeLink,"Посторонний");
  await nobody.page.getByText("Приглашение истекло, уже использовано или отозвано.",{exact:true}).waitFor();
  await clickSummary(nobody.page,"Создать семейный список");
  const differentList = nobody.page.locator("#family-create");
  await differentList.locator("[name=name]").fill(runName + " · другой список");
  await differentList.locator("[name=label]").fill("Другой владелец");
  await differentList.getByRole("button",{name:"Создать список",exact:true}).click();
  await nobody.page.getByRole("heading",{name:runName + " · другой список",exact:true}).waitFor();
  await saved(nobody.page);
  const denied = await nobody.page.evaluate(async ({space,endpoint,apiKey}) => {
    const key = Object.keys(localStorage).find(k=>k.includes(":auth:"));
    const session = JSON.parse(localStorage.getItem(key));
    const reply = await fetch(endpoint + "/rest/v1/rpc/ny27_read",{method:"POST",headers:{
      "Content-Type":"application/json",Authorization:"Bearer "+session.access_token,
      ...(apiKey ? {apikey:apiKey} : {}),
    },body:JSON.stringify({p_space:space,p_history:true})});
    return reply.status;
  },{space:spaceId,endpoint:cloudRequest.endpoint,apiKey:cloudRequest.key});
  assert.equal(denied,403);
  console.log("Наблюдатель получает 403 на запись, владелец другой семьи 403 на чтение, отозванное приглашение не действует");

  await go(A.page,"Меню");
  await A.page.getByRole("button",{name:"Сельдь под шубой",exact:true}).click();
  await go(A.page,"Корзина");
  const setMode = (page,mode) => page.locator("#cart-grouping").selectOption(mode);
  const group = (page,id) => page.locator('[data-group-key="'+id+'"]');
  const editor = page => page.locator("#action-dialog");
  const finish = async page => {
    await editor(page).getByRole("button",{name:"Сохранить",exact:true}).click();
    await editor(page).waitFor({state:"hidden",timeout:8000});
  };
  await setMode(A.page,"meals");
  await group(A.page,"olivier").locator('[data-cart-id="mayonnaise"] [data-edit="allocation"]').click();
  await editor(A.page).getByRole("button",{name:"Убрать только из этой группы"}).click();
  await setMode(B.page,"meals");
  await group(B.page,"shuba").locator('[data-cart-id="mayonnaise"]').waitFor({state:"attached"});
  await group(B.page,"olivier").locator('[data-cart-id="mayonnaise"]').waitFor({state:"detached"});
  const total = await A.page.locator("#cart-total").innerText();
  for (const mode of ["stores","categories","dates","flat"]) {
    await setMode(A.page,mode);
    assert.equal(await product(A.page,"potato").count(),1);
    assert.equal(await A.page.locator("#cart-total").innerText(),total);
  }
  await A.page.locator('[data-edit="group"]').click();
  await input(A.page,"name").fill("К завтраку");
  await finish(A.page);
  const customGroup = A.page.locator('.cart-group').filter({hasText:"К завтраку"});
  const groupId = await customGroup.getAttribute("data-group-key");
  const secondGroup = group(B.page,groupId);
  await secondGroup.waitFor();
  if (!(await secondGroup.evaluate(node=>node.open))) await secondGroup.locator(":scope > summary").click();
  await secondGroup.getByRole("button",{name:"Добавить ингредиент",exact:true}).click();
  await editor(B.page).locator("summary").filter({hasText:"Создать продукт в каталоге"}).click();
  await input(B.page,"newProduct").fill("Домашние вафли");
  await input(B.page,"amount").fill("2");
  await finish(B.page);
  await customGroup.locator(".group-line").filter({hasText:"Домашние вафли"}).waitFor({state:"attached"});
  await group(A.page,"olivier").locator('[data-cart-id="potato"] [data-edit="allocation"]').click();
  await editor(A.page).locator('[name="target"]').selectOption(groupId);
  await finish(A.page);
  await group(B.page,groupId).locator('[data-cart-id="potato"]').waitFor({state:"attached"});
  await group(A.page,groupId).locator('[data-cart-id="potato"] [data-edit="allocation"]').click();
  await editor(A.page).locator('[name="target"]').selectOption("extra");
  await editor(A.page).locator('[name="operation"]').selectOption("move");
  await finish(A.page);
  await group(B.page,groupId).locator('[data-cart-id="potato"]').waitFor({state:"detached"});
  await group(B.page,"extra").locator('[data-cart-id="potato"]').waitFor({state:"attached"});
  await setMode(B.page,"flat");
  const waffle = B.page.locator(".cart-row").filter({hasText:"Домашние вафли"});
  await waffle.locator(".cart-editor > summary").click();
  await waffle.getByRole("button",{name:"Все параметры"}).click();
  await input(B.page,"price").fill("125");
  await input(B.page,"store").fill("Семейный магазин");
  await input(B.page,"date").fill("2026-12-29");
  await input(B.page,"url").fill("https://example.com/waffles");
  await editor(B.page).locator(".photo-edit > summary").click();
  const png = await readFile(new URL("../assets/app-192.png",import.meta.url));
  await input(B.page,"imageFile").setInputFiles({name:"dish.png",mimeType:"image/png",buffer:png});
  await editor(B.page).locator("canvas").waitFor();
  await finish(B.page);
  await setMode(A.page,"flat");
  const shared = A.page.locator(".cart-row").filter({hasText:"Домашние вафли"});
  await shared.getByText("250 ₽",{exact:false}).first().waitFor();
  await shared.scrollIntoViewIfNeeded();
  const awaitPhoto = locator => locator.evaluate(image=>image.decode());
  const image = shared.locator("img[data-photo]");
  await image.waitFor();
  await awaitPhoto(image);
  const photoId = await image.getAttribute("data-photo");
  const photoUrl = "/storage/v1/object/authenticated/ny27-family-photos/" + spaceId + "/" + photoId + ".webp";
  await A.context.route("https://example.com/waffles",route=>route.fulfill({body:"product"}));
  const popup = A.page.waitForEvent("popup");
  await shared.getByRole("link",{name:"Карточка товара"}).click();
  const opened = await popup;
  await opened.waitForURL("https://example.com/waffles");
  await opened.close();
  const readPhoto = (page,url) => page.evaluate(async ({url,endpoint,apiKey})=>{
    const key = Object.keys(localStorage).find(key=>key.includes(":auth:"));
    const session = JSON.parse(localStorage.getItem(key));
    return (await fetch(endpoint+url,{headers:{Authorization:"Bearer " + session.access_token,...(apiKey ? {apikey:apiKey} : {})}})).status;
  },{url,endpoint:cloudRequest.endpoint,apiKey:cloudRequest.key});
  assert.equal(await readPhoto(C.page,photoUrl),200);
  assert.ok([400,403,404].includes(await readPhoto(nobody.page,photoUrl)));
  assert.ok([400,403].includes(await C.page.evaluate(async ({space,photoUrl,endpoint,apiKey})=>{
    const key = Object.keys(localStorage).find(key=>key.includes(":auth:"));
    const headers = {Authorization:"Bearer " + JSON.parse(localStorage.getItem(key)).access_token,...(apiKey ? {apikey:apiKey} : {})};
    const blob = await (await fetch(endpoint+photoUrl,{headers})).blob();
    const body = new FormData();
    body.append("file",blob,"viewer.webp");
    const reply = await fetch(endpoint+"/storage/v1/object/ny27-family-photos/" + space + "/" + crypto.randomUUID() + ".webp",
      {method:"POST",headers,body});
    return reply.status;
  },{space:spaceId,photoUrl,endpoint:cloudRequest.endpoint,apiKey:cloudRequest.key})));
  const potatoEditor = product(B.page,"potato").locator(".cart-editor");
  if (!(await potatoEditor.evaluate(node=>node.open))) await potatoEditor.locator("summary").click();
  await product(B.page,"potato").getByRole("button",{name:"Все параметры"}).click();
  await input(B.page,"amount").fill("3.2");
  await input(B.page,"packSize").fill("1");
  await finish(B.page);
  await go(A.page,"Меню");
  await A.page.getByRole("button",{name:"Увеличить число гостей"}).click();
  await go(A.page,"Корзина");
  await until(A.page,'[data-cart-id="potato"] .cart-name',"4 уп");
  await Promise.all([A.page.reload(),B.page.reload()]);
  const reloaded = A.page.locator(".cart-row").filter({hasText:"Домашние вафли"});
  await reloaded.getByText("250 ₽",{exact:false}).first().waitFor();
  await reloaded.scrollIntoViewIfNeeded();
  await reloaded.locator("img[data-photo]").waitFor();
  await awaitPhoto(reloaded.locator("img[data-photo]"));
  await B.page.locator(".cart-row").filter({hasText:"Домашние вафли"}).getByText("250 ₽",{exact:false}).first().waitFor();
  await go(A.page,"Меню");
  await A.page.getByRole("button",{name:"Состав блюда «Оливье»"}).click();
  await A.page.locator('[data-action="edit-recipe"]').click();
  await editor(A.page).locator(".photo-edit > summary").click();
  await input(A.page,"imageFile").setInputFiles({name:"dish.png",mimeType:"image/png",buffer:png});
  await editor(A.page).locator("canvas").waitFor();
  await editor(A.page).getByRole("button",{name:"Сохранить рецепт",exact:true}).click();
  await editor(A.page).waitFor({state:"hidden",timeout:8000});
  await go(B.page,"Меню");
  const dish = B.page.locator('.meal-thumb[data-recipe="olivier"]');
  await dish.scrollIntoViewIfNeeded();
  await dish.locator("img[data-photo]").waitFor();
  await awaitPhoto(dish.locator("img[data-photo]"));
  await go(A.page,"Корзина");
  await setMode(A.page,"meals");
  await A.page.locator("#cart-grouping").scrollIntoViewIfNeeded();
  if (process.env.NY27_ARTIFACTS) await A.page.screenshot({path:path.join(process.env.NY27_ARTIFACTS,"v5-cart-mobile.png")});
  console.log("Пять режимов, исключение из одного блюда, своя группа, связь и перенос, фото и ссылка, права Storage и ручное количество после изменения порций");

  await go(B.page,"Семья");
  await go(A.page,"Семья");
  if (!(await A.page.locator("#family-invite").isVisible())) await clickSummary(A.page,"Участники и приглашения");
  await A.page.getByRole("combobox",{name:"Доступ для Саша",exact:true}).selectOption("remove");
  await B.page.getByText("Доступ к этому списку отозван.",{exact:true}).waitFor();
  assert.equal(await B.page.evaluate(id => JSON.parse(localStorage.getItem("ny27-family-v1:" + id)),spaceId),null);
  console.log("После отзыва прав участника локальный кеш общего пространства очищается");
  assert.deepEqual(errors,[]);
} finally {
  await browser.close();
  await server.stop();
  await database?.close();
}
