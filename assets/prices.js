const P = "Пятёрочка";
const X = "Перекрёсток";
const M = "Магнит";
const L = "Лента";
const F = "Food City";
const C = "Чижик";
const D = "Дикси";
const Y = "Ярче!";
const A = "Ашан";

const marketUrl = "https://dm.foodcity.ru/price-comparison?language=en";
const vegetableUrl = "https://5ka.ru/catalog/svezhie-ovoshchi-zelen--251C70906/";
const xFruits = "https://www.perekrestok.ru/catalog/frukty-yagody--268C61972";
const xPeaCorn = "https://www.perekrestok.ru/catalog/goroshek-kukuruza--268C70974";
const peaCornUrl = "https://5ka.ru/catalog/goroshek-kukuruza--251C70904/";
const meatUrl = "https://5ka.ru/catalog/myaso-ptitsa--251C52038/";
const saladUrl = "https://5ka.ru/catalog/salaty--251C13981/";
const selectUrl = "https://www.perekrestok.ru/brands/perekryostok-select--34859/salatnaya-klassika--268C70353";
const friesUrl = "https://www.perekrestok.ru/catalog/kartofel--268C46775";
const frozenUrl = "https://5ka.ru/catalog/zamorozhennye-ovoshchi-frukty--251C51647/";

function published(store, title, size, price, url, options = {}) {
  const sourceType = /\/(product|p)\//.test(url) ? "card" : "listing";
  return {
    store, title, size, price, url, kind: "published", sourceType,
    note: "Срок цены не указан. Сверьте адрес и наличие.", ...options,
  };
}

function unavailable(store, title, size, url, note = "Для Москвы цена не подтверждена.") {
  return { store, title, size, url, price: null, kind: "unavailable", sourceType: /\/(product|p)\//.test(url) ? "card" : "listing", note };
}

function market(title, range, url = marketUrl, note = "Дата прайса не указана. Уточните фасовку и минимальную партию.") {
  return { store: F, title, size: 1, price: null, range, url, kind: "market", loose: true, stage: "market", note };
}

function archive(store, title, size, price, url, note) {
  return { store, title, size, price, url, kind: "archive", note };
}

export const sources = [
  ["Пятёрочка", "https://5ka.ru/catalog/"],
  ["Перекрёсток", "https://www.perekrestok.ru/catalog"],
  ["Магнит", "https://magnit.ru/catalog/64225-testmmgoroshek_i_kukuruza"],
  ["Лента", "https://lenta.com/product/forel-raduzhnaya-file-kusok-ss-rossiya-200g-740381/"],
  ["Дикси · каталог 7–13 декабря", "https://mos.proshoper.ru/actions/diksi/moskva/338855/"],
  ["Чижик", "https://chizhik.club/catalog/"],
  ["Ярче!", "https://yarcheplus.ru/catalog/frukty-191"],
  ["Ашан через Купер", "https://kuper.ru/auchansm/c/ovoshchi-frukti-orekhi-3f70c12/ovoshchi"],
  ["Едадил", "https://edadeal.ru/"],
  ["Food City · открытый прайс", marketUrl],
  ["ЕДОКА · павильон 556", "https://edoka.ru/"],
  ["ВкусВилл", "https://vkusvill.ru/goods/"],
  ["METRO", "https://online.metro-cc.ru/"],
  ["Глобус", "https://www.globus.ru/"],
  ["О’КЕЙ", "https://www.okeydostavka.ru/"],
  ["Шопоклик · сравнение фасовок", "https://shopoclick.ru/"],
];

export const offersByProduct = {
  potato: [
    published(P, "Картофель отечественный", 1, 59.99, "https://5ka.ru/product/kartofel-otechestvennyy--3953590/", { loose: true }),
    published(P, "Картофель крупный", 2, 209.99, vegetableUrl),
    market("Картофель", "25–50"),
    unavailable(A, "Картофель, категория овощей", 1, sources[7][1], "Площадка просит адрес для точной цены."),
    { ...unavailable("METRO","Картофель Натурово",2,"https://online.metro-cc.ru/dynamic/kartofel-dostavka-5535","Нужен выбранный торговый центр и способ покупки."), key:"metro-potato" },
  ],
  carrot: [
    published(P, "Морковь мытая, фасованная", 1, 89.99, "https://5ka.ru/product/morkov-mytaya-upakovka-1kg--14374/"),
    published(X, "Морковь мытая Маркет Fresh", 1, 83.99, "https://www.perekrestok.ru/catalog/morkov--268C62047"),
    published(P, "Морковь на подложке", .6, 104.99, vegetableUrl),
  ],
  beet: [
    published(P, "Свёкла мытая, фасованная", 1, 109.99, "https://5ka.ru/product/svekla-mytaya-fasovka-1kg--3063697/"),
    published(X, "Свёкла весовая", 1, 33.99, "https://www.perekrestok.ru/cat/150/p/svekla-45532", { loose: true }),
    published(X, "Свёкла на подложке", .6, 74.99, "https://www.perekrestok.ru/tags/svekla"),
    unavailable(L, "Свёкла мытая, фасованная", 1, "https://lenta.com/product/svekla-mytaya-pe-1000g-23438/", "Карточка сообщает, что товар закончился."),
  ],
  onion: [
    published(X, "Лук репчатый весовой", 1, 46.99, "https://www.perekrestok.ru/cat/150/p/luk-repcatyj-45463", { loose: true }),
    market("Лук репчатый", "20–25"),
  ],
  cucumber: [published(P, "Огурцы короткоплодные", .45, 244.99, "https://5ka.ru/product/ogurtsy-korotkoplodnye-450g--2250692/")],
  tomato: [published(P, "Томаты тепличные Global Village", .6, 129.99, "https://5ka.ru/product/tomat-global-village-teplichnyy-krasnyy-600g--4106273/")],
  greens: [published(P, "Укроп Global Village", .1, 119.99, "https://5ka.ru/product/ukrop-global-village-100g--71029/")],
  mandarin: [
    published(P, "Мандарины с листочками", 1, 219.99, "https://5ka.ru/product/mandariny-s-listochkami--3034501/", { loose: true }),
    published(X, "Мандарины с листом Китай", 1, 189.99, xFruits, { loose: true }),
    published(M, "Мандарины весовые", 1, 220.99, "https://magnit.ru/catalog/118160-frukty_9", { loose: true }),
    market("Мандарины, ассортимент", "80–220"),
    unavailable(Y, "Мандарины, категория фруктов", 1, sources[6][1]),
  ],
  apple: [
    published(P, "Яблоки Ред Делишес", 1, 99.99, "https://5ka.ru/product/yabloki-red-delishes--4271772/", { loose: true }),
    market("Яблоки, ассортимент", "55–170"),
  ],
  pomegranate: [
    published(P, "Гранат весовой", 1, 189.99, "https://5ka.ru/product/granat--79085/", { loose: true }),
    market("Гранат, ассортимент", "110–375"),
  ],
  grape: [
    published(P, "Виноград Шайн Мускат нефритовый", 1, 499.99, "https://5ka.ru/product/vinograd-shayn-muskat-nefritovyy--4327381/", { loose: true }),
    published(X, "Виноград Шайн Мускат нефритовый Китай", 1, 439.99, xFruits, { loose: true }),
    published(P, "Виноград красный без косточки", .5, 439.99, "https://5ka.ru/catalog/ovoshchi-frukty-orekhi--251C13814/"),
  ],
  pineapple: [
    published(P, "Ананас мини", 1, 499.99, "https://5ka.ru/catalog/frukty-i-ovoshchi--251C59340/"),
    unavailable(Y, "Ананас, категория фруктов", 1, sources[6][1]),
  ],
  pea: [
    published(P, "Горошек Global Village из мозговых сортов", .4, 89.99, "https://5ka.ru/product/goroshek-global-village-zelenyy-iz-mozgovykh-sorto--3307409/"),
    published(P, "Горошек Global Village Selection зелёный", .4, 114.99, peaCornUrl),
    published(M, "Горошек зелёный 6 соток", .4, 109.99, sources[2][1]),
    published(X, "Горошек Дядя Ваня из мозговых сортов", .4, 189.99, xPeaCorn),
    unavailable(M, "Горошек зелёный Green Ribbon", .4, "https://magnit.ru/product/1000542472-green_ribbon_goroshek_zelenyy_400g_zh_b_s_kl?shopCode=778006&shopType=1"),
    published(M, "Горошек зелёный Green Ribbon 450/460 г", null, 110.99, sources[2][1], { pack: "450 или 460 г", note: "На витрине две фасовки. Уточните точный вес.", condition: "Вес требует уточнения" }),
    published(C, "Горошек GREENOLA зелёный", .4, 79, "https://chizhik.club/product/goroshek-greenola-zelenyy-400g--4354051/", { key:"ch-greenola-400" }),
    published(C, "Горошек Bonduelle молодой", .4, 129, "https://chizhik.club/product/goroshek-bondyuel-molodoy-konservirovannyy-400g--3951175/", { key:"ch-bonduelle-400", maker:"Bonduelle", note:"В карточке 129 ₽, в категории наблюдалось 124 ₽. Проверьте адрес." }),
  ],
  corn: [
    published(P, "Кукуруза Global Village Selection сладкая", .34, 114.99, "https://5ka.ru/product/kukuruza-global-village-selection-sladkaya-340g--4079047/"),
    published(P, "Кукуруза Bonduelle молодая", .34, 155.99, peaCornUrl),
    published(X, "Кукуруза Globus консервированная", .34, 174.99, xPeaCorn),
    unavailable(M, "Кукуруза Bonduelle", .34, "https://magnit.ru/product/3060830107-kukuruza_bonduelle_340g"),
    published(C, "Кукуруза Bonduelle молодая", .34, 119, "https://chizhik.club/product/kukuruza-bondyuel-molodaya-konservirovannaya-340g--3645520/", { key:"ch-bonduelle-340", maker:"Bonduelle" }),
    published(C, "Кукуруза GREENOLA сладкая в зёрнах", .34, 79, "https://chizhik.club/product/kukuruza-greenola-sladkaya-v-zyornakh-340g--4354052/", { key:"ch-greenola-340" }),
  ],
  pickle: [
    published(P, "Корнишоны маринованные Bonduelle", .54, 349.99, "https://5ka.ru/catalog/ogurtsy-tomaty--251C51931/", { pack: "540 г, банка 580 мл" }),
    published(C, "Корнишоны GREENOLA маринованные", .67, 179, "https://chizhik.club/product/kornishony-greenola-marinovannye-670g--4264689/", { key:"ch-greenola-670" }),
  ],
  mayonnaise: [
    published(P, "Майонез Слобода на перепелиных яйцах 67%", .4, 149.99, "https://5ka.ru/catalog/mayonez--251C53475/"),
    published(P, "Майонез Ряба Сметанный Провансаль", .344, 99.99, "https://5ka.ru/catalog/mayonez-sousy--251C70911/", { pack: "330 г / 344 мл" }),
    unavailable(D, "Майонез, каталог акций", null, sources[4][1], "7–13 декабря 2026 года. Сопоставимая фасовка с ценой не найдена."),
    unavailable(A, "Майонез Слобода Оливковый 67%", .4, "https://kuper.ru/auchansm/mayonez-sloboda-olivkovyy-67-400-ml", "Карточка Ашана в Купере. Цену уточните по адресу."),
  ],
  olive: [
    published(P, "Оливки Global Village Selection без косточки", .17, 124.99, "https://5ka.ru/product/olivki-global-village-selection-bez-kostochki-170g--4125699/", { note: "Цена из категории «Оливки, маслины», срок не указан." }),
    published(C, "Оливки SANTA OLIVELLA без косточки", .4, 169, "https://chizhik.club/product/olivki-santa-olivella-bez-kostochki-400g--4317174/", { key:"ch-santa-400" }),
  ],
  rice: [
    published(P, "Рис Мистраль Кубань круглозёрный", .9, 128.99, "https://5ka.ru/catalog/ris--251C53129/"),
    published(P, "Рис Увелка шлифованный круглозёрный", .4, 129.99, "https://5ka.ru/catalog/ris--251C53129/", { pack: "5 × 80 г" }),
  ],
  egg: [
    published(P, "Яйцо куриное Окское категории С1", 10, 125.99, "https://5ka.ru/catalog/yaytsa--251C52032/"),
    published(P, "Яйца Суздальское категории СО", 10, 139.99, "https://5ka.ru/catalog/yaytsa--251C52032/"),
    published(L, "Яйцо куриное Окское категории С1", 10, 119.99, "https://lenta.com/product/yajjco-kurinoe-s1-rossiya-10sht-139201/", { condition: "С Картой №1", regularPrice:126.39, maker:"АО Окское", note: "Цена с Картой №1. Срок не указан." }),
    published(L, "Яйцо куриное Лента С1", 10, 114.99, "https://lenta.com/product/yajjco-kurinoe-s1-rossiya-10sht-680723/", { condition: "С Картой №1", regularPrice:121.09, maker:"АО Птицефабрика Синявинская", note: "Цена с Картой №1. Срок не указан." }),
  ],
  sausage: [
    published(P, "Колбаса Delikaiser Докторская ГОСТ", .35, 139.99, "https://5ka.ru/product/kolbasa-delikaiser-doktorskaya-gost-varenaya-350g--4446701/"),
    published(P, "Колбаса Рублёвский Докторская", .4, 279.99, "https://5ka.ru/catalog/kolbasa--251C70908/"),
    published(P, "Колбаса Мясной дом Бородина Докторская", .5, 519.99, "https://5ka.ru/catalog/kolbasy-delikatesy--251C52434/"),
  ],
  cheese: [
    published(X, "Сыр Маркет Три сыра тёртый 45%", .2, 339.99, "https://www.perekrestok.ru/catalog/syr--268C46162"),
  ],
  butter: [
    published(P, "Масло Домик в деревне 82,5%", .18, 369.99, "https://5ka.ru/catalog/maslo--251C52030/"),
    published(P, "Масло Экомилк Традиционное 82,5%", .16, 199.99, "https://5ka.ru/catalog/maslo--251C52030/"),
  ],
  chicken: [published(P, "Тушка цыплёнка охлаждённая", 1, 244.99, "https://5ka.ru/product/tushka-tsyplenka-okhlazhdennaya--3153446/", { loose: true, note: "Цена из категории «Тушки кур», срок не указан." })],
  pork: [
    published(P, "Шейка свиная бескостная охлаждённая", 1, 512.99, meatUrl, { loose: true }),
    market("Свиная шейка", "350–370"),
  ],
  duck: [
    published(X, "Тушка утёнка Уткино охлаждённая", 1, 319, "https://www.perekrestok.ru/tags/tushka-utenka", { loose: true }),
    published(X, "Тушка утки Утиная Ферма замороженная", 1, 349.99, "https://www.perekrestok.ru/catalog/myaso-ptitsa--268C46803", { loose: true }),
    unavailable(P, "Тушка утки Утиная ферма охлаждённая", 1, "https://5ka.ru/product/tushka-utki-utinaya-ferma-potroshyonaya-okhlazhdyo--4006271/"),
  ],
  surimi: [
    published(X, "Крабовые палочки Vici охлаждённые", .22, 179.99, "https://www.perekrestok.ru/brands/vici--353/krabovoe-myaso--268C46535"),
    published(P, "Крабовые палочки Vici охлаждённые", .22, 139.99, "https://5ka.ru/catalog/ryba-moreprodukty--251C69506/"),
    published(P, "Крабовые палочки Vici пастеризованные", .44, 194.99, "https://5ka.ru/catalog/krabovoe-myaso-palochki--251C13267/"),
    unavailable(L, "Крабовые палочки Vici 200+20 г", .22, "https://lenta.com/product/598290-598290/"),
  ],
  herring: [
    published(P, "Сельдь Fish House Оригинальное филе в масле", .25, 179.99, "https://5ka.ru/catalog/fish-house--251C14369/"),
    published(P, "Сельдь Русское море Селёдочка на перекус, филе", .15, 99.99, "https://5ka.ru/catalog/v-zalivke-masle--251C13263/"),
    published(M, "Сельдь Атлантика малосольное филе в масле", .24, 129.99, "https://magnit.ru/product/1000324372-atlantika_seld_atlanticheskaya_file_kusochki_v_masle_malosolnaya_240g_plastikovaya_banka_ooo_fosfore", { note: "Цена из онлайн-каталога сети. Проверьте адрес." }),
  ],
  trout: [
    published(X, "Форель Vici радужная филе-кусок", .2, 549.99, "https://www.perekrestok.ru/cat/175/p/forel-raduznaa-vici-file-kusok-slabosolenaa-200g-4385583"),
    published(L, "Форель Vici радужная филе-кусок", .2, 349.99, sources[3][1], { condition: "С Картой №1", note: "Цена с Картой №1. Срок не указан." }),
    published(X, "Форель Мирамар филе-кусок", .2, 399.99, "https://www.perekrestok.ru/cat/812/p/forel-miramar-file-kusok-slabosolenaa-200g-4132667"),
  ],
  caviar: [
    market("Икра красная кеты, на вес", "4 000–4 800"),
    market("Икра кеты, розничные ряды", "7 800–9 400", "https://t.me/s/foodcity_official/2762?q=%23%D0%BA%D1%80%D0%B0%D1%81%D0%BD%D0%B0%D1%8F%D0%B8%D0%BA%D1%80%D0%B0", "Справочный диапазон публикации. У разных продавцов цена различается."),
    unavailable(L, "Икра кеты Русские традиции", .08, "https://lenta.com/catalog/ikra-306/?filter.brand-238=russkie-tradicii-11168165"),
    published(X, "Икра кеты Путина зернистая лососёвая солёная", .12, 1849, "https://www.perekrestok.ru/product/ikra-kety-putina-zernistaya-lososyovaya-solyonaya--3689550", { key:"x-putina-120", pack:"120 г" }),
    published(L, "Икра кеты Русские традиции лососёвая зернистая", .08, 1799.99, "https://lenta.com/catalog/ikra-krasnaya-1160/?filter.vesovojj-tovar-353=0-8017695", {
      key:"l-traditions-80", card:true, regularPrice:2631.57, condition:"С Картой №1", region:"Москва · ул. 7-я Кожуховская, 9", note:"Срок акции не указан. Наличие зависит от магазина.",
    }),
    published("ВкусВилл","Икра кеты зернистая охлаждённая",.08,2290,"https://vkusvill.ru/goods/ikra-kety-zernistaya-st-b-okhl-127212/", {
      key:"vv-127212", sourceType:"card", note:"Цена опубликована в категории «Икра». Сверьте адрес.",
    }),
  ],
  baguette: [published(P, "Багет из пекарни ржаной чесночный", 1, 75.99, "https://5ka.ru/catalog/ispekli-dlya-vas--251C13088/", { pack: "180 г" })],
  tart: [published(P, "Тарталетки КиТ для икры", 1, 92.99, "https://5ka.ru/product/tartaletki-kit-dlya-ikry-30sht--2160788/", { pack: "30 шт." })],
  candy: [published(P, "Конфеты Азовская КФ Микс1", .9, 369.99, "https://5ka.ru/catalog/bolshie-upakovki-sladosti--251C53155/")],
  juice: [
    published(X, "Сок Сады Придонья яблоко-груша", 1, 99.99, "https://www.perekrestok.ru/tags/sady-pridonya"),
    published(P, "Сок Добрый яблочный", 1, 129.99, "https://5ka.ru/catalog/soki-nektary--251C13456/"),
    published(P, "Напиток Global Village Гавайский микс", 1.93, 188.99, "https://5ka.ru/catalog/soki-nektary--251C13456/"),
  ],
  water: [
    published(P, "Вода Святой Источник Светлячок негазированная", 1.5, 87.99, "https://5ka.ru/catalog/voda--251C56133/"),
    published(P, "Вода Societe Minerale газированная", 1.5, 72.99, "https://5ka.ru/catalog/societe-minerale--251C43824/"),
  ],
  soda: [
    published(P, "Черноголовка Кола вишня-миндаль", 1.5, 129.99, "https://5ka.ru/catalog/gazirovka--251C39028/"),
    published(P, "Добрый Cola с пониженной калорийностью", 1.5, 147.99, "https://5ka.ru/catalog/gazirovka--251C39028/"),
  ],
  olivier: [
    published(P, "Пятёрочка Кафе Оливье", .5, 284.99, saladUrl),
    published(X, "Перекрёсток Select Оливье с говядиной", .17, 289.99, selectUrl),
    unavailable(X, "Fresh Secret Оливье с курицей", 1, "https://www.perekrestok.ru/catalog/salaty--268C45701", "Текущая цена на упаковку 1 кг не подтверждена."),
    published("ВкусВилл","Салат оливье",.3,338,"https://vkusvill.ru/goods/salat-olive-39458/", {
      key:"vv-39458", sourceType:"card",
    }),
  ],
  shuba: [
    published(P, "Пятёрочка Кафе Сельдь под шубой", .5, 324.99, saladUrl),
    published(X, "Перекрёсток Select Сельдь под шубой", .3, 259.99, selectUrl),
    { ...unavailable("ВкусВилл","Салат Сельдь под шубой",.5,"https://vkusvill.ru/goods/salat-seld-pod-shuboy-71634/","Публичная карточка в этой проверке не показала цену."), key:"vv-71634", sourceType:"card" },
    published("ВкусВилл","Салат сельдь под шубой",.3,314,"https://vkusvill.ru/goods/salat-seld-pod-shuboy-39459/", {
      key:"vv-39459", sourceType:"card",
    }),
  ],
  crab: [
    published(P, "Пятёрочка Кафе Крабовый", .2, 174.99, saladUrl),
    published(X, "Перекрёсток Select Крабовый", .3, 339.99, selectUrl),
    published("ВкусВилл","Салат Крабовый",.16,268,"https://vkusvill.ru/goods/salat-krabovyy-64073/", {
      key:"vv-64073", sourceType:"card",
    }),
  ],
  romaine: [
    published(X, "Салат Романо", 1, 198.99, "https://www.perekrestok.ru/cat/1704/p/salat-romano-1st-67334"),
    published(X, "Ромэн Эксклюзив в горшке", 1, 139.99, "https://www.perekrestok.ru/catalog/salaty--268C62011", { pack: "1 шт. / 250 г" }),
  ],
  breast: [
    published(P, "Первая Свежесть филе грудки охлаждённое", 1, 592.99, meatUrl, { loose: true }),
    published(X, "Первая Свежесть филе грудки охлаждённое", 1, 569.99, "https://www.perekrestok.ru/product/file-grudki-kurinoe-pervaa-svezest-ohlazdennoe-2160069", { loose: true }),
    published(P, "Первая Свежесть слайсы из филе грудки", .45, 239.99, "https://5ka.ru/catalog/myaso-ptitsa--251C70909/"),
  ],
  cherry: [
    published(P, "Черри на ветке", .25, 169.99, "https://5ka.ru/product/tomaty-cherri-na-vetke-250g--4117042/"),
    published(P, "Черри Global Village Selection чёрные", .25, 249.99, vegetableUrl),
  ],
  parmesan: [
    published(X, "Пармезан Азбука сыра 40%", .2, 389.99, "https://www.perekrestok.ru/catalog/syr-parmezan--268C62164"),
    published(X, "Пармезан Маркет 32%", .2, 431.99, "https://www.perekrestok.ru/cat/122/p/syr-parmezan-kusok-32-market-perekrestok-200g-3496416"),
  ],
  dressing: [
    published(X, "Соус Heinz Цезарь", .2, 194.99, "https://www.perekrestok.ru/catalog/zapravki-dlya-salatov--268C46636"),
    published(X, "Соус Kalleh Цезарь", .44, 269.99, "https://www.perekrestok.ru/catalog/zapravki-dlya-salatov--268C46636"),
  ],
  croutons: [published(X, "Сухарики ХрусTeam Багет, Цезарь", .06, 79.99, "https://www.perekrestok.ru/tags/sous-tsezar")],
  lavash: [
    published(P, "Лаваш Выручай Армянский тонкий", 1, 54.99, "https://5ka.ru/catalog/khleb-lavash--251C39022/", { pack: "270 г" }),
    published(P, "Лаваш Рижский Хлеб", 1, 66.99, "https://5ka.ru/product/lavash-rizhskiy-khleb-150g--4315606/", { pack: "150 г" }),
  ],
  cream: [
    published(X, "Сыр творожный Sveza Лёгкий 35%", .15, 109.99, "https://www.perekrestok.ru/tags/syr-bzmzh"),
    published(X, "Кремчиз Маркет с травами и чесноком 60%", .14, 119.99, "https://www.perekrestok.ru/catalog/syr--268C46162"),
    unavailable(Y, "Творожные сыры, категория", null, "https://yarcheplus.ru/catalog/plavlennye-i-tvorozhnye-870"),
  ],
  fries: [
    published(X, "Картофель фри Sunny Fries Julienne", 1, 114.90, friesUrl, { note: "Цена опубликована в категории. Проверьте наличие по адресу." }),
    published(X, "Картофель фри McCain Золотистый", .75, 194.90, friesUrl, { note: "Цена опубликована в категории. Проверьте наличие по адресу." }),
    published(P, "Картофель фри Fry Me Классический", .7, 399.99, frozenUrl),
    { ...archive(X,"Картофель фри Fry Me Классический",.7,249.99,"https://files.perekrestok.ru/static/files/82/6f/b5fc9ef9ee115aa39d0768c33dd8.pdf#page=21","Цена за штуку при покупке двух."), key:"x-fry-me-202410", validFrom:"2024-10-01", validTo:"2024-10-07", minQuantity:2, sourceType:"archive" },
  ],
  wedges: [
    published(P, "Картофель Global Village по-деревенски", .4, 178.99, frozenUrl),
    published(X, "Картофель We Fry по-деревенски со специями", .7, 339.99, friesUrl),
    unavailable(C, "Картофель We Fry по-деревенски со специями", .7, "https://chizhik.club/product/kartofel-we-fry-po-derevenski-so-spetsiyami-zamoro--4130924/"),
    archive(X, "Картофель Fry Me по-деревенски — опубликованная акция", .7, 279.99, "https://files.perekrestok.ru/static/files/1f/0c/8416316c72375b599e4e55c9e05b.pdf#page=22", "Архив каталога. Цена справочная, акция закончилась."),
    { ...archive(C,"Картофель We Fry по-деревенски со специями",.7,189,"https://shopoclick.ru/items/produkty/zamorozka/zamorozka-ovoshchi-griby/kartofel-we-fry-700-g","Снимок агрегатора от 1 декабря. Цена магазина сейчас не подтверждена."), key:"ch-wefry-20261201", checkedAt:"2026-12-01", sourceType:"archive" },
  ],
  chips: [
    published(X, "Чипсы Lay’s с солью", .14, 199.99, "https://www.perekrestok.ru/cat/202/p/cipsy-kartofelnye-lays-s-solu-140g-4210938", { note: "Цена из официальной подборки Lay’s 140, срок не указан." }),
    published(P, "Чипсы Bruto паприка", .12, 189.99, "https://5ka.ru/product/chipsy-bruto-iz-naturalnogo-kartofelya-so-vkusom-p--4321593/"),
  ],
  mackerel: [published(X, "Скумбрия атлантическая Маркет, кусочки холодного копчения", .3, 239.99, "https://www.perekrestok.ru/catalog/ryba-moreprodukty--268C46177")],
  pepper: [published(P, "Перец сладкий, микс", .27, 189.99, "https://5ka.ru/product/perets-miks--1564/")],
  "whole-trout": [
    unavailable(F, "Форель охлаждённая Инарктика 2–3 кг, павильон 556", 1, "https://edoka.ru/", "Оптовая поставка. Для сравнения уточните цену за кг и минимальную партию."),
    published(X,"Форель радужная Перекрёсток, потрошёная с головой",1,999.99,"https://www.perekrestok.ru/product/forel-raduzhnaya-perekryostok-potroshyonaya-s-golo--3996116", {
      key:"x-rainbow-3996116", loose:true, regularPrice:1399, note:"Весовая цена. Вес тушки и наличие подтвердит выбранный магазин.",
    }),
  ],
};
