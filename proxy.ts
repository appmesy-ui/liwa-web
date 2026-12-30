import { NextResponse, type NextRequest } from "next/server";
import { createMiddlewareClient } from "@supabase/auth-helpers-nextjs";

/** Sin sesión, estas pantallas llevan a Entrar y después vuelven a donde se iba. */
export async function proxy(req: NextRequest) {
  const res = NextResponse.next();
  const { data, error } = await createMiddlewareClient({ req, res }).auth.getSession();
  // Un corte de red al renovar la sesión no es no haber entrado
  if (data.session || error?.name === "AuthRetryableFetchError") return res;

  const { pathname, search } = req.nextUrl;
  const url = new URL("/signin", req.nextUrl);
  url.searchParams.set("next", pathname + search);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/dashboard/:path*", "/ai", "/pending/:path*", "/settings/:path*", "/tablet/:path*"],
};
