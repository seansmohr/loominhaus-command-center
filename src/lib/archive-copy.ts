export const ARCHIVABLE_TAGS = ["REMOVE", "ZOMBIE"] as const;
export type ArchivableTag = (typeof ARCHIVABLE_TAGS)[number];

export const ARCHIVE_SHOP = "ds2rih-0h.myshopify.com";

export const MISSING_WRITE_PRODUCTS =
  "The Shopify app is missing the write_products scope. Grant write_products in the Shopify Dev Dashboard for this app (Configuration → Access scopes), release a new app version, then reinstall or re-authorize the app on ds2rih-0h.myshopify.com.";

export function canArchiveTag(tag: string | null | undefined): tag is ArchivableTag {
  return tag === "REMOVE" || tag === "ZOMBIE";
}

export function archiveConfirmCopy(input: { title: string; tag: string; reason: string }): { heading: string; body: string } {
  return {
    heading: `Archive ${input.title}?`,
    body: `${input.tag}: ${input.reason}. This sets it to Archived in Shopify and removes it from the feed.`,
  };
}
