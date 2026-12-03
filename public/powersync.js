/* powersync.js — browser SQLite sync for Ritual (ADR-008).
   Sleeps until: (1) RITUAL_POWERSYNC.url is a real instance URL and
   (2) a Supabase session exists. Then mirrors public.* rows into local
   SQLite and uploads local writes back through Supabase (RLS-guarded). */
(function () {
  "use strict";

  const cfg = window.RITUAL_POWERSYNC || { url: "" };
  let db = null;
  let status = "idle";

  function log(...a) { console.info("[powersync]", ...a); }

  function buildSchema() {
    if (!window.PowerSync) return null;
    const { Table, column, Schema } = window.PowerSync;
    // USER CONTENT ONLY. Server-ops data (tier, subscription, balances,
    // ledger, caps) lives server-side: it is never synced to this DB.
    return new Schema({
      notebooks: new Table({
        user_id: column.text,
        title: column.text,
        description: column.text,
        tags: column.text,
        notes: column.text,
        body: column.text,
        is_private: column.integer,
        created_at: column.text,
        updated_at: column.text,
      }),
      flashcards: new Table({
        user_id: column.text,
        kind: column.text,
        front: column.text,
        back: column.text,
        lexical: column.text,
        extra: column.text,
        source_ref: column.text,
        tags: column.text,
        created_at: column.text,
        updated_at: column.text,
      }),
      highlights: new Table({
        user_id: column.text,
        ref: column.text,
        text: column.text,
        color: column.text,
        tags: column.text,
        note: column.text,
        created_at: column.text,
      }),
      tags: new Table({
        user_id: column.text,
        name: column.text,
        created_at: column.text,
      }),
      studies: new Table({
        user_id: column.text,
        slug: column.text,
        title: column.text,
        query: column.text,
        study_date: column.text,
        markdown: column.text,
        created_at: column.text,
      }),
      decks: new Table({
        user_id: column.text,
        title: column.text,
        description: column.text,
        config: column.text,
        cards: column.text,
        created_at: column.text,
        updated_at: column.text,
      }),
    });
  }

  class SupabaseConnector {
    async fetchCredentials() {
      const session = window.RitualAuth?.session;
      if (!session || !cfg.url) throw new Error("no supabase session or powersync url");
      return { endpoint: cfg.url, token: session.access_token };
    }

    async uploadData(database) {
      const supabase = window.RitualAuth?.client;
      if (!supabase) throw new Error("no supabase client");
      const transaction = await database.getNextCrudTransaction();
      if (!transaction) return;
      const { UpdateType } = window.PowerSync;
      // Postgres types that arrive from sync as JSON strings and must be
      // real arrays/objects again before supabase-js uploads them.
      const ARRAY_COLS = { notebooks: ["tags", "notes"], flashcards: ["tags"], highlights: ["tags"] };
      const JSON_COLS = { flashcards: ["lexical", "extra"] };
      try {
        for (const op of transaction.crud) {
          const data = { ...op.opData };
          for (const col of ARRAY_COLS[op.table] || []) {
            if (typeof data[col] === "string" && data[col].startsWith("[")) {
              try { data[col] = JSON.parse(data[col]); } catch {}
            }
          }
          for (const col of JSON_COLS[op.table] || []) {
            if (typeof data[col] === "string") {
              try { data[col] = JSON.parse(data[col]); } catch {}
            }
          }
          if (op.op === UpdateType.PUT) {
            await supabase.from(op.table).upsert([{ id: op.id, ...data }]);
          } else if (op.op === UpdateType.PATCH) {
            await supabase.from(op.table).update(data).eq("id", op.id);
          } else if (op.op === UpdateType.DELETE) {
            await supabase.from(op.table).delete().eq("id", op.id);
          }
        }
        await transaction.complete();
      } catch (e) {
        await transaction.abort();
        throw e;
      }
    }
  }

  async function connect() {
    if (status === "connecting" || status === "synced") return; // auth fires twice on boot
    if (!window.RitualAuth?.session) return;
    if (!cfg.url || cfg.url.includes("your-instance-id")) {
      log("dormant — set RITUAL_POWERSYNC.url");
      return;
    }
    if (!window.PowerSync) { log("dormant — vendor bundle missing"); return; }

    status = "connecting";
    db = new window.PowerSync.PowerSyncDatabase({
      schema: buildSchema(),
      database: {
        dbFilename: "ritual-powersync.db",
        vfs: "auto",
        // Same-origin vendored SDK: workers + OPFS persistence work again.
      },
    });
    try {
      log("endpoint:", cfg.url);
      await db.connect(new SupabaseConnector());
      await db.waitForFirstSync?.();
      status = "synced";
      log("connected, first sync complete");
    } catch (e) {
      status = "error";
      console.error("[powersync] connect failure:", e);
    } finally {
      document.dispatchEvent(new CustomEvent("ritual-powersync-status", { detail: { status } }));
    }
  }

  async function disconnect() {
    try { await db?.disconnectAndClear?.(); } catch {}
    db = null;
    status = "idle";
  }

  document.addEventListener("ritual-auth-changed", (e) => {
    if (e.detail?.session) connect();
    else disconnect();
  });

  window.RitualPowerSync = {
    get db() { return db; },
    get status() { return status; },
    connect,
  };
})();
