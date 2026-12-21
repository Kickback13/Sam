import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import type { Database } from "@/lib/db/types";
import { supabasePublishableKey, supabaseUrl } from "@/lib/env";

export const LAST_WORKSPACE_COOKIE = "h4a_last_ws";

const PUBLIC_PATHS = [
  "/login",
  "/auth",
  "/invite",
  "/r",
  "/api/inbound",
  "/api/inngest",
  // One-click email unsubscribe (Phase 4): must work without signing in.
  "/unsubscribe",
  "/api/unsubscribe",
  // AI receptionist webhooks (Phase 7): token + provider signature, no login.
  "/api/receptionist",
  // Booking page (Phase 4C): leads book without an account; Sam's private calendar feed.
  "/b",
  "/api/calendar",
  // Texting (Phase 4D): Twilio inbound + delivery-status webhooks (token/signature, no login).
  "/api/sms",
  // Web forms that replace the GoHighLevel forms (ADR-065): seller leads, job applications.
  "/f",
];

// Network (Phase 6): the invite page and the install files (manifest, icons) open without a login;
// the rest of /n/<slug> requires one.
const PUBLIC_NETWORK = /^\/n\/[a-z0-9-]+\/(join\/[0-9a-f]+|manifest\.webmanifest|icon\/\d+)$/;

function isPublic(pathname: string) {
  return (
    PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`)) ||
    PUBLIC_NETWORK.test(pathname)
  );
}

/**
 * Refreshes the Supabase session cookie on every request, sends signed-out
 * users to /login, and remembers the last workspace the user opened.
 */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient<Database>(supabaseUrl(), supabasePublishableKey(), {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
        for (const [key, value] of Object.entries(headers ?? {})) {
          response.headers.set(key, value);
        }
      },
    },
  });

  // Do not run code between createServerClient and getClaims().
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);
  const { pathname, search } = request.nextUrl;

  if (!signedIn && !isPublic(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    if (pathname !== "/") url.searchParams.set("next", `${pathname}${search}`);
    const redirect = NextResponse.redirect(url);
    for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
    return redirect;
  }

  const match = pathname.match(/^\/w\/([a-z0-9-]+)(?:\/|$)/);
  if (signedIn && match && request.cookies.get(LAST_WORKSPACE_COOKIE)?.value !== match[1]) {
    response.cookies.set(LAST_WORKSPACE_COOKIE, match[1], {
      path: "/",
      sameSite: "lax",
      httpOnly: true,
      secure: request.nextUrl.protocol === "https:",
      maxAge: 60 * 60 * 24 * 365,
    });
  }

  return response;
}
