import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

type CookieToSet = { name: string; value: string; options: CookieOptions };

// Canonical @supabase/ssr session-refresh pattern (Supabase docs,
// successor to the older createClient-returns-response snippet).
export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL || "https://ytdqqnhvcxqgtrllmimo.supabase.co",
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "sb_publishable_HToEcHXER8w55aaDc5VOIA_BEyjOf-9",
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: CookieToSet[]) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // IMPORTANT: nothing between createServerClient and auth.getUser()
  // — otherwise cached tokens won't refresh and the session dies.
  await supabase.auth.getUser();

  // Route-level access control lands with the real routes (generate, user…).
  return supabaseResponse;
}
