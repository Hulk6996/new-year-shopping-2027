import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromePath, dependency,serve } from "./serve.mjs";

const { default:lighthouse } = await dependency("lighthouse","lighthouse/core/index.js");
const { launch } = await dependency("chrome-launcher","chrome-launcher/dist/index.js");
const output = process.env.NY27_ARTIFACTS;
if (output) await mkdir(output,{recursive:true});
for (const [label,revision] of [["before",process.env.NY27_LIGHTHOUSE_BASELINE || "3974f06"],["after",""]]) {
  const server = await serve({before:revision});
  const chrome = await launch({chromePath,chromeFlags:["--headless=new","--disable-gpu","--no-first-run"]});
  try {
    const { lhr,report } = await lighthouse(server.url,{ port:chrome.port,output:"json",logLevel:"error",
      onlyCategories:["performance","accessibility","best-practices","seo"] });
    const grades = Object.fromEntries(Object.entries(lhr.categories).map(([id,result])=>[id,Math.round(100*result.score)]));
    const metrics = Object.fromEntries(["first-contentful-paint","largest-contentful-paint","total-blocking-time","cumulative-layout-shift","total-byte-weight"]
      .map(id => [id, lhr.audits[id].displayValue]));
    const findings = Object.values(lhr.audits).filter(audit => audit.score !== 1 && audit.score != null &&
      (audit.scoreDisplayMode === "binary" || audit.scoreDisplayMode === "numeric")).map(item=>[item.id,item.displayValue]).slice(0,30);
    console.log(JSON.stringify({label,grades,metrics,findings}));
    if (output) await writeFile(path.join(output,"ny27-lighthouse-"+label+".json"),report);
  } finally { await chrome.kill(); await server.stop(); }
}
