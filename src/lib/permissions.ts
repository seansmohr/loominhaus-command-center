export function canAccess(
  role: string,
  permissions: { tabKey: string; allowed: boolean }[] | "all",
  tab: string,
): boolean {
  if (role === "owner" || permissions === "all") return true;
  const row = permissions.find((permission) => permission.tabKey === tab);
  return Boolean(row?.allowed);
}
