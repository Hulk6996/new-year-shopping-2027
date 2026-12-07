import { products, stages } from "./data.js";
import { cleanNumber, purchaseDate, purchaseLines, totals } from "./model.js";
import { calendarEvents, optimize, scenarioLabels } from "./planner.js";
import { asIcs } from "./state-io.js";

const foodCity = "Москва, Калужское шоссе, 22-й километр, 10";
const foodCityHours = "ТЦ 06:00–21:00 · Кросс-доки 02:00–18:00";
const stores = [...new Set(Object.values(products).flatMap(product => product.offers.map(offer => offer.store)))].sort((a,b) => a.localeCompare(b,"ru"));
const OFF = "https://world.openfoodfacts.org/api/v2/product/";
function groupBy(rows, keyOf) {
  const grouped = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    if (!grouped.has(key)) grouped.set(key,[]);
    grouped.get(key).push(row);
  }
  return grouped;
}

export function mountPlan(ui) {
  const { state, escape, byId, option, formatPrice, updateCart, announce, showAction, download, shareList, shoppingText } = ui;
  const shopping = byId("shopping-plan");
  const optimizer = byId("optimizer");
  const maps = byId("maps-panel");
  const calendar = byId("calendar-panel");
  const barcode = byId("barcode-panel");
  let liveLines = [];
  let groups = [];
  let groupLinks = [];
  let origin = "";
  let pendingProduct;
  let media;
  let detectTimer;
  let task;
  const percent = amount => amount ? Math.round(amount * 100) / 100 : 0;
  const tip = (value, label) => value == null ? "" : " · " + percent(value) + " " + label;
  const venue = (store, logistics) => logistics?.address || (store === "Food City" ? foodCity : "");
  const mapSearch = (store, provider) => {
    const query = venue(store,state.logistics[store]) || ("Москва " + state.area + " " + store);
    return provider === "2gis" ? "https://2gis.ru/moscow/search/" + encodeURIComponent(query)
      : "https://yandex.ru/maps/213/moscow/?" + new URLSearchParams({ text:query });
  };
  const names = {cost:"Сумма товаров по подходящим упаковкам.",stores:"Сначала число магазинов, затем расходы.",balance:"Товары + дорога + 100 ₽ за каждую остановку.",
    selected:"Доступны предложения отмеченных магазинов.",time:"Сумма введённых минут по магазинам.",distance:"Сумма введённых километров по магазинам."};

  function renderShopping() {
    groups = [];
    const stageOrder = [...Object.keys(stages), ""];
    for (const stage of stageOrder) {
      const byStore = groupBy(liveLines.filter(line => (line.stage || "") === stage), line => line.store || "Без выбранного магазина");
      for (const [store, lines] of byStore) for (const [date, selection] of groupBy(lines,line => line.date || "")) {
        groups.push({ stage, store, date, lines:selection });
      }
    }
    shopping.innerHTML = groups.length ? `<div class="group-list">${groups.map(({ stage,store,date,lines },i) => {
      const amount = totals(lines,state);
      const done = lines.filter(line => line.bought || line.home).length;
      return `<details class="nested-panel"><summary><span>${escape(store)}<small>${purchaseDate({stage,date})} · ${done} из ${lines.length}</small></span><strong>${formatPrice(amount.sum)}</strong></summary>
        <div><p class="muted">Осталось ${lines.length - done} · Фактически ${formatPrice(amount.actual)}${amount.unknown ? " · Без цены: " + amount.unknown : ""}</p>
        <ul class="plain-rows">${lines.map(line => `<li><span>${line.bought || line.home ? "✓ " : ""}${escape(line.name)}</span><span>${line.total == null ? "Без цены" : formatPrice(line.total)}</span></li>`).join("")}</ul>
        <div class="action-toolbar"><button type="button" class="button button-light" data-group-share="${i}">Поделиться</button><button type="button" class="button button-light" data-group-open="${i}">В магазине</button></div></div></details>`;
    }).join("")}</div>` : '<p class="muted">Добавьте блюда или продукты, чтобы получить списки по магазинам.</p>';
  }

  function renderOptions() {
    const selected = state.scenario;
    const plans = Object.entries(scenarioLabels).map(([id,label]) => ({ id,label,...optimize(state,id) }));
    const current = plans.find(plan => plan.id === selected);
    const group = groupBy(current?.picks || [], pick => pick.store);
    optimizer.innerHTML = `<label>Сценарий<select id="optimizer-scenario">${Object.entries(scenarioLabels).map(([id,label]) => option(id,label,id === selected)).join("")}</select></label>
      <p class="muted plan-hint">${names[selected]}</p>
      ${current?.routeMissing ? '<p class="empty">Добавьте измеренные расстояния или время в разделе «Карта и маршрут» для всех нужных покупок.</p>' : ""}
      <ul class="plain-rows plan-scores">${plans.map(plan => `<li><span>${plan.label}</span><strong>${plan.routeMissing || !plan.picks.length ? "—" : formatPrice(plan.total + plan.transport) + " · " + plan.visited.length + " маг."}</strong></li>`).join("")}</ul>
      ${current?.unknown.length ? `<p class="muted">Без сопоставимого предложения: ${current.unknown.length} (${current.unknown.slice(0,4).map(line => escape(line.name)).join(", ")}${current.unknown.length > 4 ? "…" : ""}).</p>` : ""}
      ${group.size && !current.routeMissing ? `<p class="muted">Товары ${formatPrice(current.total)} · Дорога ${formatPrice(current.transport)}${tip(current.minutes,"мин")}${tip(current.distance,"км")}. Оценка по введённым данным.</p>
      <ul class="plain-rows">${[...group].map(([store,rows]) => `<li><span>${escape(store)} · ${rows.length}</span><strong>${formatPrice(rows.reduce((sum,row) => sum + row.total,0))}</strong></li>`).join("")}</ul>
      <button class="button" type="button" id="optimizer-apply">Применить предложения</button>` : ""}
      <details class="nested-panel"><summary>Любимые магазины и карты</summary><div class="store-choice">
        ${stores.map(store => `<div><span>${escape(store)}</span><label class="check-inline"><input type="checkbox" data-choice="preferred" value="${escape(store)}" ${state.preferred.includes(store) ? "checked" : ""}> Мой магазин</label>
        <label class="check-inline"><input type="checkbox" data-choice="cards" value="${escape(store)}" ${state.cards.includes(store) ? "checked" : ""}> Есть карта</label></div>`).join("")}
      </div></details>`;
    optimizer.querySelector("#optimizer-apply")?.addEventListener("click",() => {
      for (const choice of current.picks) {
        const previous = state.items[choice.id] || {};
        state.items[choice.id] = { ...previous, price:undefined, offerKey:choice.offer.key };
      }
      const next = new Set(current.visited);
      state.routeOrder = [...state.routeOrder.filter(store => next.delete(store)), ...next];
      updateCart();
      announce("Предложения добавлены в корзину.");
    });
  }

  function renderMaps() {
    const preserved = new Set([...maps.querySelectorAll("details[open][data-venue]")].map(node => node.dataset.venue));
    const assigned = groupBy(liveLines.filter(line => line.store && !line.home), line => line.store);
    const listed = new Set([...assigned.keys(),"Food City",...Object.keys(state.logistics)]);
    const order = [...state.routeOrder.filter(store => listed.delete(store)), ...listed];
    groupLinks = order.filter(store => !state.logistics[store]?.excluded).map(store => venue(store,state.logistics[store])).filter(Boolean);
    const points = [origin || (state.area ? "Москва " + state.area : ""), ...groupLinks];
    const yandex = "https://yandex.ru/maps/213/moscow/?" + new URLSearchParams({rtext:points.join("~"),rtt:state.transport});
    maps.innerHTML = `<div class="filter-grid"><label>Район или старт<input name="area" maxlength="100" value="${escape(state.area)}" placeholder="Например, Тёплый Стан"></label>
      <label>Передвижение<select name="transport">${option("auto","На машине",state.transport === "auto")}${option("mt","Транспортом",state.transport === "mt")}${option("pd","Пешком",state.transport === "pd")}</select></label></div>
      <div class="action-toolbar">
        <button type="button" class="button button-light" id="map-locate">${origin ? "Сбросить геопозицию" : "Моё местоположение"}</button>
        ${groupLinks.length ? `<a class="button button-light" href="${escape(yandex)}" target="_blank" rel="noopener noreferrer">Маршрут в Яндексе</a>
        <button type="button" class="button button-light" id="map-share">Поделиться маршрутом</button>` : ""}</div>
      <p class="muted plan-hint">Укажите филиалы вручную. Время, километры и расходы можно перенести из карты в оптимизатор. Маршрут отправляет адреса только при открытии карт.</p>
      <div class="group-list">${order.map((store,index) => {
        const item = Object.hasOwn(state.logistics,store) ? state.logistics[store] : {};
        const lines = assigned.get(store) || [];
        return `<details class="nested-panel map-store" data-venue="${escape(store)}" ${preserved.has(store) ? "open" : ""}><summary><span>${escape(store)}<small>${lines.length} поз. · ${formatPrice(totals(lines,state).sum)}${item.visited ? " · Посетили" : ""}${item.excluded ? " · Вне маршрута" : ""}</small></span></summary>
        <div><label>Адрес филиала<input name="address" maxlength="180" value="${escape(venue(store,item))}"></label>
        <div class="filter-grid"><label>Часы работы<input name="hours" maxlength="80" value="${escape(item.hours || (store === "Food City" ? foodCityHours : ""))}" placeholder="Проверьте на карте"></label>
        <label>Дорога, ₽<input name="cost" type="number" min="0" max="100000" value="${escape(item.cost)}"></label>
        <label>Время, мин<input name="minutes" type="number" min="0" max="1440" value="${escape(item.minutes)}"></label>
        <label>Расстояние, км<input name="distance" type="number" min="0" max="1000" step=".1" value="${escape(item.distance)}"></label></div>
        <label class="check-inline"><input name="visited" type="checkbox" ${item.visited ? "checked" : ""}> Магазин посетили</label>
        <label class="check-inline"><input name="excluded" type="checkbox" ${item.excluded ? "checked" : ""}> Исключить из маршрута и подбора</label>
        <div class="action-toolbar">
          <a class="text-link" href="${escape(mapSearch(store,"yandex"))}" target="_blank" rel="noopener noreferrer">Яндекс Карты</a>
          <a class="text-link" href="${escape(mapSearch(store,"2gis"))}" target="_blank" rel="noopener noreferrer">2ГИС</a>
          ${store === "Food City" ? '<a class="text-link" href="https://foodcity.ru/contacts" target="_blank" rel="noopener noreferrer">График Food City</a>' : ""}
          <button class="chip" type="button" data-map-move="-1" ${!index ? "disabled" : ""}>Выше</button>
          <button class="chip" type="button" data-map-move="1" ${index === order.length-1 ? "disabled" : ""}>Ниже</button></div></div></details>`;
      }).join("")}</div>`;
    maps.querySelector("#map-share")?.addEventListener("click",() => {
      const shareUrl = "https://yandex.ru/maps/213/moscow/?" + new URLSearchParams({ rtext:["",...groupLinks].join("~"), rtt:state.transport });
      shareList("Маршрут закупок\n" + groupLinks.join("\n") + "\n" + shareUrl);
    });
    maps.querySelector("#map-locate")?.addEventListener("click",() => {
      if (origin) { origin = ""; renderMaps(); return; }
      if (!navigator.geolocation) { announce("Геолокация недоступна. Укажите старт вручную."); return; }
      navigator.geolocation.getCurrentPosition(({coords}) => {
        origin = coords.latitude.toFixed(5) + "," + coords.longitude.toFixed(5);
        renderMaps();
        announce("Геопозиция добавлена к ссылке маршрута.");
      }, () => announce("Укажите старт вручную или разрешите геолокацию."), { timeout:8000, maximumAge:60000 });
    });
    maps.querySelectorAll("[data-map-move]").forEach(button => button.onclick = () => {
      const store = button.closest("[data-venue]").dataset.venue;
      const i = order.indexOf(store);
      const j = i + Number(button.dataset.mapMove);
      [order[i],order[j]] = [order[j],order[i]];
      state.routeOrder = order;
      updateCart();
    });
  }

  function renderCalendar() {
    calendar.innerHTML = `<form id="calendar-form">${Object.entries(calendarEvents).map(([id,[title,day]]) => `<div class="calendar-event">
      <strong>${title}</strong><div class="filter-grid">
      <label>Дата<input type="date" name="${id}-date" value="${state.calendar[id]?.date || day}" required></label>
      <label>Время МСК<input type="time" name="${id}-time" value="${state.calendar[id]?.time || ""}"></label></div></div>`).join("")}
      <p class="muted plan-hint">Без времени событие охватывает весь день.</p>
      <button class="button" type="submit">Скачать календарь ICS</button></form>`;
  }

  async function lookup(code) {
    if (!/^(\d{8}|\d{12,14})$/.test(code)) throw new Error("Введите 8, 12, 13 или 14 цифр штрихкода.");
    const params = new URLSearchParams({ fields:"code,product_name,brands,quantity,ingredients_text" });
    const response = await fetch(OFF + code + ".json?" + params, { signal:AbortSignal.timeout(10000), credentials:"omit" });
    if (response.status === 404) throw new Error("В Open Food Facts товар с этим кодом не найден.");
    if (!response.ok) throw new Error("Open Food Facts пока недоступен.");
    const data = await response.json();
    if (!data.product?.product_name) throw new Error("У товара в Open Food Facts ещё нет названия.");
    return { name:data.product.product_name.slice(0,100), brand:data.product.brands, pack:data.product.quantity, ingredients:data.product.ingredients_text };
  }

  function stopCamera() {
    clearTimeout(detectTimer);
    media?.getTracks().forEach(track => track.stop());
    media = null;
    barcode.querySelector("video").hidden = true;
  }

  function initBarcode() {
    barcode.innerHTML = `<form id="barcode-form" class="action-form"><label>Штрихкод<input name="barcode" inputmode="numeric" pattern="[0-9]{8,14}" maxlength="14" required></label><div class="action-toolbar">
      <button class="button" type="submit">Найти товар</button><button class="button button-light" type="button" id="barcode-camera">Камера</button>
      </div></form><video playsinline muted hidden></video><p class="muted plan-hint">В Open Food Facts передаётся только код. Поддержка камеры зависит от браузера.</p><div id="barcode-result" role="status"></div>`;
    const form = byId("barcode-form");
    const result = byId("barcode-result");
    form.onsubmit = async event => {
      event.preventDefault();
      pendingProduct = null;
      task?.abort();
      const gate = new AbortController();
      task = gate;
      result.textContent = "Ищем товар…";
      try {
        const product = await lookup(form.elements.barcode.value.trim());
        if (gate.signal.aborted) return;
        pendingProduct = product;
        const needle = product.name.toLowerCase().replace(/ё/g,"е");
        const match = Object.values(products).find(item => needle.includes(item.name.toLowerCase().replace(/ё/g,"е")));
        result.innerHTML = `<div class="scan-result"><strong>${escape(product.name)}</strong>
          <p>${escape([product.brand,product.pack].filter(Boolean).join(" · "))}</p>
          ${product.ingredients ? `<details><summary>Состав</summary><p>${escape(product.ingredients.slice(0,800))}</p></details>` : ""}
          ${match ? `<a class="text-link" href="#smart" id="barcode-compare" data-lookup="${match.id}">Сравнить в каталоге</a>` : ""}
          <label>Фактическая цена, ₽<input type="number" min="0" step=".01" id="barcode-price"></label>
          <button class="button button-light" id="barcode-add" type="button">Добавить покупку</button></div>`;
      } catch (error) {
        if (!gate.signal.aborted) result.textContent = error instanceof TypeError ? "Сервис недоступен. Название и цену можно ввести вручную в корзине." : error.message;
      }
    };
    byId("barcode-camera").onclick = async () => {
      if (media) { stopCamera(); return; }
      if (!("BarcodeDetector" in window) || !navigator.mediaDevices?.getUserMedia) {
        result.textContent = "В этом браузере распознавание камерой недоступно. Введите цифры вручную.";
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"}}});
        if (location.hash !== "#plan" || !barcode.closest("details").open) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        media = stream;
        const detector = new BarcodeDetector({formats:["ean_13","ean_8","upc_a","upc_e","itf"]});
        const video = barcode.querySelector("video");
        video.srcObject = media;
        video.hidden = false;
        await video.play();
        const scan = async () => {
          if (!media) return;
          const hits = await detector.detect(video).catch(() => []);
          if (!media) return;
          if (!hits.length) { detectTimer = setTimeout(scan,280); return; }
          form.elements.barcode.value = hits[0].rawValue;
          stopCamera();
          form.requestSubmit();
        };
        scan();
      } catch {
        stopCamera();
        result.textContent = "Камера недоступна. Введите цифры вручную.";
      }
    };
    barcode.addEventListener("click",event => {
      if (event.target.id === "barcode-compare") {
        const product = products[event.target.dataset.lookup];
        location.hash = "smart";
        setTimeout(() => {
          const field = byId("catalog-search");
          field.value = product.name;
          field.dispatchEvent(new Event("input",{bubbles:true}));
        });
      }
      if (event.target.id !== "barcode-add" || !pendingProduct) return;
      state.custom.push({id:"custom-"+crypto.randomUUID(),name:pendingProduct.name,quantity:1,price:null,
        actualPrice:cleanNumber(byId("barcode-price").value,1e6),store:"",stage:"",bought:false});
      announce("Товар добавлен в корзину.");
      updateCart();
    });
    window.addEventListener("hashchange",() => { if (location.hash !== "#plan") stopCamera(); });
    barcode.closest("details").addEventListener("toggle",({target}) => { if (!target.open) stopCamera(); });
    document.addEventListener("visibilitychange",() => { if (document.hidden) stopCamera(); });
  }

  shopping.addEventListener("click",event => {
    const button = event.target.closest("[data-group-share],[data-group-open]");
    if (!button) return;
    const group = groups[Number(button.dataset.groupShare ?? button.dataset.groupOpen)];
    if (button.dataset.groupShare != null) shareList(shoppingText(group.lines));
    else {
      location.hash = "basket";
      const toggle = document.querySelector('[data-action="shopping-mode"]');
      if (toggle.getAttribute("aria-pressed") !== "true") toggle.click();
      const filter = byId("shop-filter");
      filter.value = group.store;
      byId("shop-stage").value = group.stage;
      byId("shop-day").value = group.date;
      filter.dispatchEvent(new Event("change",{bubbles:true}));
    }
  });
  optimizer.addEventListener("change",({target}) => {
    if (target.id === "optimizer-scenario") state.scenario = target.value;
    else if (target.dataset.choice) {
      const key = target.dataset.choice;
      state[key] = target.checked ? [...new Set([...state[key], target.value])] : state[key].filter(store => store !== target.value);
    } else return;
    const open = optimizer.querySelector("details").open;
    updateCart();
    optimizer.querySelector("details").open = open;
  });
  maps.addEventListener("change",({target}) => {
    const venue = target.closest("[data-venue]");
    const store = venue?.dataset.venue;
    if (store && target.name) {
      if (!Object.hasOwn(state.logistics,store)) Object.defineProperty(state.logistics,store,{ value:{}, enumerable:true, writable:true, configurable:true });
      const item = state.logistics[store];
      if (target.type === "checkbox") item[target.name] = target.checked;
      else if (target.type === "number") item[target.name] = cleanNumber(target.value, Number(target.max));
      else item[target.name] = target.value.trim();
    } else if (target.name === "transport" || target.name === "area") state[target.name] = target.value.trim();
    else return;
    updateCart();
    if (store) [...maps.querySelectorAll("[data-venue]")].find(node => node.dataset.venue === store).open = true;
  });
  calendar.addEventListener("change",({target}) => {
    if (!target.checkValidity()) return;
    const id = target.name.split("-")[0];
    const form = target.form;
    state.calendar[id] = {date:form.elements[id + "-date"].value,time:form.elements[id+"-time"].value};
    updateCart();
  });
  calendar.addEventListener("submit",event => {
    event.preventDefault();
    download(asIcs(state.calendar),"novogodniy-plan-2027.ics","text/calendar;charset=utf-8");
  });
  initBarcode();
  renderCalendar();
  return {
    render(lines = purchaseLines(state)) {
      liveLines = lines;
      renderShopping();
      renderOptions();
      renderMaps();
      renderCalendar();
    },
  };
}
