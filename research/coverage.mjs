import { writeFile } from "node:fs/promises";
import { products } from "../assets/data.js";
import { quoteStatus } from "../assets/model.js";

export const retailers = [
  ["Пятёрочка","https://5ka.ru/catalog/"],
  ["Магнит","https://magnit.ru/catalog/"],
  ["Перекрёсток","https://www.perekrestok.ru/catalog"],
  ["Дикси","https://dixy.ru/"],
  ["Чижик","https://chizhik.club/catalog/"],
  ["Ярче!","https://yarcheplus.ru/"],
  ["Лента","https://lenta.com/"],
  ["Ашан","https://www.auchan.ru/"],
  ["О’КЕЙ","https://www.okeydostavka.ru/"],
  ["Глобус","https://www.globus.ru/"],
  ["METRO","https://online.metro-cc.ru/"],
  ["ВкусВилл","https://vkusvill.ru/goods/"],
  ["Food City","https://foodcity.ru/"],
  ["Едадил","https://edadeal.ru/"],
];

const cell = value => '"' + String(value ?? "").replaceAll('"','""') + '"';
const csv = rows => "\ufeff" + rows.map(row => row.map(cell).join(";")).join("\r\n") + "\r\n";
const productsList = Object.values(products);
const status = { published:"цена",archive:"архив",market:"ориентир",unavailable:"нет подтверждённой цены",stale:"проверить снова",future:"будущая акция" };
const lookupDay = "2026-12-07";
const vendorCoverage = (product, store) => {
  const values = product.offers.filter(offer => offer.store === store);
  if (!values.length) return "нет сопоставимого предложения в выборке";
  return values.map(offer => status[quoteStatus(offer,lookupDay)] + (offer.price == null ? "" : " " + offer.price) + (offer.range ? " " + offer.range : "")).join(" | ");
};
const coverage = [
  ["ID продукта","Продукт","Единица","Категория",...retailers.map(([store])=>store)],
  ...productsList.map(product => [product.id,product.name,product.unit,product.category,...retailers.map(([store])=>vendorCoverage(product,store))]),
];
const stock = productsList.flatMap(product => product.offers.map(offer => ({ product,offer })));
const offers = [
  ["ID продукта","Продукт","Ключ предложения","Магазин","Товар","Фасовка","Единица","Цена","Обычная цена",
    "Тип","Условие","Минимум для акции","Наличие","Производитель","Дата проверки","С даты","До даты","Регион","Тип источника","Ссылка","Примечание"],
  ...stock.map(({product,offer})=>[product.id,product.name,offer.key,offer.store,offer.title,offer.pack ?? offer.size,product.unit,offer.price,
    offer.regularPrice,quoteStatus(offer,lookupDay),offer.condition,offer.minQuantity,offer.availability,offer.maker,offer.checkedAt,offer.validFrom,
    offer.validTo,offer.region,offer.sourceType,offer.url,offer.note]),
];
if (process.argv.includes("--write")) {
  await writeFile(new URL("coverage-2026-12-07.csv",import.meta.url), csv(coverage));
  await writeFile(new URL("offers-2026-12-07.csv",import.meta.url), csv(offers));
}
console.log(JSON.stringify({ date:lookupDay, products:productsList.length, records:stock.length,
  prices:stock.filter(({offer})=>quoteStatus(offer,lookupDay)==="published").length,
  productsWithPrice:productsList.filter(product=>product.offers.some(offer=>quoteStatus(offer,lookupDay)==="published")).length,
  directCards:new Set(stock.filter(({offer})=>offer.sourceType==="card").map(({offer})=>offer.url)).size,
  investigated:retailers.length,
}));
