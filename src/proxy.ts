import { type NextRequest, NextResponse } from "next/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  if (!isSupabaseConfigured()) return NextResponse.next();

  const { response, authenticated, accessStatus, isAdmin } = await updateSession(request);
  const pathname = request.nextUrl.pathname;

  if ((pathname.startsWith("/app") || pathname.startsWith("/admin")) && !authenticated) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  const accessRestricted = authenticated && accessStatus !== "active";
  if ((pathname.startsWith("/app") || pathname.startsWith("/admin")) && accessRestricted) {
    const accessUrl = request.nextUrl.clone();
    accessUrl.pathname = "/access";
    accessUrl.search = "";
    return NextResponse.redirect(accessUrl);
  }

  if (pathname.startsWith("/admin") && !isAdmin) {
    const appUrl = request.nextUrl.clone();
    appUrl.pathname = "/app";
    appUrl.search = "";
    return NextResponse.redirect(appUrl);
  }

  if (pathname === "/access" && authenticated && accessStatus === "active") {
    const appUrl = request.nextUrl.clone();
    appUrl.pathname = "/app";
    appUrl.search = "";
    return NextResponse.redirect(appUrl);
  }

  if (pathname === "/login" && authenticated) {
    const appUrl = request.nextUrl.clone();
    appUrl.pathname = accessStatus === "active" ? "/app" : "/access";
    appUrl.search = "";
    return NextResponse.redirect(appUrl);
  }

  return response;
}

export const config = {
  matcher: ["/((?!\\.well-known(?:/|$)|api/(?:capture|mcp|ai)(?:/|$)|_next/static|_next/image|favicon.ico|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
