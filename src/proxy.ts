import { NextResponse, type NextRequest } from "next/server";
import { readSession } from "@/lib/session";

const OPEN = [
  /^\/login$/,
  /^\/api\/health$/,
  /^\/api\/auth\/login$/,
  /^\/api\/bots\/[^/]+\/reply$/,
  /^\/api\/webhooks\/shopify$/,
  /^\/api\/cron\/(sync|products)$/,
  /^\/api\/import\//,
];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (OPEN.some((pattern) => pattern.test(pathname))) {
    return NextResponse.next();
  }
  const token = request.cookies.get("lh_session")?.value;
  const session = token ? readSession(token, process.env.SESSION_SECRET ?? "") : null;
  if (!session) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  if (pathname === "/") {
    return NextResponse.redirect(new URL("/overview", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
