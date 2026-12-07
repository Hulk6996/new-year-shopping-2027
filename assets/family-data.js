import { emptyState } from "./model.js";
import { normalizeState } from "./state-io.js";

const fields = ["guests","budget","travel","waste","area","scenario","transport","routeOrder","compare","fish"];
const maps = ["items","mealSettings","recipes","logistics","calendar","catalog","userOffers","stores","menuRecipes","cartGroups","groupItems"];
const fieldMaps = ["items","mealSettings","logistics","catalog","userOffers","stores","cartGroups","groupItems"];
const sets = ["selected","tasks","cards","preferred"];
const lists = ["custom","comments"];
const encode = value => encodeURIComponent(value).replace(/[!'()*]/g, character => "%" + character.charCodeAt(0).toString(16));
const own = (map, key) => Object.hasOwn(map,key);
const serialized = value => JSON.stringify(value);
export const same = (left,right) => serialized(left) === serialized(right);

export function stateRecords(state) {
  const values = new Map();
  for (const field of fields) values.set(field,{ data:state[field] });
  for (const field of sets) for (const member of state[field]) values.set(field + ":" + encode(member),{ data:true });
  for (const field of maps) for (const [member,data] of Object.entries(state[field])) {
    if (fieldMaps.includes(field)) {
      for (const [key,value] of Object.entries(data)) {
        if (value !== undefined) values.set(field + ":" + encode(member) + ":" + key,{ data:value });
      }
    } else values.set(field + ":" + encode(member),{ data });
  }
  for (const field of lists) for (const item of state[field]) {
    for (const [key,value] of Object.entries(item)) {
      if (key !== "id" && value !== undefined) values.set(field + ":" + encode(item.id) + ":" + key,{ data:value });
    }
  }
  return values;
}

export function recordsState(records) {
  const base = emptyState();
  const grouped = { custom:new Map(), comments:new Map() };
  for (const [path,wrapped] of records) {
    if (!wrapped || !own(wrapped,"data")) continue;
    const value = wrapped.data;
    const [field, encoded, property] = path.split(":");
    let member;
    try { member = decodeURIComponent(encoded || ""); } catch { continue; }
    if (["__proto__","constructor","prototype"].includes(property)) continue;
    if (!encoded && fields.includes(field)) base[field] = value;
    if (!member) continue;
    if (sets.includes(field) && value === true) base[field].push(field === "tasks" ? Number(member) : member);
    if (maps.includes(field)) {
      if (property && fieldMaps.includes(field)) {
        if (!own(base[field],member)) Object.defineProperty(base[field],member,{ value:Object.create(null), enumerable:true, configurable:true, writable:true });
        base[field][member][property] = value;
      } else if (!property) Object.defineProperty(base[field],member,{ value, enumerable:true, configurable:true, writable:true });
    }
    if (lists.includes(field) && property) {
      if (!grouped[field].has(member)) grouped[field].set(member,{ id:member });
      grouped[field].get(member)[property] = value;
    }
  }
  for (const field of lists) base[field] = [...grouped[field].values()];
  return normalizeState(base);
}

export const familyKey = "ny27-family-v1";
export const personalKey = "ny27plannerV4";

export function loadLocal(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}

export function saveLocal(key, value) {
  try { localStorage.setItem(key,JSON.stringify(value)); return true; }
  catch { return false; }
}

export function validConfig({ url,publishableKey }) {
  if (!url || !publishableKey) return false;
  try {
    const endpoint = new URL(url);
    const origin = endpoint.protocol === "https:" || endpoint.protocol === "http:" && ["localhost","127.0.0.1"].includes(endpoint.hostname);
    if (!origin || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) return false;
    if (publishableKey.startsWith("sb_publishable_")) return true;
    const body = publishableKey.split(".")[1];
    if (!body) return false;
    return JSON.parse(atob(body.replaceAll("-","+").replaceAll("_","/"))).role === "anon";
  } catch { return false; }
}

export class FamilyApi {
  constructor(config) {
    this.url = config.url.replace(/\/+$/,"");
    this.key = config.publishableKey;
    this.storage = familyKey + ":auth:" + this.url;
    this.session = loadLocal(this.storage,null);
  }

  async send(path, method, data, token) {
    const headers = { apikey:this.key };
    if (data !== undefined) headers["Content-Type"] = "application/json";
    if (token) headers.Authorization = "Bearer " + token;
    const response = await fetch(this.url + path,{ method,headers,
      body:data === undefined ? undefined : JSON.stringify(data), signal:AbortSignal.timeout(12000), cache:"no-store" });
    const text = await response.text();
    const result = text ? JSON.parse(text) : null;
    if (!response.ok) {
      const error = new Error(result?.message || result?.msg || "Ошибка сервера");
      error.status = response.status;
      error.code = result?.code;
      throw error;
    }
    return result;
  }

  async token(create = false) {
    if (this.session?.access_token && this.session.expires_at > Date.now()/1000 + 60) return this.session.access_token;
    if (this.authFlight) return this.authFlight;
    if (!this.session?.refresh_token && !create) return null;
    this.authFlight = this.getToken().finally(() => { this.authFlight = null; });
    return this.authFlight;
  }

  async getToken() {
    const old = this.session?.refresh_token;
    const fetched = old
      ? await this.send("/auth/v1/token?grant_type=refresh_token","POST",{refresh_token:old})
      : await this.send("/auth/v1/signup","POST",{data:{}});
    if (!fetched?.access_token) throw new Error("Семейный вход недоступен.");
    this.session = {
      access_token:fetched.access_token,refresh_token:fetched.refresh_token,
      expires_at:fetched.expires_at || Math.round(Date.now()/1000 + fetched.expires_in),
    };
    saveLocal(this.storage,this.session);
    return this.session.access_token;
  }

  async rpc(name,data = {}) {
    const token = await this.token();
    if (!token) throw new Error("Войдите в семейное пространство.");
    return this.send("/rest/v1/rpc/ny27_" + name,"POST",data,token);
  }
}
