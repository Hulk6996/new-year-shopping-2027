import { mealCategories, meals, stages } from "./data.js";
import { catalogProducts, numberOrNull, productReferenced, safeLink, trimText, units } from "./library.js";
import { currentDay, effectiveMeals, mealIngredients, purchaseLines } from "./model.js";
import { groupQuantity, mealGroups, setGroupQuantity } from "./groups.js";
import { compressCrop, decodePhoto, fetchPhotoInput, paintCrop, photoMarkup } from "./photos.js";

export function mountEditor(ui) {
  const { state, escape, option, byId, showAction, announce, media, refresh, scope, canEdit } = ui;
  const dialog = byId("action-dialog");
  let undo, dispose;
  const catalog = () => catalogProducts(state);
  const knownProducts = () => Object.values(catalog()).filter(product=>!product.deleted).sort((a,b)=>a.name.localeCompare(b.name,"ru"));
  const catalogOption = (product, selected) => option(product.id, product.name + " · " + product.unit,selected === product.id);
  const button = (text, attrs = "") => `<button class="button button-light" type="button" ${attrs}>${text}</button>`;
  const input = (label,name,value,attrs = "") => `<label>${label}<input name="${name}" value="${escape(value)}" ${attrs}></label>`;
  const prose = (label,name,value,limit) => `<label>${label}<textarea name="${name}" rows="2" maxlength="${limit}">${escape(value)}</textarea></label>`;
  const numeric = (label,name,value,min = 0,max = 10000,step = "any") =>
    input(label,name,value,`type="number" step="${step}" min="${min}" max="${max}"`);
  const select = (label,name,options) => `<label>${label}<select name="${name}">${options}</select></label>`;
  const check = (label,name,checked) => `<label class="check-inline"><input type="checkbox" name="${name}" ${checked ? "checked" : ""}>${label}</label>`;
  const local = (collection,id) => collection === "selected" ? state.selected.includes(id) :
    collection === "custom" ? state.custom.find(item=>item.id === id) : state[collection][id];
  const snapshot = (collection,id) => ({collection,id,value:structuredClone(local(collection,id))});
  const fresh = changes => changes.every(previous=>JSON.stringify(local(previous.collection,previous.id)) === JSON.stringify(previous.value));
  const identifier = prefix => prefix + "-" + crypto.randomUUID();
  const field = (name,limit,fields) => trimText(fields.get(name),limit);
  const unitChoices = unit => units.map(value=>option(value,value,value === unit)).join("");

  function write({collection,id}, value) {
    if (collection === "selected") {
      state.selected = state.selected.filter(item=>item !== id);
      if (value) state.selected.push(id);
    } else if (collection === "custom") {
      const index = state.custom.findIndex(item=>item.id === id);
      if (value === undefined && index >= 0) state.custom.splice(index,1);
      else if (index >= 0) state.custom[index] = value;
      else if (value) state.custom.push(value);
    } else if (value === undefined) delete state[collection][id];
    else state[collection][id] = value;
  }

  function saved(message, before = []) {
    if (before.length) undo = {scope:scope(),before,after:before.map(({collection,id})=>snapshot(collection,id))};
    dialog.close();
    refresh();
    announce(message,before.length ? 7500 : undefined);
    if (!before.length) return;
    const link = document.createElement("button");
    link.type = "button";
    link.className = "notice-undo";
    link.textContent = "Отменить";
    link.onclick = () => {
      if (!undo || scope() !== undo.scope || !canEdit() || !fresh(undo.after)) {
        announce("Позиция уже изменена. Проверьте её историю.");
        return;
      }
      for (const previous of undo.before) write(previous,previous.value);
      undo = null;
      refresh();
      announce("Действие отменено.");
    };
    byId("notice").append(" ",link);
  }

  function display(title, html) {
    dispose?.();
    dispose = null;
    return showAction(title,html);
  }

  dialog.addEventListener("close",()=>{ if (!dialog.open) { dispose?.(); dispose = null; } });

  function photoEditor(element) {
    const root = element.querySelector(".photo-editor");
    const canvas = root.querySelector("canvas");
    const holder = root.querySelector(".preview-thumb");
    const error = root.querySelector(".form-warning");
    const controls = root.querySelector(".crop-controls");
    let bitmap, changed = false, busy = false, version = 0, closed = false;
    const params = () => ({zoom:Number(element.elements.zoom.value),x:Number(element.elements.cropX.value),y:Number(element.elements.cropY.value)});
    const redraw = () => { if (bitmap) paintCrop(canvas,bitmap,params()); };
    const load = async get => {
      const started = ++version;
      busy = true;
      error.textContent = "Загружаем изображение…";
      try {
        const next = await decodePhoto(await get());
        if (closed || started !== version) { next.close(); return; }
        bitmap?.close();
        bitmap = next;
        changed = true;
        holder.hidden = true;
        canvas.hidden = controls.hidden = false;
        error.textContent = "";
        redraw();
      } catch (issue) { if (started === version) error.textContent = issue.message; }
      finally { if (started === version) busy = false; }
    };
    controls.addEventListener("input",redraw);
    element.elements.imageFile.onchange = () => {
      const file = element.elements.imageFile.files[0];
      if (file) load(()=>file);
    };
    root.querySelector("[data-photo-load]").onclick = () => load(()=>fetchPhotoInput(element.elements.imageLink.value));
    root.querySelector("[data-photo-remove]").onclick = () => {
      version++;
      busy = false;
      bitmap?.close();
      bitmap = null;
      changed = true;
      holder.hidden = canvas.hidden = controls.hidden = true;
      error.textContent = "Фото будет убрано при сохранении.";
    };
    media.hydrate(root);
    return {
      async value() {
        if (busy) throw new Error("Дождитесь загрузки изображения.");
        if (!changed) return {};
        return {photo:bitmap ? await media.save(await compressCrop(bitmap,params())) : null};
      },
      dispose() { closed = true; bitmap?.close(); bitmap = null; },
    };
  }

  function form(title, markup, save, before = [], mediaSource = undefined, footer = "Сохранить") {
    const photos = mediaSource === undefined ? "" : `<details class="nested-panel photo-edit"><summary>Фотография</summary>
      <div class="action-form photo-editor"><div class="entity-thumb preview-thumb">${photoMarkup(mediaSource)}<span data-photo-placeholder>Фото</span></div>
        <label>Файл с фото<input name="imageFile" type="file" accept="image/jpeg,image/png,image/webp"></label>
        ${input("Прямая ссылка на изображение","imageLink","","inputmode=\"url\" maxlength=\"2000\"")}
        <div class="action-toolbar">${button("Загрузить по ссылке",'data-photo-load')}${button("Убрать фото",'data-photo-remove')}</div>
        <canvas aria-label="Предпросмотр квадратной обрезки" width="240" height="240" hidden></canvas>
        <div class="crop-controls" hidden><label>Масштаб<input name="zoom" type="range" min="1" max="3" step=".05" value="1"></label>
          <label>По горизонтали<input name="cropX" type="range" min="0" max="100" value="50"></label>
          <label>По вертикали<input name="cropY" type="range" min="0" max="100" value="50"></label></div>
        <p class="muted">JPEG, PNG или WebP до 15 МБ. Кадр сохраняется в WebP.</p><p class="form-warning" role="status"></p></div></details>`;
    const body = display(title,`<form class="action-form entity-form">${markup}${photos}
      <p class="form-warning entity-error" role="status"></p><button class="button editor-save" type="submit">${footer}</button></form>`);
    const element = body.querySelector("form");
    const error = body.querySelector(".entity-error");
    const initialScope = scope();
    const images = photos ? photoEditor(element) : null;
    if (images) dispose = images.dispose;
    element.onsubmit = async event => {
      event.preventDefault();
      const valid = () => canEdit() && scope() === initialScope && fresh(before);
      const conflict = "Запись уже изменили или открыт другой список. Откройте редактирование заново.";
      if (!valid()) { error.textContent = conflict; return; }
      const submit = element.querySelector(".editor-save");
      submit.disabled = true;
      error.textContent = "";
      try {
        const image = images ? await images.value() : {};
        if (!element.isConnected || !dialog.open) return;
        if (!valid()) throw new Error(conflict);
        await save(new FormData(element),image);
      } catch (issue) { error.textContent = issue.message; }
      finally { submit.disabled = false; }
    };
    return element;
  }

  function validateUrl(value) {
    const text = trimText(value,2000);
    const url = safeLink(text);
    if (text && !url) throw new Error("Укажите общедоступную HTTPS-ссылку на товар.");
    return url;
  }

  function createProduct(name, unit, category) {
    const clean = trimText(name,90);
    if (!clean || !units.includes(unit)) throw new Error("Введите название и выберите единицу измерения.");
    const existing = knownProducts().find(item=>item.name.toLocaleLowerCase("ru") === clean.toLocaleLowerCase("ru") && item.unit === unit);
    if (existing) return existing.id;
    const id = identifier("product");
    state.catalog[id] = {name:clean,category:trimText(category,65) || "Свои продукты",unit,stage:"early"};
    return id;
  }

  function editProduct(id = "") {
    const all = catalog();
    const product = all[id] || {};
    const key = id || identifier("product");
    const before = [snapshot("catalog",key)];
    const locked = Boolean(id && productReferenced(state,id,all,meals));
    const categories = [...new Set(knownProducts().map(item=>item.category))];
    form(id ? "Изменить продукт" : "Добавить продукт",
      input("Название","name",product.name,'required maxlength="90"') +
      input("Категория","category",product.category,'list="product-categories" maxlength="65" required') +
      `<datalist id="product-categories">${categories.map(value=>option(value,value)).join("")}</datalist><div class="filter-grid">` +
      select("Единица измерения","unit",unitChoices(product.unit)) + numeric("Фасовка в выбранных единицах","packSize",product.packSize,.001) + "</div>" +
      (locked ? '<p class="muted">Единица используется в рецепте, корзине или предложении. Для другой единицы создайте отдельный продукт.</p>' : "") +
      select("Этап закупки","stage",Object.entries(stages).map(([stage,meta])=>option(stage,meta.short,stage === product.stage)).join("")) +
      prose("Описание","description",product.description,600) + prose("Примечание","note",product.note,400),
      (fields,image) => {
        const name = field("name",90,fields);
        const unit = fields.get("unit");
        if (!name) throw new Error("Введите название продукта.");
        if (locked && unit !== product.unit) throw new Error("Единица измерения используется. Создайте отдельный продукт.");
        if (!id && knownProducts().some(row=>row.unit === unit && row.name.toLowerCase() === name.toLowerCase())) throw new Error("Такой продукт уже есть в каталоге.");
        write(before[0],{...state.catalog[key],...image,name,category:field("category",65,fields) || "Свои продукты",
          unit,packSize:numberOrNull(fields.get("packSize"),10000),stage:fields.get("stage"),
          description:field("description",600,fields),note:field("note",400,fields)});
        saved("Продукт сохранён.",before);
      },before,product.photo ?? null);
  }

  function archive(collection,id,title,info,seed = {}) {
    const before = [snapshot(collection,id)];
    const initialScope = scope();
    const body = display(title,`<p>${info}</p><div class="action-toolbar"><button class="button" type="button" id="confirm-archive">Убрать</button>
      ${button("Отмена",'data-action="close-action"')}</div>`);
    body.querySelector("#confirm-archive").onclick = () => {
      if (!canEdit() || scope() !== initialScope || !fresh(before)) { announce("Запись изменилась. Откройте её заново."); return; }
      write(before[0],{...seed,...before[0].value,deleted:true});
      saved("Запись перемещена в удалённые.",before);
    };
  }

  function deleted(kind) {
    const entries = kind === "recipes" ? effectiveMeals(state,true).filter(row=>row.deleted) : kind === "offers"
      ? Object.entries(state.userOffers).filter(([,row])=>row.deleted).map(([id,row])=>({id,name:row.title}))
      : kind === "groups" || kind === "stores" ? Object.entries(kind === "stores" ? state.stores : state.cartGroups)
        .filter(([,row])=>row.deleted).map(([id,row])=>({id,name:row.name}))
      : Object.values(catalog()).filter(row=>row.deleted);
    display("Удалённые записи",entries.length ? `<ul class="plain-rows">${entries.map(row=>`<li><span>${escape(row.name)}</span>
      ${button("Восстановить",`data-edit="restore" data-kind="${kind}" data-id="${row.id}"`)}</li>`).join("")}</ul>` : '<p class="muted">Список пуст.</p>');
  }

  const storeNames = () => [...new Set([...Object.values(catalog()).flatMap(product=>product.offers.map(offer=>offer.store)),
    ...Object.values(state.stores).filter(row=>!row.deleted).map(row=>row.name)])].sort((a,b)=>a.localeCompare(b,"ru"));
  const shop = value => input("Магазин","store",value,'maxlength="80" list="family-stores"') +
    `<datalist id="family-stores">${storeNames().map(name=>option(name,name)).join("")}</datalist>`;

  function editStore(id = "") {
    const key = id || identifier("store");
    const existing = state.stores[key];
    const before = [snapshot("stores",key)];
    form(existing ? "Изменить магазин" : "Добавить магазин",input("Название магазина","name",existing?.name,'maxlength="80" required'),
      fields=>{
        const name = field("name",80,fields);
        if (!name) throw new Error("Введите название магазина.");
        if (Object.entries(state.stores).some(([other,item])=>key !== other && !item.deleted && item.name.toLowerCase() === name.toLowerCase())) {
          throw new Error("Такой магазин уже есть.");
        }
        write(before[0],{name,deleted:false});
        saved("Магазин сохранён.",before);
      },before);
    if (existing) byId("action-body").insertAdjacentHTML("beforeend",button("Убрать магазин",`data-edit="archive-store" data-id="${id}"`));
  }

  function editOffer(id, key = identifier("offer")) {
    const product = catalog()[id];
    if (!product) return;
    const offer = state.userOffers[key] || {};
    const before = [snapshot("userOffers",key)];
    form(offer.title ? "Изменить предложение" : "Добавить предложение",
      input("Название товара","title",offer.title || product.name,'required maxlength="130"') + shop(offer.storeId ? state.stores[offer.storeId]?.name : offer.store) +
      input("Ссылка на товар","url",offer.url,'inputmode="url" maxlength="2000"') +
      `<div class="filter-grid">${numeric("Фасовка · " + product.unit,"size",offer.size || product.packSize || 1,.001)}
      ${numeric("Цена упаковки, ₽","price",offer.price,0,1000000,.01)}
      ${input("Дата проверки","checkedAt",offer.checkedAt || currentDay(),'type="date"')}
      ${input("Действует по","validTo",offer.validTo,'type="date"')}</div>` +
      check("На вес или поштучно","loose",offer.loose) + numeric("Минимальное количество","minQuantity",offer.minQuantity,.001) +
      input("Условия покупки","condition",offer.condition,'maxlength="200"') + prose("Примечание","note",offer.note,400),
      (fields,image) => {
        const title = field("title",130,fields);
        const store = field("store",80,fields);
        const size = numberOrNull(fields.get("size"),10000);
        const checkedAt = fields.get("checkedAt");
        const validTo = fields.get("validTo");
        if (!title || !store || !size) throw new Error("Укажите название, магазин и фасовку.");
        if (checkedAt && validTo && checkedAt > validTo) throw new Error("Дата окончания должна быть позже даты проверки.");
        const storeId = Object.keys(state.stores).find(id=>!state.stores[id].deleted && state.stores[id].name.toLowerCase() === store.toLowerCase()) || "";
        write(before[0],{...offer,...image,product:id,title,store,storeId,size,checkedAt,validTo,
          price:numberOrNull(fields.get("price")),url:validateUrl(fields.get("url")),condition:field("condition",200,fields),
          note:field("note",400,fields),loose:fields.has("loose"),minQuantity:numberOrNull(fields.get("minQuantity"),10000)});
        saved("Предложение сохранено.",before);
      },before,offer.photo ?? null);
    if (offer.title) byId("action-body").insertAdjacentHTML("beforeend",
      button("Убрать предложение",`data-edit="archive-offer" data-key="${key}"`));
  }

  function storeList() {
    display("Магазины",`<div class="action-toolbar">${button("Добавить магазин",'data-edit="store"')}
      ${button("Удалённые магазины",'data-edit="library-trash" data-kind="stores"')}
      ${button("Удалённые предложения",'data-edit="library-trash" data-kind="offers"')}</div><ul class="plain-rows">${storeNames().map(name=>{
        const id = Object.keys(state.stores).find(key=>!state.stores[key].deleted && state.stores[key].name === name);
        return `<li><span>${escape(name)}</span>${id ? button("Изменить",`data-edit="store" data-id="${id}"`) : ""}</li>`;
      }).join("")}</ul>`);
  }

  function productMenu(id) {
    const product = catalog()[id];
    if (!product) return;
    display(product.name,`<div class="entity-menu">${button("Изменить продукт",`data-edit="product" data-id="${id}"`)}
      ${button("Добавить предложение",`data-edit="offer" data-id="${id}"`)}
      ${button("Убрать из каталога",`data-edit="archive-product" data-id="${id}"`)}</div>`);
  }

  const newProductFields = () => `<details class="nested-panel"><summary>Создать продукт в каталоге</summary>
    <div class="action-form">${input("Название нового продукта","newProduct","","maxlength=\"90\"")}
    ${select("Единица нового продукта","newUnit",unitChoices("шт."))}
    ${input("Категория нового продукта","newCategory","","maxlength=\"65\"")}</div></details>`;

  function ingredientOptions(id) {
    const choices = knownProducts();
    if (id && !choices.some(product=>product.id === id) && catalog()[id]) choices.push(catalog()[id]);
    return option("","Выбрать продукт",!id) + choices.map(product=>catalogOption(product,id)).join("");
  }

  function editRecipe(id = "", scoped = false) {
    const meal = effectiveMeals(state).find(item=>item.id === id);
    if (scoped && !meal) return;
    const key = id || identifier("recipe");
    const before = [snapshot(scoped ? "menuRecipes" : "recipes",key)];
    const original = meal ? mealIngredients(state,meal,scoped ? "menu" : "source") : {};
    const row = (sku, quantity) => `<div class="recipe-edit-row">
      ${select("Продукт","ingredient",ingredientOptions(sku))}
      ${numeric("Количество","amount",quantity,0,10000)}
      <button class="icon-button recipe-del" type="button" aria-label="Убрать ингредиент">×</button></div>`;
    const fields = scoped ? "" : input("Название","title",meal?.name,'maxlength="90" required') +
      input("Категория блюда","category",meal?.category,'maxlength="65" list="recipe-categories"') +
      `<datalist id="recipe-categories">${mealCategories.filter(([key])=>key !== "all").map(([key,title])=>option(key,title)).join("")}</datalist>` +
      prose("Описание","description",meal?.description,600);
    const element = form(scoped ? "Ингредиенты текущего меню" : meal ? "Изменить рецепт" : "Своё блюдо",
      fields + '<p class="muted">Укажите количество для шести порций в единицах рядом с продуктом.</p>' +
      `<div class="recipe-edit-rows">${Object.entries(original).filter(([,n])=>n > 0).map(([sku,n])=>row(sku,n)).join("") || row("","")}</div>
      <div>${button("Добавить ингредиент",'data-append-ingredient')}</div>
      ${newProductFields()}${numeric("Количество нового продукта","newAmount","",.001)}
      ${scoped && state.menuRecipes[id] ? button("Вернуть исходный состав",`data-edit="reset-menu" data-id="${id}"`) : ""}`,
      (data,image) => {
        const ingredients = Object.create(null);
        const amounts = data.getAll("amount");
        const all = catalog();
        data.getAll("ingredient").forEach((sku,index)=>{
          const amount = numberOrNull(amounts[index],10000);
          if (all[sku] && amount) ingredients[sku] = (ingredients[sku] || 0) + amount;
        });
        const newName = field("newProduct",90,data);
        const newAmount = numberOrNull(data.get("newAmount"),10000);
        const name = field("title",90,data);
        if (!scoped && !name) throw new Error("Укажите название блюда.");
        if (newName && !newAmount) throw new Error("Укажите количество нового продукта.");
        if (!scoped && !Object.keys(ingredients).length && !newName) throw new Error("Укажите количество хотя бы одного ингредиента.");
        if (newName) {
          const knownBefore = new Set(Object.keys(state.catalog));
          const sku = createProduct(newName,data.get("newUnit"),field("newCategory",65,data));
          if (!knownBefore.has(sku) && Object.hasOwn(state.catalog,sku)) before.push({collection:"catalog",id:sku,value:undefined});
          ingredients[sku] = (ingredients[sku] || 0) + newAmount;
        }
        write(before[0],scoped ? {ingredients} : {...state.recipes[key],...image,ingredients,name,
          category:field("category",65,data) || meal?.category || "other",description:field("description",600,data)});
        saved("Рецепт сохранён.",before);
      },before,scoped ? undefined : meal?.photo ?? null,"Сохранить рецепт");
    element.addEventListener("click",event=>{
      if (event.target.closest("[data-append-ingredient]") && element.querySelectorAll(".recipe-edit-row").length < 40) {
        element.querySelector(".recipe-edit-rows").insertAdjacentHTML("beforeend",row("",""));
        element.querySelector(".recipe-edit-row:last-child select").focus();
      }
      event.target.closest(".recipe-del")?.closest(".recipe-edit-row")?.remove();
    });
  }

  function recipeMenu(id) {
    const meal = effectiveMeals(state).find(row=>row.id === id);
    if (!meal) return;
    display(meal.name,`<div class="entity-menu">${button("Редактировать исходный рецепт",`data-edit="recipe" data-id="${id}"`)}
      ${button("Создать копию",`data-edit="copy-recipe" data-id="${id}"`)}
      ${button("Переместить блюдо в удалённые",`data-edit="archive-recipe" data-id="${id}"`)}</div>`);
  }

  function editCart(id) {
    const line = purchaseLines(state).find(item=>item.id === id);
    if (!line) return;
    const product = line.product;
    const original = snapshot(product ? "items" : "custom",id);
    const before = [original];
    const row = original.value || {};
    const quantity = product ? numeric("Всего требуется · " + product.unit,"amount",line.amount,.0001) :
      numeric("Количество","amount",line.quantity,.0001);
    const replacements = product ? knownProducts().filter(item=>item.id !== id && item.unit === product.unit && !state.items[item.id]?.substitute) : [];
    form("Параметры покупки",input("Название в корзине","name",line.name,'maxlength="100" required') + shop(line.store) +
      `<div class="filter-grid">${quantity}${product ? numeric("Размер упаковки · " + product.unit,"packSize",row.packSize,.0001) :
        select("Единица","unit",unitChoices(row.unit || "шт."))}
      ${product ? numeric("Число упаковок вручную","packCount",row.packCount,1,10000,1) : ""}
      ${numeric("Плановая цена за единицу закупки, ₽","price",line.price,0,1000000,.01)}
      ${numeric("Фактическая цена за единицу закупки, ₽","actualPrice",line.actualPrice,0,1000000,.01)}
      ${input("Дата покупки","date",line.date,'type="date"')}</div>` +
      input("Ссылка на товар","url",line.url,'inputmode="url" maxlength="2000"') +
      prose("Комментарий","note",line.note,400) + '<div class="action-toolbar">' +
      check("Куплено","bought",line.bought) + check("Уже есть дома","home",line.home) + check("Временно исключить","excluded",line.excluded) + "</div>" +
      (replacements.length ? select("Заменить продукт во всей корзине","replacement",
        option("","Оставить как есть",true) + replacements.map(item=>catalogOption(item)).join("")) : ""),
      (fields,image) => {
        const name = field("name",100,fields);
        const amount = numberOrNull(fields.get("amount"),10000);
        const url = validateUrl(fields.get("url"));
        if (!name || !amount) throw new Error("Укажите название и положительное количество.");
        const price = numberOrNull(fields.get("price"));
        const store = field("store",80,fields);
        const next = {...row,...image, name, note:field("note",400,fields),date:fields.get("date"),
          actualPrice:numberOrNull(fields.get("actualPrice")),bought:fields.has("bought"),home:fields.has("home"),excluded:fields.has("excluded")};
        if (!product || url !== (line.url || "") || Object.hasOwn(row,"url")) next.url = url;
        if (!product || store !== line.store || Object.hasOwn(row,"store")) next.store = store;
        if (!product || price !== line.price || Object.hasOwn(row,"price")) next.price = price;
        if (product) {
          if (amount !== line.amount) next.amountOverride = amount;
          next.packSize = numberOrNull(fields.get("packSize"),10000);
          next.packCount = numberOrNull(fields.get("packCount"),10000);
          const target = fields.get("replacement");
          if (target) {
            const previous = snapshot("items",target);
            before.push(previous);
            const targetItem = previous.value || {};
            const delta = next.amountOverride == null ? next.extra || 0 : next.amountOverride - line.recipeQuantity;
            const extra = (targetItem.extra || 0) + delta;
            const fixed = targetItem.amountOverride == null ? undefined : targetItem.amountOverride + line.recipeQuantity + delta;
            write(previous,{...next,...targetItem,amountOverride:fixed > 0 ? fixed : undefined,extra,omitted:false,substitute:undefined,
              offerKey:targetItem.offerKey, name:targetItem.name || (name !== line.name ? name : undefined)});
            write(original,{...row,omitted:true,substitute:target});
          } else write(original,next);
        } else write(original,{...next,quantity:amount,unit:fields.get("unit")});
        saved("Покупка сохранена.",before);
      },before,line.photo ?? null);
    byId("action-body").insertAdjacentHTML("beforeend",button("Убрать из корзины",`data-edit="archive-line" data-id="${id}"`));
  }

  function editGroup(id = identifier("group")) {
    const existing = state.cartGroups[id];
    const before = [snapshot("cartGroups",id)];
    form(existing ? "Изменить группу" : "Новая группа",input("Название группы","name",existing?.name,'maxlength="80" required'),
      fields=>{
        const name = field("name",80,fields);
        if (!name) throw new Error("Введите название группы.");
        write(before[0],{name,deleted:false});
        saved("Группа сохранена.",before);
        if (!existing) {
          const grouping = byId("cart-grouping");
          grouping.value = "meals";
          grouping.dispatchEvent(new Event("change"));
          const group = byId("cart-list").querySelector('[data-group-key="' + id + '"]');
          if (group) group.open = true;
        }
      },before);
    if (!existing) byId("action-body").insertAdjacentHTML("beforeend",
      button("Удалённые группы",'data-edit="library-trash" data-kind="groups"'));
  }

  function groupMenu(groupId) {
    const group = mealGroups(state).find(item=>item.id === groupId);
    if (!group) return;
    const actions = group.meal ?
      button("Изменить состав текущего меню",`data-edit="menu-recipe" data-id="${groupId}"`) +
      button("Убрать блюдо из текущего меню",`data-edit="deselect-recipe" data-id="${groupId}"`) :
      button("Переименовать группу",`data-edit="group" data-group="${groupId}"`) +
      button("Убрать группу",`data-edit="archive-group" data-group="${groupId}"`);
    display(group.name,`<div class="entity-menu">${actions}</div>`);
  }

  function editableGroup(id) {
    const group = mealGroups(state).find(row=>row.id === id);
    return group && (group.custom || !(state.mealSettings[id]?.mode === "ready" && group.meal.ready));
  }

  const quantitySnapshot = id => snapshot(state.cartGroups[id] ? "groupItems" : "menuRecipes",id);

  function addToGroup(id) {
    const additional = id === "extra";
    if (!additional && !editableGroup(id)) {
      display("Состав блюда",'<p>Для добавления ингредиентов выберите в рецепте «Готовить дома».</p>');
      return;
    }
    const before = additional ? [] : [quantitySnapshot(id)];
    form("Добавить ингредиент",select("Продукт","product",ingredientOptions("")) + newProductFields() +
      numeric("Дополнительное количество в единицах продукта","amount","",.0001),
      fields=>{
        const amount = numberOrNull(fields.get("amount"),10000);
        const newName = field("newProduct",90,fields);
        let sku = fields.get("product");
        if (!amount || (!newName && !catalog()[sku])) throw new Error("Выберите продукт и укажите количество.");
        if (!additional && !editableGroup(id)) throw new Error("Группа изменилась. Откройте её заново.");
        if (newName) {
          const knownBefore = new Set(Object.keys(state.catalog));
          sku = createProduct(newName,fields.get("newUnit"),field("newCategory",65,fields));
          if (!knownBefore.has(sku) && Object.hasOwn(state.catalog,sku)) before.push({collection:"catalog",id:sku,value:undefined});
        }
        if (additional) {
          const previous = snapshot("items",sku);
          const item = previous.value || {};
          before.push(previous);
          write(previous,{...item,omitted:false,excluded:false,bought:false,
            extra:(item.extra || 0) + amount,
            ...(item.amountOverride != null ? {amountOverride:item.amountOverride + amount} : {}),
          });
        } else {
          setGroupQuantity(state,id,sku,groupQuantity(state,id,sku) + amount);
          const itemId = state.items[sku]?.substitute || sku;
          if (state.items[itemId]?.omitted) {
            const previous = snapshot("items",itemId);
            before.push(previous);
            write(previous,{...previous.value,omitted:false});
          }
        }
        saved("Ингредиент добавлен.",before);
      },before);
  }

  function allocation(id,group,sku) {
    const line = purchaseLines(state).find(item=>item.id === id);
    if (!line) return;
    if (!editableGroup(group)) { editCart(id); return; }
    const groupBefore = quantitySnapshot(group);
    const targets = [...mealGroups(state).filter(row=>row.id !== group && editableGroup(row.id)),
      {id:"extra",name:"Дополнительные покупки"}];
    const details = targets.length ? select("Другая группа","target",option("","Выбрать группу",true) +
      targets.map(row=>option(row.id,row.name)).join("")) +
      select("Действие с другой группой","operation",option("link","Добавить в обе группы",true) + option("move","Перенести"))
      : "";
    const element = form(line.name,numeric("Количество для этой группы · " + line.product.unit,"amount",groupQuantity(state,group,sku),.0001) +
      details + `<div class="action-toolbar">${button("Убрать только из этой группы",'id="remove-allocation"')}
      ${button("Общая позиция, цена и магазин",`data-edit="cart" data-id="${id}"`)}</div>`,
      fields=>{
        const target = fields.get("target");
        const amount = numberOrNull(fields.get("amount"),10000);
        if (!amount) throw new Error("Укажите положительное количество.");
        if (!editableGroup(group) || (target && target !== "extra" && !editableGroup(target))) {
          throw new Error("Группа изменилась. Откройте её заново.");
        }
        const before = [groupBefore];
        if (target === "extra") {
          const previous = snapshot("items",id);
          before.push(previous);
          write(previous,{...previous.value,extra:(previous.value?.extra || 0) + amount});
        } else if (target) {
          before.push(quantitySnapshot(target));
          setGroupQuantity(state,target,sku,groupQuantity(state,target,sku) + amount);
        }
        setGroupQuantity(state,group,sku,target && fields.get("operation") === "move" ? 0 : amount);
        saved("Состав групп сохранён.",before);
      },[groupBefore]);
    const initialScope = scope();
    element.querySelector("#remove-allocation").onclick = () => {
      if (!canEdit() || scope() !== initialScope || !fresh([groupBefore])) return announce("Запись изменилась. Откройте её заново.");
      if (setGroupQuantity(state,group,sku,0)) saved("Ингредиент убран из группы.",[groupBefore]);
    };
  }

  function deselectRecipe(id) {
    const title = mealGroups(state).find(row=>row.id === id)?.name;
    if (!title) return;
    const before = [snapshot("selected",id)];
    const initialScope = scope();
    const body = display(title,'<p>Потребность этого блюда будет убрана. Ингредиенты других блюд останутся в корзине.</p>' +
      '<div class="action-toolbar"><button class="button" type="button" id="confirm-deselect">Убрать блюдо</button>' +
      button("Отмена",'data-action="close-action"') + '</div>');
    body.querySelector("#confirm-deselect").onclick = () => {
      if (!canEdit() || scope() !== initialScope || !fresh(before)) return;
      write(before[0],false);
      saved("Блюдо убрано из текущего меню.",before);
    };
  }

  return function edit(data) {
    if (!canEdit()) return;
    const {edit,id,group,key,sku,kind} = data;
    switch (edit) {
      case "product": editProduct(id); break;
      case "product-menu": productMenu(id); break;
      case "stores": storeList(); break;
      case "store": editStore(id); break;
      case "offer": editOffer(id,key); break;
      case "recipe": editRecipe(id); break;
      case "menu-recipe": editRecipe(id,true); break;
      case "recipe-menu": recipeMenu(id); break;
      case "cart": editCart(id); break;
      case "group": editGroup(group); break;
      case "group-menu": groupMenu(group); break;
      case "group-add": addToGroup(group); break;
      case "allocation": allocation(id,group,sku); break;
      case "library-trash": deleted(kind); break;
      case "deselect-recipe": deselectRecipe(id); break;
      case "archive-product":
        archive("catalog",id,catalog()[id]?.name || "Продукт","Продукт будет скрыт из каталога. Его можно восстановить.",catalog()[id]);
        break;
      case "archive-recipe":
        archive("recipes",id,"Убрать блюдо","Закупка для этого блюда будет убрана. Потребности остальных блюд сохранятся.",
          effectiveMeals(state).find(row=>row.id === id));
        break;
      case "archive-offer":
        archive("userOffers",key,"Убрать предложение","Предложение можно будет восстановить.");
        break;
      case "archive-store":
        archive("stores",id,"Убрать магазин","Предложения этого магазина будут скрыты до его восстановления.");
        break;
      case "archive-group":
        archive("cartGroups",group,"Убрать группу","Закупка для этой группы будет убрана. Остальные потребности сохранятся.");
        break;
      case "archive-line": {
        const collection = catalog()[id] ? "items" : "custom";
        const before = snapshot(collection,id);
        const initialScope = scope();
        const body = display("Убрать покупку",'<p>Позиция исчезнет из всех режимов корзины.</p><div class="action-toolbar">' +
          '<button class="button" type="button" id="confirm-remove-line">Убрать</button>' + button("Отмена",'data-action="close-action"') + '</div>');
        body.querySelector("#confirm-remove-line").onclick = () => {
          if (!canEdit() || scope() !== initialScope || !fresh([before])) return;
          write(before,{...before.value,omitted:true,bought:false});
          saved("Покупка убрана из корзины.",[before]);
        };
        break;
      }
      case "restore": {
        const collection = {recipes:"recipes",groups:"cartGroups",offers:"userOffers",stores:"stores",catalog:"catalog"}[kind];
        if (!collection || !local(collection,id)?.deleted) break;
        const before = snapshot(collection,id);
        write(before,{...before.value,deleted:false});
        saved("Запись восстановлена.",[before]);
        break;
      }
      case "copy-recipe": {
        const meal = effectiveMeals(state).find(row=>row.id === id);
        if (!meal) break;
        const before = snapshot("recipes",identifier("recipe"));
        write(before,{name:(meal.name + " — копия").slice(0,90),ingredients:{...meal.ingredients},category:meal.category,
          description:meal.description,...(Object.hasOwn(meal,"photo") ? {photo:meal.photo} : {}),
          seedImage:meal.seedImage || (meals.some(row=>row.id === id) ? id : undefined)});
        saved("Копия рецепта создана.",[before]);
        break;
      }
      case "reset-menu": {
        const before = snapshot("menuRecipes",id);
        write(before,undefined);
        saved("Исходный состав восстановлен.",[before]);
        break;
      }
    }
  };
}
