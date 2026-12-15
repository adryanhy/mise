import { NextResponse, type NextRequest } from "next/server";
import { checkSessionCookie, isSessionCookie } from "@/server/session-cookie";
import { createAuthClient, sessionCookieOptions } from "@/server/supabase";

const PRIVATE = "private, no-store";
const PUBLIC_PAGES = ["/login", "/recuperar-senha", "/nova-senha"];

/** Hides the session from the rest of the application. */
function withoutSession(request: NextRequest, deleteCookies: boolean) {
  const names = request.cookies.getAll().filter(isSessionCookie);
  for (const { name } of names) request.cookies.delete(name);

  const response = NextResponse.next({ request });
  if (deleteCookies) {
    // In actions, Next.js repeats the cookie and loses a maxAge of 0.
    const options = { ...sessionCookieOptions(), expires: new Date(0) };
    for (const { name } of names) response.cookies.set(name, "", options);
    response.headers.set("Cache-Control", PRIVATE);
  }
  return response;
}

/**
 * Refuses invented session cookies, refreshes the real ones and sends visitors
 * to the login page. It is not the protection of the panel: that is
 * requireUser, in src/server/auth.ts.
 */
export async function proxy(request: NextRequest) {
  const check = await checkSessionCookie(request.cookies.getAll());
  let response: NextResponse;
  let isSignedIn = false;

  if (check.status === "accepted") {
    response = NextResponse.next({ request });
    const supabase = createAuthClient({
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
        // They stop any cache from keeping a response that has a session.
        for (const [name, value] of Object.entries(headers)) {
          response.headers.set(name, value);
        }
      },
    });
    const { data } = await supabase.auth.getClaims(undefined, {
      jwks: { keys: check.keys },
    });
    isSignedIn = data !== null;
  } else {
    // Without the keys the session may be real, so the browser keeps it.
    response = withoutSession(request, check.status === "refused");
  }

  const { pathname, search } = request.nextUrl;
  // Actions and routes answer for themselves: a redirect here would break them.
  const isRead = request.method === "GET" || request.method === "HEAD";
  if (isSignedIn || PUBLIC_PAGES.includes(pathname) || !isRead) return response;

  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  if (pathname !== "/") url.searchParams.set("next", pathname + search);

  const redirect = NextResponse.redirect(url);
  for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
  redirect.headers.set("Cache-Control", PRIVATE);
  return redirect;
}

export const config = {
  matcher: ["/((?!api/health$|_next/static/|_next/image$|favicon.ico$).*)"],
};
