import assert from "node:assert/strict";
import { chromePath, dependency, serve } from "./serve.mjs";
import { createLocalFamily } from "./local-family.mjs";

const { chromium } = await dependency("playwright-core","playwright-core/index.mjs");
const database = await createLocalFamily();
const server = await serve({api:database.handle});
const browser = await chromium.launch({executablePath:chromePath,headless:true});
const errors = [];

async function member() {
  const context = await browser.newContext({viewport:{width:390,height:844},reducedMotion:"reduce"});
  const page = await context.newPage();
  page.on("pageerror",error => errors.push(error.message));
  return {context,page};
}
const go = (page,text) => page.getByRole("navigation").getByRole("link",{name:text,exact:true}).click();
const clickSummary = (page,text) => page.locator("summary").filter({hasText:text}).first().click();
const input = (page,field) => page.locator('input[name="'+field+'"]');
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
const edit = async (page,id,key,value) => {
  const row = product(page,id);
  const fields = row.locator("details");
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
  await create.locator("[name=name]").fill("Семейный стол");
  await create.locator("[name=label]").fill("Алекс");
  await create.getByRole("button",{name:"Создать список",exact:true}).click();
  await A.page.getByRole("heading",{name:"Семейный стол",exact:true}).waitFor();
  await saved(A.page);
  const inviteB = await createInvite(A.page,"editor");
  await join(B.page,inviteB,"Саша");
  await B.page.getByRole("heading",{name:"Семейный стол",exact:true}).waitFor();
  await saved(B.page);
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
  const forbidden = await C.page.evaluate(async space => {
    const key = Object.keys(localStorage).find(k=>k.includes(":auth:"));
    const session = JSON.parse(localStorage.getItem(key));
    const reply = await fetch("/rest/v1/rpc/ny27_write",{method:"POST",headers:{
      "Content-Type":"application/json",Authorization:"Bearer "+session.access_token,
    },body:JSON.stringify({p_space:space,p_changes:[{key:"budget",id:crypto.randomUUID(),expected:0,value:{data:1}}]})});
    return reply.status;
  },spaceId);
  assert.equal(forbidden,403);

  const revokeLink = await createInvite(A.page,"editor");
  if (!(await A.page.locator("[data-revoke]").count())) await A.page.locator("[data-revoke]").first().waitFor();
  await A.page.getByRole("button",{name:"Отозвать",exact:true}).first().click();
  await join(nobody.page,revokeLink,"Посторонний");
  await nobody.page.getByText("Приглашение истекло, уже использовано или отозвано.",{exact:true}).waitFor();
  const denied = await nobody.page.evaluate(async space => {
    const key = Object.keys(localStorage).find(k=>k.includes(":auth:"));
    const session = JSON.parse(localStorage.getItem(key));
    const reply = await fetch("/rest/v1/rpc/ny27_read",{method:"POST",headers:{
      "Content-Type":"application/json",Authorization:"Bearer "+session.access_token,
    },body:JSON.stringify({p_space:space,p_history:true})});
    return reply.status;
  },spaceId);
  assert.equal(denied,403);
  console.log("Наблюдатель получает 403 на запись, посторонний 403 на чтение, отозванное приглашение не действует");

  await go(B.page,"Семья");
  if (!(await A.page.locator("#family-invite").isVisible())) await clickSummary(A.page,"Участники и приглашения");
  await A.page.getByRole("combobox",{name:"Доступ для Саша",exact:true}).selectOption("remove");
  await B.page.getByText("Доступ к этому списку отозван.",{exact:true}).waitFor();
  assert.equal(await B.page.evaluate(id => JSON.parse(localStorage.getItem("ny27-family-v1:" + id)),spaceId),null);
  console.log("После отзыва прав участника локальный кеш общего пространства очищается");
  assert.deepEqual(errors,[]);
} finally {
  await browser.close();
  await server.stop();
  await database.close();
}
