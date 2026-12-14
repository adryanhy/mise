import { NextResponse, type NextRequest } from "next/server";
import { createAuthClient } from "@/server/supabase";

/**
 * Refreshes the session cookies and sends visitors to the login page. It is not
 * the protection of the panel: that is requireUser, in src/server/auth.ts.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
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

  const { data } = await supabase.auth.getClaims();
  const { pathname, search } = request.nextUrl;
  // A server action answers for itself, because a redirect here would break it.
  const isRead = request.method === "GET" || request.method === "HEAD";
  if (data || pathname === "/login" || !isRead) return response;

  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  if (pathname !== "/") url.searchParams.set("next", pathname + search);

  const redirect = NextResponse.redirect(url);
  for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
  redirect.headers.set("Cache-Control", "private, no-store");
  return redirect;
}

export const config = {
  matcher: ["/((?!api/health$|_next/static/|_next/image$|favicon.ico$).*)"],
};
