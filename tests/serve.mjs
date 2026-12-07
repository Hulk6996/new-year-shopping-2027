import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../",import.meta.url));
const types = Object.fromEntries([
  [".html","text/html; charset=utf-8"],[".js","text/javascript; charset=utf-8"],[".css","text/css; charset=utf-8"],
  [".webp","image/webp"],[".svg","image/svg+xml"],[".png","image/png"],[".woff2","font/woff2"],
  [".webmanifest","application/manifest+json"],
]);
export const chromePath = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const qaRoot = process.env.NY27_QA_DEPS;
export async function dependency(name, file) {
  try { return await import(name); }
  catch (error) {
    if (!qaRoot) throw error;
    return import(new URL(file, new URL("file:///" + qaRoot.replaceAll("\\","/").replace(/\/$/,"") + "/")).href);
  }
}

export async function serve({before = "",api,port = 0} = {}) {
  const virtual = "/new-year-shopping-2027/";
  let address;
  const read = before ? filename => execFileSync("git",["show",before + ":" + filename],{cwd:root,maxBuffer:2e6,stdio:["ignore","pipe","ignore"]})
    : filename => readFile(path.join(root,filename));
  const server = http.createServer(async (req,res) => {
    try {
      const url = new URL(req.url,"http://127.0.0.1");
      if (api && await api(req,res,url)) return;
      if (!url.pathname.startsWith(virtual)) { res.writeHead(404).end(); return; }
      const filename = url.pathname.slice(virtual.length) || "index.html";
      if (!/^[\w.\-/]+$/.test(filename) || filename.includes("..")) { res.writeHead(404).end(); return; }
      let contents;
      if (api && filename === "assets/family-config.js") contents = "export const supabaseConfig = " + JSON.stringify({url:address,publishableKey:"sb_publishable_localfixture"});
      else contents = await read(filename);
      res.writeHead(200,{"Content-Type":types[path.extname(filename)] || "application/octet-stream"});
      res.end(contents);
    } catch { if (!res.headersSent) res.statusCode = 404; res.end(); }
  });
  await new Promise(resolve => server.listen(port,"127.0.0.1",resolve));
  address = "http://127.0.0.1:" + server.address().port;
  return { url:address + virtual, stop:() => new Promise(resolve => server.close(resolve)) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = await serve({before:process.argv.includes("--baseline") ? "3974f06" : "",port:Number(process.env.NY27_PORT || 4177)});
  console.log(server.url);
}
