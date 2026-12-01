// Ritual Supabase client config.
// The publishable key is designed for browsers — this file is public by design.
// Server-side secrets (AI keys) live only in Vercel env / .env.local.

window.RITUAL_SUPABASE = {
  url: "https://ytdqqnhvcxqgtrllmimo.supabase.co",
  key: "sb_publishable_HToEcHXER8w55aaDc5VOIA_BEyjOf-9",
};

// Local practice wall: when Ritual runs from localhost, talk to the local stack.
// Append ?prod to the URL to test against production Supabase from the local UI.
if (["localhost", "127.0.0.1"].includes(location.hostname) && !new URLSearchParams(location.search).has("prod")) {
  window.RITUAL_SUPABASE = {
    url: "http://127.0.0.1:54321",
    key: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0",
  };
}
