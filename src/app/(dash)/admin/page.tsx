import { PageIntro } from "@/components/blocks";
import { SettingsForm } from "@/components/actions";
import { getAdmin } from "@/lib/queries";
import { EXPLORER_DAILY_OPERATION_LIMIT } from "@/lib/google-ads-core";
import { SHOPIFY_REQUIRED_SCOPES } from "@/lib/shopify-auth";
import { SimplePost } from "@/components/actions";
import { TitleSettingsForm } from "@/components/rules";
import { getTitleSettings } from "@/lib/product-rules-run";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const data = await getAdmin();
  const titleSettings = await getTitleSettings();
  const ads = data.integrations.googleAds;
  const shop = data.integrations.shopify;
  return (
    <div className="space-y-6">
      <PageIntro title="Admin" lede="One owner can sign in. The permission grid is stored so a teammate can be limited to specific tabs when logins are added. Bots can be pointed at a webhook here or with env vars." />
      <section className="grid gap-3 md:grid-cols-2">
        <article className="rounded-xl bg-card p-4 ring-1 ring-foreground/10 text-sm">
          <h2 className="font-medium">Shopify</h2>
          <p>Mode: {shop.mode}{shop.demoWritesMocked ? " · demo writes use the mock client" : ""}</p>
          <p>Shop: {shop.shopDomain ?? "not set"} · API {shop.apiVersion}</p>
          <p className="mt-2 text-muted-foreground">Required scopes: {SHOPIFY_REQUIRED_SCOPES.join(", ")}. Tokens from the client-credentials grant expire in 24 hours and are refreshed five minutes early. SHOPIFY_ADMIN_TOKEN skips that exchange.</p>
        </article>
        <article className="rounded-xl bg-card p-4 ring-1 ring-foreground/10 text-sm">
          <h2 className="font-medium">Google Ads</h2>
          <p>Mode: {ads.mode}. Developer token is not sent.</p>
          <p>Customer {ads.customerId ?? "not set"}{ads.loginCustomerId ? ` · manager ${ads.loginCustomerId}` : ""}</p>
          <p>Service account: {ads.serviceAccountEmail ?? ads.serviceAccountError ?? "not set"}</p>
          <p>OAuth fallback: {ads.oauthFallbackReady ? "refresh token present" : "not set"}</p>
          <p className="mt-2 text-muted-foreground">
            Explorer access is about {EXPLORER_DAILY_OPERATION_LIMIT.toLocaleString("en-US")} operations a day. Recorded today: {String((data.quota as { operations?: number } | null)?.operations ?? 0)}. Sync waits at least 30 minutes and pulls two date-range GAQL reports, not one call per product.
          </p>
        </article>
      </section>
      <section className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
        <h2 className="mb-2 text-sm font-medium">Title Rename</h2>
        <TitleSettingsForm competitors={titleSettings.competitors} template={titleSettings.template} maxWords={titleSettings.maxWords} />
      </section>
      <section>
        <h2 className="mb-2 text-sm font-medium">Stores</h2>
        <ul className="text-sm">
          {data.stores.map((store) => (
            <li key={store.id}>{store.name} · {store.domain} · {store.myshopifyDomain}</li>
          ))}
        </ul>
      </section>
      <section className="overflow-auto">
        <h2 className="mb-2 text-sm font-medium">Tab permissions</h2>
        <table className="w-full text-xs">
          <thead>
            <tr>
              <th className="px-2 py-1 text-left">Person</th>
              {data.tabs.map((tab) => (
                <th key={tab.key} className="px-1 py-1 text-left">{tab.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.members.map((member) => (
              <tr key={member.id} className="border-t border-border/60">
                <td className="px-2 py-1">{member.name}<div className="text-muted-foreground">{member.role}</div></td>
                {data.tabs.map((tab) => (
                  <td key={tab.key} className="px-1">{member.role === "owner" || member.permissions[tab.key] ? "Yes" : "No"}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="space-y-2">
        <h2 className="text-sm font-medium">Bots</h2>
        {data.bots.map((bot) => (
          <p key={bot.id} className="text-sm">
            {bot.name} · {bot.webhookUrl ? "webhook set" : `set ${bot.envUrl}`} · secret {bot.secretSet ? "set" : `missing ${bot.envSecret}`}
          </p>
        ))}
      </section>
      <section>
        <h2 className="mb-2 text-sm font-medium">Thresholds</h2>
        <SettingsForm settings={data.settings} />
      </section>
      {data.demo ? <SimplePost url="/api/admin/reset-demo" label="Reset demo snapshots" body={{ confirm: "RESET" }} /> : null}
    </div>
  );
}
