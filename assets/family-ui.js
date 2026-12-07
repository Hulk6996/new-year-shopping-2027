import { supabaseConfig } from "./family-config.js";
import { meals, products } from "./data.js";
import { FamilyApi, familyKey, loadLocal, personalKey, recordsState, same, saveLocal, stateRecords, validConfig } from "./family-data.js";
import { emptyState } from "./model.js";
import { watchFamily } from "./family-realtime.js";

const roleNames = { owner:"Владелец", editor:"Редактор", viewer:"Наблюдатель" };
const errors = { invite_invalid:"Приглашение истекло, уже использовано или отозвано.", access:"Доступ к пространству изменён.",
  space_limit:"Достигнут лимит пространств.", member_limit:"Достигнут лимит участников.", invite_limit:"Отзовите старое приглашение, чтобы создать новое." };
const local = loadLocal(familyKey,{});
const localizedDate = new Intl.DateTimeFormat("ru-RU",{ dateStyle:"short", timeStyle:"short", timeZone:"Europe/Moscow" });

export function mountFamily({ state,root,escape,announce,adoptState,media }) {
  const available = validConfig(supabaseConfig);
  const api = available ? new FamilyApi(supabaseConfig) : null;
  let space = "";
  let role = "";
  let user = "";
  let spaces = [];
  let members = [];
  let invites = [];
  let history = [];
  let status = "Сохранено";
  let values = new Map();
  let queue = new Map();
  let inflight = new Set();
  let optimistic = new Map();
  let inApply = false;
  let busy = false;
  let timer;
  let deadline = Infinity;
  let syncAgain = false;
  let epoch = 0;
  let stopWatching;
  let live = false;
  let syncedRevision;
  let loadedHistory = false;
  let deferredRender = false;
  let copiedInvite = "";
  let errorAlert = "";
  let invitation = new URLSearchParams(location.hash.split("?")[1]).get("invite");
  if (invitation) window.history.replaceState(window.history.state,"","#family");
  if (!/^[\da-f]{64}$/.test(invitation || "")) invitation = "";

  function cached(id) {
    return loadLocal(familyKey + ":" + id,{});
  }
  function storeLocal() {
    if (!space) return;
    if (!saveLocal(familyKey + ":" + space,{records:[...values.values()],queue:[...queue.values()],role})) {
      status = "Ошибка локального сохранения";
    }
  }

  function apply(records) {
    inApply = true;
    try {
      const nextState = recordsState(records);
      optimistic = stateRecords(nextState);
      if (!same([...stateRecords(state)].sort(),[...optimistic].sort())) adoptState(nextState);
    } finally { inApply = false; }
  }

  function reflect() {
    const next = new Map([...values].map(([key,{value}]) => [key,value]));
    for (const [key,entry] of queue) next.set(key,entry.value);
    apply(next);
  }

  function capture(next) {
    if (!space || inApply) return;
    const updated = stateRecords(next);
    if (same([...updated].sort(),[...optimistic].sort())) return;
    if (role === "viewer") {
      announce("В этом списке у вас доступ для просмотра.");
      queueMicrotask(() => apply(optimistic));
      return;
    }
    for (const key of new Set([...optimistic.keys(), ...updated.keys()])) {
      const value = updated.get(key) ?? null;
      if (same(value,optimistic.get(key) ?? null)) continue;
      const previous = queue.get(key);
      const sending = previous && inflight.has(previous.id);
      queue.set(key,{
        key, value, id:crypto.randomUUID(), expected:previous ? previous.expected + Number(sending) : values.get(key)?.version || 0,
        conflict:Boolean(previous?.conflict),
      });
    }
    optimistic = updated;
    status = navigator.onLine ? "Синхронизация" : "Нет подключения";
    storeLocal();
    paintStatus();
    schedule(180);
  }

  function paintStatus() {
    root.querySelector("#family-status")?.replaceChildren(status);
    root.querySelector("#family-connection")?.replaceChildren(live ? "Обновления в реальном времени" : navigator.onLine ? "Периодическая проверка" : "Офлайн");
    const chip = document.querySelector(".family-indicator");
    chip?.setAttribute("data-sync",space ? status : "");
    if (chip) chip.title = space ? status : "";
  }

  function schedule(milliseconds = 0) {
    if (!space || !navigator.onLine) return;
    const when = Date.now() + milliseconds;
    if (when >= deadline) return;
    clearTimeout(timer);
    deadline = when;
    timer = setTimeout(() => {
      deadline = Infinity;
      sync();
    },milliseconds);
  }

  function followSpace() {
    stopWatching?.();
    stopWatching = undefined;
    live = false;
    if (!space || !navigator.onLine || !supabaseConfig.url.startsWith("https:")) return;
    const started = epoch;
    stopWatching = watchFamily(api,space,() => {
      if (started === epoch) schedule();
    }, connected => {
      if (started !== epoch) return;
      if (live && !connected) schedule();
      live = connected;
      paintStatus();
    });
  }

  async function sync() {
    if (!space) return;
    if (busy) { syncAgain = true; return; }
    if (!navigator.onLine) { status = "Нет подключения"; paintStatus(); return; }
    busy = true;
    const target = space;
    const started = epoch;
    try {
      const batch = [...queue.values()].filter(entry => !entry.conflict).slice(0,30);
      if (batch.length && role !== "viewer") {
        inflight = new Set(batch.map(entry => entry.id));
        const response = await api.rpc("write",{ p_space:target,p_changes:batch.map(({key,id,expected,value}) => ({key,id,expected,value})) });
        if (started !== epoch) return;
        for (const res of response) {
          const sent = batch.find(entry => entry.id === res.id);
          if (!sent) continue;
          const item = queue.get(sent.key);
          if (res.saved) {
            if (item?.id === sent.id) queue.delete(sent.key);
            values.set(sent.key,{ key:sent.key,value:sent.value,version:sent.expected+1 });
          } else {
            if (item) item.conflict = true;
            values.set(sent.key,res.record);
          }
        }
        storeLocal();
      }
      const showHistory = location.hash === "#family";
      const marker = await api.rpc("revision",{p_space:target}).catch(error => {
        if (["PGRST202","42883"].includes(error.code)) return null;
        throw error;
      });
      if (started !== epoch) return;
      if (marker && !queue.size && !batch.length && marker.revision === syncedRevision &&
          marker.role === role && loadedHistory === showHistory && status === "Сохранено") return;
      const server = await api.rpc("read",{p_space:target,p_history:showHistory});
      if (started !== epoch) return;
      syncedRevision = marker?.revision;
      loadedHistory = showHistory;
      role = server.role;
      user = server.user;
      values = new Map(server.records.map(entry => [entry.key,entry]));
      if (showHistory) ({ members, invites, history } = server);
      if (role === "viewer" && queue.size) {
        queue.clear();
        announce("Роль стала наблюдателем. Локальная очередь сброшена.");
      }
      reflect();
      status = [...queue.values()].some(entry => entry.conflict) ? "Есть конфликт" : queue.size ? "Синхронизация" : "Сохранено";
      storeLocal();
      const focused = document.activeElement;
      deferredRender = showHistory && root.contains(focused) && focused.matches("input:not([readonly]),select,textarea");
      if (showHistory && !deferredRender) render();
      else paintStatus();
    } catch (error) {
      if (started !== epoch) return;
      if (error.code === "42501" || error.message === "access") {
        // A downgraded member can still read. A removed member must stop using the cached workspace.
        const profile = await api.rpc("read",{p_space:target,p_history:false}).catch(failure => failure);
        if (started !== epoch) return;
        if (profile?.role === "viewer") {
          queue.clear();
          role = "viewer";
          status = "Сохранено";
          storeLocal();
          schedule(50);
        } else if (profile?.code === "42501" || profile?.message === "access") {
          leave();
          saveLocal(familyKey + ":" + target,null);
          await refreshSpaces().catch(() => {});
          errorAlert = "Доступ к этому списку отозван.";
          render();
        } else {
          status = navigator.onLine ? "Ошибка сохранения" : "Нет подключения";
          paintStatus();
        }
      } else {
        status = navigator.onLine ? "Ошибка сохранения" : "Нет подключения";
        paintStatus();
      }
    } finally {
      busy = false;
      inflight.clear();
      const immediate = syncAgain || started !== epoch;
      syncAgain = false;
      const more = queue.size > 30 && status === "Синхронизация";
      schedule(immediate ? 0 : more ? 350 : live ? 12000 : document.hidden ? 16000 : 2800);
    }
  }

  async function refreshSpaces() {
    if (!api?.session) return;
    spaces = await api.rpc("list");
    render();
  }

  function open(id, initial) {
    if (id === space) return;
    if (space) storeLocal();
    media?.clear();
    const cache = cached(id);
    const remote = spaces.find(entry => entry.id === id);
    space = id;
    epoch++;
    syncedRevision = undefined;
    loadedHistory = false;
    role = remote?.role || cache.role || "viewer";
    values = new Map((cache.records || []).map(entry => [entry.key,entry]));
    queue = new Map((cache.queue || []).map(entry => [entry.key,entry]));
    optimistic = new Map();
    copiedInvite = "";
    members = [];
    invites = [];
    history = [];
    status = navigator.onLine ? "Синхронизация" : "Нет подключения";
    reflect();
    if (initial) capture(initial);
    local.active = id;
    local.spaces = spaces;
    saveLocal(familyKey,local);
    render();
    followSpace();
    schedule(0);
  }

  function leave() {
    if (space) storeLocal();
    space = "";
    epoch++;
    followSpace();
    media?.clear();
    values = new Map();
    queue = new Map();
    role = "";
    local.active = "";
    saveLocal(familyKey,local);
    clearTimeout(timer);
    deadline = Infinity;
    adoptState(loadLocal(personalKey,emptyState()));
    render();
  }

  const act = async operation => {
    errorAlert = "";
    try {
      if (!available) throw new Error("Семейная база пока не подключена.");
      await operation();
    } catch (error) {
      errorAlert = errors[error.message] || (navigator.onLine ? "Действие не выполнено. Проверьте подключение и доступ." : "Нет подключения. Попробуйте позже.");
    } finally { render(); }
  };

  function showAlert() {
    return `<p class="form-warning" role="status">${escape(errorAlert)}</p>`;
  }

  const familyEvent = description => {
    const [field, encoded, prop] = description.split(":");
    const keys = { guests:"число гостей",budget:"бюджет",selected:"выбор блюда",items:"строка корзины",custom:"своя покупка",recipes:"рецепт",mealSettings:"порции или способ",tasks:"чек-лист",comments:"комментарий",logistics:"маршрут",
      catalog:"продукт каталога",userOffers:"предложение семьи",stores:"магазин",menuRecipes:"состав блюда для меню",cartGroups:"группа корзины",groupItems:"связь ингредиента с группой" };
    const aspects = { name:"название",title:"название", price:"плановая цена",actualPrice:"фактическая цена",offerKey:"предложение магазина",extra:"количество",amountOverride:"ручное количество",bought:"отметка покупки",home:"запасы дома",
      photo:"фотография",url:"ссылка",deleted:"удаление или восстановление",omitted:"удаление из корзины",excluded:"исключение из закупки" };
    let sku = "";
    try { sku = encoded ? decodeURIComponent(encoded) : ""; } catch { /* Older records may use a different key format. */ }
    const name = ["selected","mealSettings","recipes","menuRecipes"].includes(field)
      ? state.recipes[sku]?.name || meals.find(meal=>meal.id === sku)?.name
      : state.catalog[sku]?.name || state.userOffers[sku]?.title || state.cartGroups[sku]?.name ||
        state.stores[sku]?.name || (Object.hasOwn(products,sku) ? products[sku].name : sku);
    const detail = name && !/^(?:recipe|custom)-/.test(name) && !/^[\da-f-]{36}$/i.test(name) ? " · " + name : "";
    return (keys[field] || "настройки") + detail + (aspects[prop] ? " · " + aspects[prop] : "");
  };

  function render() {
    if (!available) {
      root.innerHTML = '<div class="family-card"><h2>Подключение семейной базы</h2><p>Для общего списка нужен проект Supabase. Сейчас меню, корзина и покупки сохраняются на этом устройстве.</p><p class="muted">После настройки базы здесь появятся семейные списки, приглашения и история изменений.</p></div>';
      return;
    }
    const selected = spaces.find(entry => entry.id === space);
    const commands = space ? `<div class="family-card"><h2>${escape(selected?.name || "Семейный список")}</h2><p><strong>${roleNames[role] || "Участник"}</strong> · <span id="family-status" role="status">${escape(status)}</span></p><p id="family-connection" class="muted"></p>
      <div class="action-toolbar"><a class="button" href="#basket">Открыть корзину</a><button type="button" class="button button-light" data-family="leave">Личный список</button></div>
      ${role === "viewer" ? '<p class="muted">У вас доступ для просмотра.</p>' : ""}</div>` : "";
    const picker = `<div class="family-card"><h2>Списки</h2>
      ${spaces.length ? `<div class="action-toolbar">${spaces.map(item => `<button type="button" class="chip" data-open-space="${escape(item.id)}" aria-pressed="${item.id === space}">${escape(item.name)}</button>`).join("")}</div>` : '<p class="muted">Создайте список или откройте ссылку-приглашение.</p>'}
      ${invitation ? `<form id="family-join" class="action-form"><label>Ваше имя<input name="label" maxlength="40" required></label>
        <button class="button" type="submit">Присоединиться по приглашению</button></form>` : ""}
      <details class="nested-panel"><summary>Создать семейный список</summary><form id="family-create" class="action-form">
        <label>Название списка<input name="name" maxlength="80" required></label>
        <label>Ваше имя<input name="label" maxlength="40" required></label>
        <label class="check-inline"><input name="copy" type="checkbox" ${space ? "disabled" : "checked"}> Скопировать личный список</label>
        <button class="button" type="submit">Создать список</button></form></details>
      ${showAlert()}</div>`;
    const conflicts = [...queue.values()].filter(entry => entry.conflict);
    const conflictsBox = conflicts.length ? `<div class="family-card"><h2>Конфликт изменений</h2>
      <p>Пока вы редактировали позицию, другой участник изменил то же поле.</p><ul class="plain-rows">${conflicts.map(entry => `<li><div><strong>${escape(familyEvent(entry.key))}</strong>
      <div class="action-toolbar"><button class="chip" data-conflict="mine" data-path="${escape(entry.key)}" type="button">Сохранить моё</button>
      <button class="chip" data-conflict="server" data-path="${escape(entry.key)}" type="button">Оставить общее</button></div></div></li>`).join("")}</ul></div>` : "";
    const access = !space ? "" : `<details class="notes"><summary>Участники и приглашения</summary><div>
      <ul class="plain-rows">${members.map(person => `<li><span>${escape(person.label)}${person.user === user ? " · вы" : ""}</span>
      ${role === "owner" && person.role !== "owner" ? `<label class="member-role"><span class="sr-only">Доступ для ${escape(person.label)}</span>
      <select data-member="${person.user}"><option value="editor" ${person.role === "editor" ? "selected" : ""}>Редактор</option><option value="viewer" ${person.role === "viewer" ? "selected" : ""}>Наблюдатель</option><option value="remove">Закрыть доступ</option></select></label>` : `<span>${roleNames[person.role]}</span>`}</li>`).join("")}</ul>
      ${role === "owner" ? `<form id="family-invite" class="action-form"><label>Доступ по ссылке<select name="role"><option value="editor">Редактор</option><option value="viewer">Наблюдатель</option></select></label>
      <button class="button button-light" type="submit">Создать одноразовую ссылку</button></form>
      ${copiedInvite ? `<label>Ссылка на 48 часов<input id="invite-link" type="url" readonly value="${escape(copiedInvite)}"></label><button class="button button-light" data-family="copy" type="button">Копировать ссылку</button>` : ""}
      <ul class="plain-rows">${invites.map(item => `<li><span>${roleNames[item.role]} · до ${localizedDate.format(new Date(item.expiresAt))}</span><button class="chip" data-revoke="${item.id}" type="button">Отозвать</button></li>`).join("")}</ul>` : ""}
      </div></details>`;
    const maintenance = role === "owner" ? `<details class="notes"><summary>Хранилище фотографий</summary>
      <p class="muted">Можно удалить неиспользуемые фото старше 30 дней. Фото из списка и недавней истории сохраняются.</p>
      <button class="button button-light" type="button" data-family="check-photos">Проверить хранилище</button>
      <div id="unused-photos" role="status"></div></details>` : "";
    const events = !space ? "" : `<details class="notes"><summary>История изменений</summary>
      <ul class="plain-rows">${history.length ? history.map((entry,i) => `<li><span>${escape(entry.actor)} · ${escape(familyEvent(entry.key))}<small>${localizedDate.format(new Date(entry.created_at))}</small></span>
      ${role !== "viewer" && !queue.has(entry.key) && values.get(entry.key)?.version === entry.version ?
        `<button class="chip" data-undo="${i}" type="button">Отменить</button>` : ""}</li>`).join("") : "<li>Изменений пока нет.</li>"}</ul></details>
      <details class="notes"><summary>Заметки к списку</summary><ul class="plain-rows">${state.comments.map(item => `<li>${escape(item.text)}</li>`).join("")}</ul>
      ${role !== "viewer" ? `<form class="action-form" id="family-comment"><label>Заметка<input name="comment" maxlength="400" required></label><button type="submit" class="button button-light">Добавить заметку</button></form>` : ""}</details>`;
    const expanded = [...root.querySelectorAll("details[open]")].map(el => el.querySelector("summary")?.textContent);
    root.innerHTML = commands + conflictsBox + picker + access + events + maintenance;
    for (const panel of root.querySelectorAll("details")) panel.open = expanded.includes(panel.querySelector("summary")?.textContent);
    paintStatus();
  }

  root.addEventListener("submit",event => {
    event.preventDefault();
    const form = event.target;
    const data = new FormData(form);
    if (form.id === "family-create") act(async () => {
      const initial = data.has("copy") ? structuredClone(state) : null;
      await api.token(true);
      const id = await api.rpc("create",{p_name:data.get("name").trim(),p_label:data.get("label").trim()});
      await refreshSpaces();
      open(id);
      if (initial) {
        const copy = media ? await media.copyPersonal(initial) : initial;
        if (space === id) { capture(copy); reflect(); }
      }
      announce("Семейный список создан.");
    });
    if (form.id === "family-join") act(async () => {
      await api.token(true);
      const joined = await api.rpc("join",{p_token:invitation,p_label:data.get("label").trim()});
      invitation = "";
      await refreshSpaces();
      open(joined);
      announce("Вы присоединились к списку.");
    });
    if (form.id === "family-invite") act(async () => {
      const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2,"0")).join("");
      await api.rpc("invite",{p_space:space,p_token:token,p_role:data.get("role")});
      const invite = new URL(location.pathname,location.origin);
      invite.hash = "family?invite=" + token;
      copiedInvite = invite.href;
      schedule(0);
    });
    if (form.id === "family-comment") {
      const message = data.get("comment").trim();
      if (!message) return;
      state.comments = [...state.comments,{id:crypto.randomUUID(),text:message}].slice(-120);
      capture(state);
      render();
    }
  });
  root.addEventListener("change",({target}) => {
    if (!target.dataset.member) return;
    act(async () => {
      await api.rpc("member_access",{p_space:space,p_user:target.dataset.member,p_role:target.value});
      schedule(0);
    });
  });
  root.addEventListener("focusout", () => {
    queueMicrotask(() => {
      const focused = document.activeElement;
      if (deferredRender && !(root.contains(focused) && focused.matches("input:not([readonly]),select,textarea"))) {
        deferredRender = false;
        if (location.hash === "#family") render();
      }
    });
  });
  root.addEventListener("click",event => {
    const button = event.target.closest("[data-family],[data-open-space],[data-revoke],[data-conflict],[data-undo]");
    if (!button) return;
    const info = button.dataset;
    if (info.openSpace) open(info.openSpace);
    if (info.family === "leave") leave();
    if (info.family === "check-photos") {
      const target = space;
      const panel = root.querySelector("#unused-photos");
      button.disabled = true;
      api.rpc("unused_photos",{p_space:target}).then(paths => {
        if (target !== space || !panel.isConnected) return;
        panel.textContent = paths.length ? "Фото для удаления: " + paths.length + "." : "Лишних фотографий нет.";
        if (!paths.length) return;
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "button button-light";
        remove.textContent = "Удалить эти фотографии";
        remove.addEventListener("click", async () => {
          if (target !== space || role !== "owner") return;
          remove.disabled = true;
          try {
            const removed = await api.send("/storage/v1/object/ny27-family-photos","DELETE",{prefixes:paths},await api.token());
            panel.textContent = "Удалено фото: " + (Array.isArray(removed) ? removed.length : 0) + ".";
          } catch { panel.textContent = "Удаление не выполнено. Повторите проверку позже."; }
        });
        panel.append(" ",remove);
      }).catch(() => {
        if (target === space) panel.textContent = "Хранилище недоступно.";
      }).finally(() => { button.disabled = false; });
    }
    if (info.family === "copy") {
      const attempt = navigator.clipboard ? navigator.clipboard.writeText(copiedInvite) : Promise.reject();
      attempt.then(() => announce("Приглашение скопировано.")).catch(() => {
        root.querySelector("#invite-link")?.select();
        announce("Выделили ссылку для копирования.");
      });
    }
    if (info.revoke) act(async () => {
      await api.rpc("revoke",{p_space:space,p_invite:info.revoke});
      copiedInvite = "";
      invites = invites.filter(item => item.id !== info.revoke);
      schedule(0);
    });
    if (info.conflict) {
      const entry = queue.get(info.path);
      if (!entry) return;
      queue.delete(entry.key);
      if (info.conflict === "mine") queue.set(entry.key,{...entry,id:crypto.randomUUID(),conflict:false,expected:values.get(entry.key)?.version || 0});
      reflect();
      storeLocal();
      render();
      schedule(0);
    }
    if (info.undo !== undefined && role !== "viewer") {
      const entry = history[Number(info.undo)];
      if (entry && values.get(entry.key)?.version === entry.version && !queue.has(entry.key)) {
        queue.set(entry.key,{ key:entry.key,value:entry.previous,id:crypto.randomUUID(),expected:entry.version });
        reflect();
        storeLocal();
        schedule(0);
      }
    }
  });

  window.addEventListener("online",() => { followSpace(); schedule(0); });
  window.addEventListener("offline",() => {
    followSpace();
    if (space) { status = "Нет подключения"; paintStatus(); }
  });
  window.addEventListener("pagehide",() => {
    stopWatching?.();
    stopWatching = undefined;
    live = false;
  });
  window.addEventListener("pageshow",event => {
    if (event.persisted) { followSpace(); schedule(0); }
  });
  window.addEventListener("hashchange",() => {
    if (location.hash === "#family") {
      render();
      schedule(0);
    }
  });
  document.addEventListener("visibilitychange",() => { if (!document.hidden) schedule(0); });

  return { get active() { return Boolean(space); }, get space() { return space; }, api,
    get canEdit() { return !space || role !== "viewer"; }, capture, start() {
    if (!api) { render(); return; }
    spaces = local.spaces || [];
    if (!invitation && local.active) open(local.active);
    else render();
    return refreshSpaces().catch(() => paintStatus());
  } };
}
