import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dependency } from "./serve.mjs";

export async function testDatabase() {
  const { PGlite } = await dependency("@electric-sql/pglite","@electric-sql/pglite/dist/index.js");
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid; $$;
    grant usage on schema auth to authenticated, anon;`);
  const raw = await readFile(new URL("../supabase/migrations/202612070001_family.sql",import.meta.url),"utf8");
  await db.exec(raw);
  return db;
}

const args = {
  create:["p_name","p_label"], list:[], read:["p_space","p_history"], invite:["p_space","p_token","p_role"],
  join:["p_token","p_label"], revoke:["p_space","p_invite"], member_access:["p_space","p_user","p_role"], write:["p_space","p_changes"],
};

export async function createLocalFamily() {
  const db = await testDatabase();
  const sessions = new Map();
  async function handle(request,response,url) {
    if (!url.pathname.startsWith("/auth/v1/") && !url.pathname.startsWith("/rest/v1/rpc/")) return false;
    const respond = (status,value) => response.writeHead(status,{"Content-Type":"application/json"}).end(JSON.stringify(value));
    let payload = "";
    for await (const chunk of request) payload += chunk;
    const body = payload ? JSON.parse(payload) : {};
    if (url.pathname === "/auth/v1/signup") {
      const uid = randomUUID();
      const session = randomUUID();
      await db.query("insert into auth.users(id) values($1)",[uid]);
      sessions.set(session,uid);
      respond(200,{access_token:session,refresh_token:session,expires_in:86400});
      return true;
    }
    const token = request.headers.authorization?.replace(/^Bearer /,"") || body.refresh_token;
    const uid = sessions.get(token);
    const operation = url.pathname.split("/").at(-1).slice(5);
    if (!uid || !Object.hasOwn(args,operation)) { respond(401,{code:"42501",message:"access"}); return true; }
    try {
      const result = await db.transaction(async connection => {
        await connection.exec("set local role authenticated");
        await connection.query("select set_config('request.jwt.claim.sub',$1,true)",[uid]);
        const values = args[operation].map(key => key === "p_changes" ? JSON.stringify(body[key]) : body[key]);
        const sql = "select public.ny27_" + operation + "(" + values.map((_,i) => "$"+(i+1)).join(",") + ") as data";
        return connection.query(sql,values);
      });
      respond(200,result.rows[0].data);
    } catch(error) {
      respond(error.code === "42501" ? 403 : 400,{message:error.message,code:error.code});
    }
    return true;
  }
  return { handle, close:() => db.close() };
}
