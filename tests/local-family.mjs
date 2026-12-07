import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dependency } from "./serve.mjs";

export async function testDatabase() {
  const { PGlite } = await dependency("@electric-sql/pglite","@electric-sql/pglite/dist/index.js");
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create schema auth; create schema storage;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid; $$;
    grant usage on schema auth to authenticated, anon;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(bucket_id text references storage.buckets,name text,created_at timestamptz not null default now(),primary key(bucket_id,name));
    alter table storage.objects enable row level security;
    grant usage on schema storage to authenticated;
    grant select,insert,delete on storage.objects to authenticated;`);
  for (const migration of ["202612070001_family.sql","202612070002_family_photos.sql","202612070003_family_realtime.sql","202612070004_family_integrity.sql"]) {
    await db.exec(await readFile(new URL("../supabase/migrations/" + migration,import.meta.url),"utf8"));
  }
  return db;
}

const args = {
  create:["p_name","p_label"], list:[], read:["p_space","p_history"], invite:["p_space","p_token","p_role"],
  join:["p_token","p_label"], revoke:["p_space","p_invite"], member_access:["p_space","p_user","p_role"], write:["p_space","p_changes"],
  revision:["p_space"], unused_photos:["p_space"],
};

export async function createLocalFamily() {
  const db = await testDatabase();
  const sessions = new Map();
  const blobs = new Map();
  const member = (uid,operation) => db.transaction(async connection => {
    await connection.exec("set local role authenticated");
    await connection.query("select set_config('request.jwt.claim.sub',$1,true)",[uid]);
    return operation(connection);
  });
  async function storage(request,response) {
    const uid = sessions.get(request.headers.authorization?.replace(/^Bearer /,""));
    if (!uid) { response.writeHead(401).end(); return true; }
    const [,path] = request.url.match(/^\/storage\/v1\/object\/(?:authenticated\/)?ny27-family-photos\/(.+)$/) || [];
    if (!path) { response.writeHead(404).end(); return true; }
    try {
      if (request.method === "POST") {
        const parts = [];
        for await (const chunk of request) parts.push(chunk);
        const data = await new Request("http://local.invalid",{method:"POST",
          headers:{"content-type":request.headers["content-type"]},body:Buffer.concat(parts)}).formData();
        const file = [...data.values()].find(value=>value instanceof Blob);
        if (!file || file.type !== "image/webp" || file.size > 524288) { response.writeHead(400).end(); return true; }
        await member(uid,connection=>connection.query("insert into storage.objects values ('ny27-family-photos',$1)",[path]));
        blobs.set(path,Buffer.from(await file.arrayBuffer()));
        response.writeHead(200,{"Content-Type":"application/json"}).end(JSON.stringify({Key:path}));
      } else if (request.method === "GET") {
        const result = await member(uid,connection=>connection.query(
          "select name from storage.objects where bucket_id='ny27-family-photos' and name=$1",[path]));
        if (!result.rows.length || !blobs.has(path)) response.writeHead(403).end();
        else response.writeHead(200,{"Content-Type":"image/webp","Cache-Control":"no-store"}).end(blobs.get(path));
      } else response.writeHead(405).end();
    } catch (error) { response.writeHead(error.code === "42501" ? 403 : 400).end(); }
    return true;
  }
  async function handle(request,response,url) {
    if (url.pathname.startsWith("/storage/v1/object/")) return storage(request,response);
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
      const result = await member(uid,connection => {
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
