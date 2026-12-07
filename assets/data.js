import { offersByProduct, sources } from "./prices.js";

export { sources };

export const stages = {
  early: { short: "Заранее", dates: "7–26 декабря", day: "7–26", date: "2026-12-07", title: "Заранее у дома", description: "Консервы, рис, напитки и снеки. Сравните цену за кг или литр, а у заморозки проверьте место в морозилке." },
  market: { short: "Food City", dates: "27 декабря", day: "27", date: "2026-12-27", title: "Поездка на Food City", description: "Сравните шейку, мандарины, яблоки и рыбу с розницей. Берите объём, который окупает дорогу и подходит для хранения." },
  late: { short: "Перед праздником", dates: "29–31 декабря", day: "29–31", date: "2026-12-29", title: "Свежие продукты к столу", description: "Хлеб, зелень, овощи, готовые салаты и рыбная нарезка. Сверьте сроки на упаковке перед покупкой." },
};

const vegetables = "Овощи и зелень";
const fruit = "Фрукты";
const pantry = "Бакалея и консервы";
const dairy = "Молочное и яйца";
const meat = "Мясо и птица";
const fish = "Рыба и икра";
const bread = "Хлеб и сладкое";
const drinks = "Напитки";
const ready = "Готовые салаты";
const snacks = "Гарниры и снеки";

// The quantity for each recipe uses the product's base unit: kg, l, pieces or packs.
const entries = [
  ["potato", "Картофель", vegetables, "кг", "market"],
  ["carrot", "Морковь", vegetables, "кг", "early"],
  ["beet", "Свёкла", vegetables, "кг", "early"],
  ["onion", "Лук репчатый", vegetables, "кг", "early"],
  ["cucumber", "Огурцы свежие", vegetables, "кг", "late"],
  ["tomato", "Помидоры", vegetables, "кг", "late"],
  ["greens", "Укроп и зелень", vegetables, "кг", "late"],
  ["mandarin", "Мандарины", fruit, "кг", "market"],
  ["apple", "Яблоки", fruit, "кг", "market"],
  ["pomegranate", "Гранат", fruit, "кг", "market"],
  ["grape", "Виноград", fruit, "кг", "late"],
  ["pineapple", "Ананас", fruit, "шт.", "market"],
  ["pea", "Горошек консервированный", pantry, "кг", "early"],
  ["corn", "Кукуруза консервированная", pantry, "кг", "early"],
  ["pickle", "Корнишоны маринованные", pantry, "кг", "early"],
  ["mayonnaise", "Майонез", pantry, "л", "early"],
  ["olive", "Оливки", pantry, "кг", "early"],
  ["rice", "Рис", pantry, "кг", "early"],
  ["egg", "Яйца", dairy, "шт.", "late"],
  ["sausage", "Колбаса варёная", meat, "кг", "late"],
  ["cheese", "Сыр полутвёрдый", dairy, "кг", "late"],
  ["butter", "Масло сливочное", dairy, "кг", "late"],
  ["chicken", "Курица целая", meat, "кг", "late"],
  ["pork", "Свинина, шейка", meat, "кг", "market"],
  ["duck", "Утка целая", meat, "кг", "market"],
  ["surimi", "Крабовые палочки", fish, "кг", "late"],
  ["herring", "Сельдь, филе", fish, "кг", "late"],
  ["trout", "Форель слабосолёная", fish, "кг", "late"],
  ["caviar", "Икра кеты натуральная", fish, "кг", "market"],
  ["baguette", "Багет", bread, "шт.", "late"],
  ["tart", "Тарталетки", bread, "уп.", "early"],
  ["candy", "Конфеты", bread, "кг", "early"],
  ["juice", "Сок или нектар", drinks, "л", "early"],
  ["water", "Вода питьевая", drinks, "л", "early"],
  ["soda", "Лимонад и газировка", drinks, "л", "early"],
  ["olivier", "Оливье готовый", ready, "кг", "late"],
  ["shuba", "Сельдь под шубой готовая", ready, "кг", "late"],
  ["crab", "Крабовый салат готовый", ready, "кг", "late"],
  ["romaine", "Салат ромэн", vegetables, "шт.", "late"],
  ["breast", "Куриное филе", meat, "кг", "late"],
  ["cherry", "Томаты черри", vegetables, "кг", "late"],
  ["parmesan", "Пармезан", dairy, "кг", "late"],
  ["dressing", "Соус «Цезарь»", pantry, "л", "early"],
  ["croutons", "Сухарики", pantry, "кг", "early"],
  ["lavash", "Лаваш", bread, "уп.", "late"],
  ["cream", "Творожный сыр", dairy, "кг", "late"],
  ["fries", "Картофель фри замороженный", snacks, "кг", "early"],
  ["wedges", "Картофель по-деревенски замороженный", snacks, "кг", "early"],
  ["chips", "Чипсы и снеки", snacks, "кг", "early"],
  ["mackerel", "Скумбрия копчёная", fish, "кг", "late"],
  ["pepper", "Перец сладкий", vegetables, "кг", "late"],
  ["whole-trout", "Форель целая охлаждённая", fish, "кг", "market"],
];

export const products = Object.fromEntries(entries.map(([id, name, category, unit, stage]) => [
  id, { id, name, category, unit, stage, offers: (offersByProduct[id] || []).map((offer, index) => ({
    checkedAt: "2026-12-07", region: "Москва и МО · цена сайта, адрес уточняется",
    availability: "unknown", ...offer, key: offer.key || String(index),
    card: offer.card ?? /картой/i.test(offer.condition || ""),
  })) },
]));

export const mealCategories = [
  ["all", "Все блюда"], ["salads", "Салаты"], ["starters", "Закуски"],
  ["hot", "Горячее"], ["sides", "Гарниры и снеки"], ["other", "Фрукты и напитки"],
];

const dishes = [
  ["olivier", "Оливье", "salads", { potato: .7, carrot: .3, pea: .4, pickle: .26, mayonnaise: .17, egg: 5, sausage: .4 }],
  ["shuba", "Сельдь под шубой", "salads", { potato: .5, carrot: .3, beet: .5, onion: .15, mayonnaise: .2, egg: 3, herring: .4 }],
  ["crab", "Крабовый салат", "salads", { surimi: .44, corn: .34, rice: .12, egg: 4, mayonnaise: .14, cucumber: .3 }],
  ["caesar", "Цезарь с курицей", "salads", { romaine: 2, breast: .8, cherry: .5, parmesan: .18, dressing: .18, croutons: .12 }],
  ["roll", "Рулет из лаваша с форелью", "starters", { lavash: 2, cream: .35, trout: .32, cucumber: .25, greens: .03 }],
  ["caviar", "Бутерброды с красной икрой", "starters", { caviar: .1, butter: .12, baguette: 1 }],
  ["fish", "Рыбная тарелка", "starters", { trout: .2, mackerel: .25, herring: .2, greens: .02 }],
  ["roast", "Запечённое мясо с овощами", "hot", { pork: 1.5, potato: 1.5, onion: .3, carrot: .4, pepper: .35 }],
  ["gratin", "Картофель с мясом под сыром", "hot", { potato: 1.5, pork: 1.1, mayonnaise: .25, cheese: .4, onion: .3 }],
  ["fries", "Картофель фри", "sides", { fries: .9 }],
  ["wedges", "Картофель по-деревенски", "sides", { wedges: 1.2 }],
  ["snacks", "Чипсы и снеки", "sides", { chips: .28 }],
  ["fruit", "Фруктовая тарелка", "other", { mandarin: 1.2, apple: .7, pomegranate: .5, grape: .7 }],
  ["drinks", "Безалкогольные напитки", "other", { juice: 3, water: 3, soda: 2 }],
];

const readyMeals = new Set(["olivier", "shuba", "crab"]);
export const meals = dishes.map(([id, name, category, ingredients]) => ({
  id, name, category, ingredients, ready: readyMeals.has(id) ? id : null,
}));

export const analogs = {
  tomato: ["cherry"], cherry: ["tomato"], trout: ["herring"], herring: ["trout", "mackerel"],
  mackerel: ["herring"], breast: ["pork"], cheese: ["parmesan"], parmesan: ["cheese"],
  mandarin: ["apple", "grape"], apple: ["mandarin"], grape: ["apple"],
  fries: ["wedges"], wedges: ["fries"], soda: ["juice", "water"], juice: ["soda", "water"],
};

export const tasks = [
  "Составить меню и список гостей", "Проверить запасы дома", "Купить консервы и соусы",
  "Купить соки, воду, сладости и бакалею", "26 декабря сверить новые каталоги", "Проверить место в морозилке",
  "27 декабря уточнить минимальные партии и цену за кг", "Сравнить цены перед покупкой на рынке",
  "Проверить маркировку и упаковку", "29–31 декабря купить свежие овощи и зелень",
  "Купить готовую рыбную нарезку и хлеб", "Сверить итоговые расходы",
];

export const compareProducts = ["mandarin", "pork", "apple", "potato"];
