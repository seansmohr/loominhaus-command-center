import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/guard";
import { archiveTaggedProduct, liveArchiveDeps } from "@/lib/archive-product";

export async function POST(request: Request) {
  const guard = await requireOwner();
  if (guard.error) return guard.error;
  const body = (await request.json().catch(() => ({}))) as { productId?: string };
  const productId = body.productId?.trim();
  if (!productId) return NextResponse.json({ error: "productId is required" }, { status: 400 });
  const result = await archiveTaggedProduct(await liveArchiveDeps(), productId);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({
    ok: true,
    title: result.title,
    tag: result.tag,
    reason: result.reason,
    shopifyWriteId: result.shopifyWriteId ?? null,
  });
}
