import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { chromePath, dependency, serve } from "./serve.mjs";

const { chromium } = await dependency("playwright-core","playwright-core/index.mjs");
const server = await serve();
const browser = await chromium.launch({executablePath:chromePath,headless:true});
const artifacts = process.env.NY27_ARTIFACTS;
if (artifacts) await mkdir(artifacts,{recursive:true});
const widths = [320,360,375,390,430,768,1024,1440,1920];
const navNames = ["Меню","Каталог","Корзина","Закупки","Семья"];
const open = (page,text) => page.locator("summary").filter({hasText:text}).first().click();

const errors = new Map();
async function monitor(page) {
  const states = [];
  page.on("pageerror",error => states.push(error.message));
  page.on("response",response => {
    if (response.url().startsWith(server.url) && response.status() >= 400) states.push(response.status() + " " + response.url());
  });
  errors.set(page,states);
}
async function overflow(page, name, width) {
  const result = await page.evaluate(() => ({
    layout:[document.documentElement.clientWidth,document.documentElement.scrollWidth],
    bad:[...document.querySelectorAll("main button, main select, main input,nav a, dialog button, dialog select, dialog input")].filter(node => node.getClientRects().length)
      .map(node => ({name:node.innerText||node.getAttribute("aria-label")||node.id,box:node.getBoundingClientRect()}))
      .filter(({box}) => box.right > document.documentElement.clientWidth+1 || box.left < -1)
      .map(({name}) => name).slice(0,12),
  }));
  assert.ok(result.layout[1] <= result.layout[0] && !result.bad.length, width + " " + name + " " + JSON.stringify(result));
}
function nav(page,name) { return page.getByRole("navigation").getByRole("link",{name,exact:true}).click(); }

try {
  for (const width of widths) {
    const page = await browser.newPage({viewport:{width,height:width < 700 ? 844 : 960}, reducedMotion:"reduce", locale:"ru-RU"});
    await monitor(page);
    await page.goto(server.url);
    await page.locator(".meal-card").first().waitFor();
    assert.equal(await page.locator(".meal-card").count(),14);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.querySelectorAll(".meal-card img,.hero-photo img")].map(image => {
        image.loading = "eager";
        return image.decode();
      }));
    });
    for (const name of navNames) {
      await nav(page,name);
      if (name === "Закупки") await page.locator("#optimizer-scenario").waitFor({state:"attached"});
      if (name === "Семья") await page.getByRole("heading",{name:/^Списки$|^Подключение семейной базы$/}).waitFor();
      await overflow(page,name,width);
      if (artifacts && [320,390,1440].includes(width)) {
        await page.screenshot({path:path.join(artifacts,"v4-" + width + "-" + navNames.indexOf(name) + ".png")});
      }
    }
    await nav(page,"Меню");
    await page.getByRole("button",{name:"Состав блюда «Оливье»"}).click();
    await overflow(page,"Рецепт",width);
    await page.getByRole("button",{name:"Закрыть состав"}).click();
    assert.deepEqual(errors.get(page),[]);
    console.log(width + " px · пять экранов, диалог, 15 изображений и проверка переполнения");
    await page.close();
  }

  const context = await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true});
  await context.addInitScript(() => {
    if (!localStorage.getItem("ny27plannerV4")) localStorage.setItem("ny27menuV2", JSON.stringify({
      guests:6,budget:12000,cart:[{name:"Запасы из старой корзины",qty:2,price:50,done:true,store:"Рядом"}],done:[1],
    }));
  });
  const page = await context.newPage();
  await monitor(page);
  await page.goto(server.url);
  await page.getByRole("button",{name:"Оливье",exact:true}).click();
  await page.getByRole("button",{name:"Сельдь под шубой",exact:true}).click();
  await nav(page,"Корзина");
  const potato = page.locator('[data-cart-id="potato"]');
  assert.match(await potato.innerText(),/1,2 кг/);
  assert.match(await page.locator("#cart-list").innerText(),/Запасы из старой корзины/);
  await potato.locator(".cart-editor > summary").click();
  const actual = potato.locator('[data-field=actualPrice]');
  await actual.fill("30");
  await actual.press("Tab");
  assert.match(await page.locator("#cart-actual").textContent(),/36 ₽/);
  const date = potato.locator('[data-field=date]');
  await date.fill("2026-12-28");
  await date.press("Tab");
  assert.match(await potato.innerText(),/28\.12\.2026/);
  await potato.locator('[data-field=home]').check();
  assert.match(await potato.innerText(),/Уже дома/);
  await potato.locator('[data-field=home]').uncheck();
  await potato.getByRole("button",{name:"Предложения для Картофель"}).click();
  await page.getByRole("button",{name:"Самый выгодный"}).click();
  await potato.getByRole("button",{name:"Убрать",exact:true}).click();
  assert.equal(await potato.count(),0);
  await page.getByRole("button",{name:"Убранные позиции"}).click();
  await page.getByRole("button",{name:"Вернуть",exact:true}).click();
  await page.getByRole("button",{name:"Закрыть окно"}).click();
  assert.equal(await potato.count(),1);

  await nav(page,"Меню");
  await page.getByRole("button",{name:"Состав блюда «Оливье»"}).click();
  let servings = page.locator("#recipe-servings");
  await servings.fill("3");
  await servings.press("Tab");
  await page.locator("#recipe-mode").selectOption("ready");
  assert.match(await page.locator("#recipe-ingredients").innerText(),/Оливье готовый/);
  await page.getByRole("button",{name:"Закрыть состав"}).click();
  await page.getByRole("button",{name:"Своё блюдо"}).click();
  await page.locator('[name=title]').fill("Семейный салат");
  await page.locator('[name=ingredient]').selectOption("potato");
  await page.locator('[name=amount]').fill("0.3");
  await page.getByRole("button",{name:"Сохранить рецепт"}).click();
  await page.getByRole("button",{name:"Семейный салат",exact:true}).click();
  await nav(page,"Каталог");
  await page.locator("#catalog-needed").check();
  assert.ok(await page.locator(".catalog-row").count() < 52);
  await page.locator("#catalog-needed").uncheck();
  await page.locator("#catalog-search").fill("икра кеты");
  await page.locator("[data-product=caviar] summary").click();
  assert.match(await page.locator("[data-product=caviar]").innerText(),/Путина/);

  await nav(page,"Закупки");
  await open(page,"Оптимизатор закупок");
  for (const scenario of ["cost","stores","balance","selected","time","distance"]) {
    await page.locator("#optimizer-scenario").selectOption(scenario);
    assert.ok(await page.locator("#optimizer").innerText());
  }
  await page.locator("#optimizer-scenario").selectOption("cost");
  await page.getByRole("button",{name:"Применить предложения"}).click();
  await open(page,"Карта и маршрут");
  await page.locator('[data-venue="Food City"] summary').click();
  assert.match(await page.locator('[data-venue="Food City"] [name=address]').inputValue(),/22-й километр, 10/);
  assert.match(await page.getByRole("link",{name:"Маршрут в Яндексе"}).getAttribute("href"),/rtext/);
  assert.match(await page.getByRole("link",{name:"2ГИС",exact:true}).getAttribute("href"),/^https:\/\/2gis\.ru\//);
  await open(page,"Календарь");
  const result = page.waitForEvent("download");
  await page.getByRole("button",{name:"Скачать календарь ICS"}).click();
  const calendar = await readFile(await (await result).path(),"utf8");
  assert.equal(calendar.match(/BEGIN:VEVENT/g).length,5);
  assert.match(calendar,/DTSTART;VALUE=DATE:20261227/);
  await open(page,"Поиск товара по штрихкоду");
  await page.route("https://world.openfoodfacts.org/**",route => route.fulfill({ json:{ product:{product_name:"Кукуруза тест",brands:"Тест",quantity:"340 г"} },headers:{"access-control-allow-origin":"*"} }));
  await page.locator("[name=barcode]").fill("00000000");
  await page.getByRole("button",{name:"Найти товар"}).click();
  await page.getByRole("button",{name:"Добавить покупку"}).click();

  await nav(page,"Корзина");
  await page.getByRole("button",{name:"В магазине",exact:true}).click();
  await page.locator("#shop-search").fill("Кукуруза тест");
  assert.equal(await page.locator(".cart-row").count(),1);
  await page.getByRole("button",{name:"В магазине",exact:true}).click();
  await open(page,"Форматы и резервная копия");
  for (const name of ["JSON","CSV"]) {
    const pending = page.waitForEvent("download");
    await page.getByRole("button",{name,exact:true}).click();
    const contents = await readFile(await (await pending).path());
    assert.match(contents.toString("utf8"),/Семейный салат|Кукуруза тест/);
    if (name === "JSON") {
      await page.locator("#backup-file").setInputFiles({name:"backup.json",mimeType:"application/json",buffer:contents});
      await page.getByRole("button",{name:"Восстановить",exact:true}).click();
    }
  }
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await page.locator(".cart-row").first().waitFor();
  assert.match(await page.locator("#cart-list").innerText(),/Кукуруза тест/);
  await nav(page,"Меню");
  await page.getByRole("button",{name:"Состав блюда «Цезарь с курицей»"}).click();
  await page.locator("#recipe-image").evaluate(image=>image.decode());
  await page.getByRole("button",{name:"Закрыть состав"}).click();
  await context.setOffline(false);
  assert.deepEqual(errors.get(page),[]);
  console.log("Порции, готовый салат, свой рецепт, магазин и фактическая цена, возврат, фильтры, шесть сценариев, маршруты, ICS, поиск Open Food Facts с тестовым ответом, JSON/CSV и офлайн-перезагрузка");
  await context.close();
} finally {
  await browser.close();
  await server.stop();
}
