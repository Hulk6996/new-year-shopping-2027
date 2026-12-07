import { photoRef, safeLink } from "./library.js";

const inputLimit = 15 * 1024 * 1024;
const photoLimit = 512 * 1024;
const bucket = "ny27-family-photos";
const format = async blob => {
  const b = new Uint8Array(await blob.slice(0,12).arrayBuffer());
  const marks = [...b].map(value=>String.fromCharCode(value)).join("");
  if (b[0] === 255 && b[1] === 216 && b[2] === 255) return "image/jpeg";
  if (marks.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (marks.startsWith("RIFF") && marks.slice(8,12) === "WEBP") return "image/webp";
  return "";
};

let personal;
function database() {
  personal ||= new Promise((resolve,reject) => {
    const request = indexedDB.open("ny27-photos",1);
    request.onupgradeneeded = () => request.result.createObjectStore("images");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error("Локальное хранилище фото недоступно."));
  }).catch(error => { personal = null; throw error; });
  return personal;
}

async function personalPhoto(id, blob) {
  const db = await database();
  return new Promise((resolve,reject) => {
    const transaction = db.transaction("images",blob ? "readwrite" : "readonly");
    const store = transaction.objectStore("images");
    const request = blob ? store.put(blob,id) : store.get(id);
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = transaction.onabort = () => reject(new Error("Локальное фото не удалось сохранить или прочитать."));
  });
}

function canvasBlob(canvas, quality) {
  return new Promise((resolve,reject) => canvas.toBlob(blob => {
    if (blob?.type === "image/webp") resolve(blob);
    else reject(new Error("Этот браузер не сохраняет WebP. Выберите современный Chrome, Safari или Edge."));
  },"image/webp",quality));
}

export async function fetchPhotoInput(url) {
  const link = safeLink(url);
  if (!link) throw new Error("Введите прямую HTTPS-ссылку на JPEG, PNG или WebP.");
  const response = await fetch(link,{ mode:"cors", credentials:"omit", redirect:"error", signal:AbortSignal.timeout(12000), referrerPolicy:"no-referrer" })
    .catch(() => { throw new Error("Сайт ограничивает загрузку фото по ссылке. Выберите файл из галереи."); });
  if (!response.ok || !response.body) throw new Error("По ссылке не удалось получить изображение.");
  const reader = response.body.getReader();
  const parts = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > inputLimit) throw new Error("Изображение больше 15 МБ.");
      parts.push(value);
    }
  } finally { await reader.cancel().catch(() => {}); }
  return new Blob(parts);
}

export async function decodePhoto(blob) {
  if (!blob?.size || blob.size > inputLimit) throw new Error("Выберите изображение размером до 15 МБ.");
  const mime = await format(blob);
  if (!mime) throw new Error("Поддерживаются настоящие изображения JPEG, PNG и WebP.");
  const pixels = await createImageBitmap(blob.slice(0,blob.size,mime)).catch(()=>null);
  if (!pixels) throw new Error("Файл изображения повреждён.");
  if (pixels.width * pixels.height > 42000000 || pixels.width < 8 || pixels.height < 8) {
    pixels.close();
    throw new Error("Размер изображения должен быть от 8 пикселей и до 42 мегапикселей.");
  }
  return pixels;
}

export function paintCrop(canvas, bitmap, { zoom = 1, x = 50, y = 50 } = {}) {
  const side = Math.min(bitmap.width,bitmap.height) / zoom;
  const dx = (bitmap.width - side) * (x / 100);
  const dy = (bitmap.height - side) * (y / 100);
  const context = canvas.getContext("2d",{alpha:false});
  context.fillStyle = "#f8f6f0";
  context.fillRect(0,0,canvas.width,canvas.height);
  context.drawImage(bitmap,dx,dy,side,side,0,0,canvas.width,canvas.height);
}

export async function compressCrop(bitmap, options) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = Math.min(960,Math.max(240,Math.round(Math.min(bitmap.width,bitmap.height) / (options.zoom || 1))));
  paintCrop(canvas,bitmap,options);
  let result = await canvasBlob(canvas,.84);
  if (result.size > photoLimit) result = await canvasBlob(canvas,.67);
  if (result.size > photoLimit) throw new Error("Фото после сжатия больше 512 КБ. Увеличьте масштаб обрезки или выберите другое изображение.");
  return result;
}

export function createPhotos(access) {
  const cache = new Map();
  const pending = new Map();
  const localKey = ref => ref.scope + "/" + ref.id;
  const visible = ref => ref.scope === "personal" ? !access()?.space : access()?.space === ref.scope;

  async function remote(ref, token, blob) {
    const connection = access();
    if (!connection?.api || connection.space !== ref.scope) throw new Error("Фото доступно в его семейном списке.");
    const body = blob ? new FormData() : undefined;
    if (blob) body.append("file",blob,ref.id + ".webp");
    const path = "/storage/v1/object/" + (blob ? "" : "authenticated/") + bucket + "/" + ref.scope + "/" + ref.id + ".webp";
    const response = await fetch(connection.api.url + path,{
      method:blob ? "POST" : "GET",
      headers:{ apikey:connection.api.key, Authorization:"Bearer " + token, ...(blob ? { "x-upsert":"false" } : {}) },
      body, cache:"no-store", credentials:"omit", signal:AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error(blob ? "Загрузка фото не удалась. Проверьте сеть и доступ к хранилищу." : "Фото недоступно.");
    return blob ? null : response.blob();
  }

  async function save(blob, scope = access()?.space || "personal") {
    if (!(blob?.size <= photoLimit) || await format(blob) !== "image/webp") throw new Error("Нужен сжатый WebP до 512 КБ.");
    const ref = { id:crypto.randomUUID(),scope };
    if (scope === "personal") await personalPhoto(ref.id,blob);
    else {
      const connection = access();
      if (!connection?.canEdit || !navigator.onLine || connection.space !== scope) throw new Error("Для загрузки семейного фото нужны права редактора и подключение.");
      await remote(ref,await connection.api.token(),blob);
    }
    return ref;
  }

  async function get(ref) {
    if (!visible(ref)) throw new Error("Фото недоступно в текущем списке.");
    const blob = ref.scope === "personal" ? await personalPhoto(ref.id) : await remote(ref,await access()?.api.token());
    if (!blob || blob.size > photoLimit || await format(blob) !== "image/webp" || !visible(ref)) throw new Error("Фото отсутствует или повреждено.");
    return blob.slice(0,blob.size,"image/webp");
  }

  const observer = new IntersectionObserver(entries => {
    for (const {target,isIntersecting} of entries) if (isIntersecting) {
      observer.unobserve(target);
      for (const image of target.querySelectorAll("img[data-photo]")) show(image);
    }
  },{rootMargin:"160px"});

  async function show(image) {
    const ref = photoRef({ id:image.dataset.photo,scope:image.dataset.scope });
    if (!ref || !visible(ref)) return;
    const key = localKey(ref);
    try {
      if (!cache.has(key) && !pending.has(key)) {
        const job = get(ref).then(blob => { cache.set(key,URL.createObjectURL(blob)); }).finally(()=>pending.delete(key));
        pending.set(key,job);
      }
      await pending.get(key);
      if (image.isConnected && visible(ref) && cache.has(key)) {
        image.src = cache.get(key);
        image.hidden = false;
        image.parentElement?.querySelector("[data-photo-placeholder]")?.setAttribute("hidden","");
      }
    } catch { /* The same labelled tile still works when an image is unavailable. */ }
  }

  return {
    save,
    hydrate(root = document) {
      for (const image of root.querySelectorAll("img[data-photo]")) observer.observe(image.parentElement);
    },
    clear() {
      observer.disconnect();
      for (const src of cache.values()) URL.revokeObjectURL(src);
      cache.clear();
    },
    async copyPersonal(source) {
      const clones = new Map();
      const next = structuredClone(source);
      for (const row of [...Object.values(next.catalog),...Object.values(next.userOffers),...Object.values(next.recipes),...Object.values(next.items),...next.custom]) {
        if (row.photo?.scope !== "personal") continue;
        const id = row.photo.id;
        if (!clones.has(id)) {
          const blob = await personalPhoto(id);
          clones.set(id,blob ? await save(blob) : null);
        }
        row.photo = clones.get(id);
      }
      return next;
    },
  };
}

export function photoMarkup(ref, css = "") {
  const image = photoRef(ref);
  return image ? '<img class="' + css + '" data-photo="' + image.id + '" data-scope="' + image.scope + '" alt="" width="128" height="128" decoding="async" hidden>' : "";
}
