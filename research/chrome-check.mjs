import { writeFile } from "node:fs/promises";
import { products } from "../assets/data.js";
import { chromePath, dependency } from "../tests/serve.mjs";
import { retailers } from "./coverage.mjs";

const { chromium } = await dependency("playwright-core","playwright-core/index.mjs");
const cards = [...new Set(Object.values(products).flatMap(product=>product.offers.filter(offer=>offer.sourceType==="card").map(offer=>offer.url)))];
const points = [...retailers.map(([seller,url])=>({seller,url,type:"retailer"})), ...cards.map(url=>({url,type:"card"}))];
const browser = await chromium.launch({executablePath:chromePath,headless:true});
const context = await browser.newContext({locale:"ru-RU"});
const output = [];
try {
  for (let index=0;index<points.length;index+=5) await Promise.all(points.slice(index,index+5).map(async item=>{
    const page = await context.newPage();
    try {
      const response = await page.goto(item.url,{waitUntil:"domcontentloaded",timeout:9500});
      const heading = (await page.locator("h1").first().textContent({timeout:900}).catch(()=>null))?.trim()?.slice(0,200);
      output.push({...item,status:response?.status(),title:(await page.title()).slice(0,200),heading});
    } catch (error) {
      output.push({...item,error:error.message.split("\n")[0].slice(0,150)});
    } finally { await page.close(); }
  }));
} finally { await browser.close(); }
output.sort((a,b)=>a.type.localeCompare(b.type) || a.url.localeCompare(b.url));
if (process.argv.includes("--write")) {
  const relative = new URL("chrome-2026-12-07.json",import.meta.url);
  await writeFile(relative,JSON.stringify(output,null,2) + "\n","utf8");
}
const summarize = type => {
  const rows = output.filter(row=>row.type===type);
  return {attempted:rows.length,http200:rows.filter(row=>row.status===200).length,heading:rows.filter(row=>row.heading).length};
};
console.log(JSON.stringify({retailers:summarize("retailer"),cards:summarize("card")}));
