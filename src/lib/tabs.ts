export type TabKey =
  | "overview"
  | "stores"
  | "ads"
  | "ad-performance"
  | "profit"
  | "analyst"
  | "backend"
  | "tracking"
  | "cogs"
  | "custom-order"
  | "admin"
  | "products"
  | "product-check"
  | "zombies"
  | "cvr"
  | "research"
  | "titles";

export type TabItem = { key: TabKey; href: string; label: string; hint: string };

export const TAB_GROUPS: { label: string; items: TabItem[] }[] = [
  {
    label: "Daily Overview",
    items: [
      { key: "overview", href: "/overview", label: "Overview", hint: "Every store" },
      { key: "stores", href: "/stores", label: "Stores", hint: "One store, deep" },
      { key: "ads", href: "/ads", label: "Ads", hint: "Product ROAS" },
      { key: "ad-performance", href: "/ad-performance", label: "Ad Performance", hint: "Live blend" },
      { key: "profit", href: "/profit", label: "Profit", hint: "After costs" },
      { key: "analyst", href: "/analyst", label: "Analyst", hint: "Ask the numbers" },
    ],
  },
  {
    label: "Back End",
    items: [
      { key: "backend", href: "/backend", label: "Backend", hint: "Refunds and checks" },
      { key: "tracking", href: "/tracking", label: "Tracking & Issues", hint: "Supply chain" },
      { key: "cogs", href: "/cogs", label: "COGS", hint: "Landed cost" },
      { key: "custom-order", href: "/custom-order", label: "Custom Order", hint: "Reroute a supplier" },
      { key: "admin", href: "/admin", label: "Admin", hint: "Access and bots" },
    ],
  },
  {
    label: "Front End",
    items: [
      { key: "products", href: "/products", label: "Products", hint: "Compare-at, daily" },
      { key: "product-check", href: "/product-check", label: "Product Check", hint: "What to fix" },
      { key: "zombies", href: "/zombies", label: "Zombies", hint: "Live, no ads" },
      { key: "cvr", href: "/cvr", label: "CVR", hint: "Change log" },
      { key: "research", href: "/research", label: "Research", hint: "Our data, second look" },
      { key: "titles", href: "/titles", label: "Title Rename", hint: "Merchant titles" },
    ],
  },
];

export const ALL_TABS: TabItem[] = TAB_GROUPS.flatMap((group) => group.items);

export function tabByHref(href: string): TabItem | undefined {
  return ALL_TABS.find((tab) => href === tab.href || href.startsWith(`${tab.href}/`));
}
