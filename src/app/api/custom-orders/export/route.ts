import { toCsv } from "@/lib/csv";
import { prisma } from "@/lib/db";
import { requireOwner } from "@/lib/guard";

export async function GET(request: Request) {
  const guard = await requireOwner();
  if (guard.error) return guard.error;
  const format = new URL(request.url).searchParams.get("format") === "json" ? "json" : "csv";
  const orders = await prisma.order.findMany({
    where: { cannotFulfill: true },
    include: { lines: true },
    orderBy: { createdAt: "desc" },
  });
  const rows = orders.flatMap((order) =>
    order.lines.map((line) => ({
      order: order.name,
      email: order.email ?? "",
      ship_to: [order.shippingName, order.address1, order.city, order.province, order.zip, order.country]
        .filter(Boolean)
        .join(", "),
      note: order.cannotFulfillNote ?? "",
      sku: line.sku,
      title: line.title,
      quantity: line.quantity,
      price: Number(line.price),
    })),
  );
  if (format === "json") {
    return new Response(JSON.stringify(rows, null, 2), {
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": "attachment; filename=custom-orders.json",
      },
    });
  }
  return new Response(toCsv(rows), {
    headers: {
      "Content-Type": "text/csv",
      "Content-Disposition": "attachment; filename=custom-orders.csv",
    },
  });
}
