import assert from "node:assert/strict";
import { chromePath, dependency, serve } from "./serve.mjs";
const { chromium } = await dependency("playwright-core","playwright-core/index.mjs");
const { default:axe } = await dependency("axe-core","axe-core/axe.js");
const server = await serve();
const browser = await chromium.launch({executablePath:chromePath,headless:true});
try {
  const page = await browser.newPage({viewport:{width:390,height:844},reducedMotion:"reduce",bypassCSP:true});
  await page.goto(server.url);
  await page.locator(".meal-card").first().waitFor();
  await page.addScriptTag({content:axe.source});
  const findings = [];
  for (const section of ["menu","smart","basket","plan","family"]) {
    await page.evaluate(id=>location.hash=id,section);
    await page.locator("#"+section).waitFor();
    if (section==="plan") await page.locator("#optimizer-scenario").waitFor({state:"attached"});
    if (section==="family") await page.locator(".family-card").waitFor();
    const result = await page.evaluate(async () => window.axe.run({runOnly:{type:"tag",values:["wcag2a","wcag2aa","wcag21a","wcag21aa"]}}));
    console.log(section + ": " + result.violations.length + " axe-core");
    findings.push(...result.violations.map(({id,nodes})=>[section,id,nodes.map(node=>node.target)]));
  }
  assert.deepEqual(findings,[]);
} finally { await browser.close(); await server.stop(); }
