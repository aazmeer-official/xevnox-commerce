// What the shop starts with. Change it before "setup", or later in the dashboard. Prices are whole numbers in the smallest unit: 1900 is 19.00.
const picture = (name) => [`http://localhost:3000/samples/${name}.svg`];
const sizes = (sku, price, stock) =>
  ["S", "M", "L"].map((size) => ({ sku: `${sku}-${size}`, title: size, options: { size }, price, stock, weightGrams: 300 }));
const single = (sku, price, stock, weightGrams) => [{ sku, title: "Default", price, stock, weightGrams }];

/** [name, name of the category above] */
export const categories = [["Clothing"], ["Shirts", "Clothing"], ["Home"]];
export const products = [
  {
    title: "Everyday shirt",
    slug: "everyday-shirt",
    category: "Shirts",
    tags: ["cotton"],
    images: picture("shirt"),
    featured: true,
    description: "Heavy cotton that keeps its shape.",
    variants: sizes("SHIRT", 2900, 12),
  },
  {
    title: "Work jacket",
    slug: "work-jacket",
    category: "Clothing",
    tags: ["cotton"],
    images: picture("jacket"),
    description: "Four pockets and a collar that stands up to wind.",
    variants: sizes("JACKET", 8900, 5),
  },
  {
    title: "Canvas bag",
    slug: "canvas-bag",
    category: "Clothing",
    tags: ["canvas"],
    images: picture("bag"),
    description: "Holds a laptop, a lunch and a jumper.",
    variants: single("BAG", 3900, 20, 450),
  },
  {
    title: "Stoneware mug",
    slug: "stoneware-mug",
    category: "Home",
    tags: ["kitchen"],
    images: picture("mug"),
    featured: true,
    description: "Takes 350 ml and survives the dishwasher.",
    variants: single("MUG", 1600, 40, 380),
  },
  {
    title: "Desk lamp",
    slug: "desk-lamp",
    category: "Home",
    tags: ["light"],
    images: picture("lamp"),
    description: "Warm light, and an arm that stays where you put it.",
    variants: single("LAMP", 5400, 8, 1200),
  },
  {
    title: "Notebook",
    slug: "notebook",
    category: "Home",
    tags: ["paper"],
    images: picture("notebook"),
    description: "160 blank pages that lie flat.",
    variants: single("NOTEBOOK", 900, 60, 250),
  },
];
