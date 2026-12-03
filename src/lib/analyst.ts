export type AnalystContext = {
  storeName: string;
  demo: boolean;
  revenue7: number;
  adSpend7: number;
  roas7: number | null;
  roas30: number | null;
  profit7: number;
  refunds7: number;
  zombies: string[];
  highCogs: { title: string; percent: number }[];
  spendWithoutSales: string[];
  dropping: string[];
  highCpc: string[];
  stuck: number;
  pendingTitles: number;
  pendingPrices: number;
};

export function answerFromData(question: string, data: AnalystContext): string {
  const q = question.toLowerCase();
  const source = data.demo
    ? "Figures below are calculated from the demo snapshots in Postgres."
    : "Figures below are calculated from the latest synced snapshots.";
  const roas7 = data.roas7 == null ? "n/a" : data.roas7.toFixed(2);
  const roas30 = data.roas30 == null ? "n/a" : data.roas30.toFixed(2);

  if (/roas|ads?|spend/.test(q)) {
    return [
      source,
      `${data.storeName} blended ROAS is ${roas7} over 7 days (revenue ${money(data.revenue7)} / ad spend ${money(data.adSpend7)}) and ${roas30} over 30 days.`,
      data.dropping.length
        ? `ROAS is dropping on: ${data.dropping.join(", ")}.`
        : "No product is currently flagged for a dropping ROAS.",
      data.highCpc.length
        ? `CPC is above the threshold on: ${data.highCpc.join(", ")}.`
        : "No product is over the CPC threshold.",
    ].join(" ");
  }
  if (/profit|margin|fee/.test(q)) {
    return `${source} Profit over the last 7 days is ${money(data.profit7)} after COGS, ad spend, payment fees, and refunds. Refunds in that window are ${money(data.refunds7)}.`;
  }
  if (/zombie/.test(q)) {
    return data.zombies.length
      ? `${source} ${data.zombies.length} live products have no ad spend or impressions past the age threshold: ${data.zombies.join(", ")}. Removal still needs your approval.`
      : `${source} No zombies match the current thresholds.`;
  }
  if (/cogs|cost|price/.test(q)) {
    return data.highCogs.length
      ? `${source} ${data.highCogs.length} products are over the COGS ceiling: ${data.highCogs
          .map((row) => `${row.title} (${row.percent.toFixed(1)}%)`)
          .join(", ")}. ${data.pendingPrices} price suggestions are waiting for approval. Nothing is written to Shopify until you approve it.`
      : `${source} No product is over the COGS ceiling.`;
  }
  if (/title|keyword/.test(q)) {
    return `${source} ${data.pendingTitles} title suggestions are waiting. Approving one updates that product in Shopify and writes a CVR log entry.`;
  }
  if (/track|stuck|ship/.test(q)) {
    return `${source} ${data.stuck} shipments are in the stuck bucket under the current day threshold. The Tracking tab splits pickup, exceptions, expired labels, failed attempts, and fulfilled orders with no tracking number.`;
  }
  if (/refund/.test(q)) {
    return `${source} Refunds over the last 7 days total ${money(data.refunds7)}. Open refund issues are listed on the Backend tab.`;
  }
  return [
    source,
    `${data.storeName}: 7-day revenue ${money(data.revenue7)}, ad spend ${money(data.adSpend7)}, ROAS ${roas7}, profit ${money(data.profit7)}.`,
    data.zombies.length ? `${data.zombies.length} zombies.` : "No zombies.",
    data.spendWithoutSales.length
      ? `Spend without sales: ${data.spendWithoutSales.join(", ")}.`
      : "No product is spending without sales.",
    "Ask about ROAS, profit, zombies, COGS, titles, tracking, or refunds. If a bot webhook is configured, this note is replaced by that assistant.",
  ].join(" ");
}

function money(value: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value);
}
