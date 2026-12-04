import { DemoBanner, NotConnected, PageIntro } from "@/components/blocks";
import { AdsTable } from "@/components/ads-table";
import { getAds } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function AdsPage({ searchParams }: { searchParams?: Promise<{ preview?: string }> }) {
  const params = searchParams ? await searchParams : {};
  const data = await getAds();
  const connected = data.google.mode !== "unconfigured";
  return (
    <div>
      <PageIntro
        title="Ads"
        lede="ROAS is Shopify net revenue (after refunds) divided by Google Ads spend, over 30, 14, and 7 days. Hover a figure for Google conversion value and impressions. ATC and checkout rates use WeTracked conversion actions attributed to ads, not all store traffic. REMOVE and ZOMBIE rows have an Archive button; confirming archives the product in Shopify (ds2rih-0h.myshopify.com) and it drops out of the feed."
      />
      <DemoBanner visibility={data.visibility} />
      {data.visibility !== "demo" && !connected && data.rows.length === 0 ? (
        <NotConnected
          title="Google Ads is not connected"
          detail="Set GOOGLE_ADS_SERVICE_ACCOUNT_JSON and GOOGLE_ADS_CUSTOMER_ID. Add the service account as a user in the Google Ads account. OAuth refresh-token auth is the fallback. A developer token is not required."
        />
      ) : (
        <AdsTable rows={data.rows} tags={data.tags} previewArchive={params.preview === "archive"} funnelProductLevel={data.funnelProductLevel} />
      )}
    </div>
  );
}
