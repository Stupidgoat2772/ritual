/* data-layer.js — Ritual's data access on top of the PowerSync SQLite.
   Reads are instant (local DB); writes land in the local DB and ride the
   PowerSync upload queue into RLS-guarded Postgres.
   Exposes window.RitualData with entity-shaped (camelCase) records that
   match what ritual.js historically expected from the old JSON API. */
(function () {
  "use strict";

  const db = () => window.RitualPowerSync?.db || null;
  const uid = () => window.RitualAuth?.session?.user?.id || null;
  const now = () => new Date().toISOString();
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : `id-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const parse = (v, fb) => {
    if (typeof v === "string") { try { return JSON.parse(v); } catch {} }
    return fb;
  };

  function assertReady() {
    if (!db()) throw new Error("sync not connected — sign in first");
    if (!uid()) throw new Error("no session");
  }

  // ── entity mappers: DB rows → the shapes ritual.js renders ─────────
  const mapNotebook = (r) => ({
    id: r.id, title: r.title, description: r.description,
    tags: parse(r.tags, []), notes: parse(r.notes, []),
    body: r.body || "", private: !!r.is_private,
    createdAt: r.created_at,
  });
  const mapFlashcard = (r) => ({
    id: r.id, kind: r.kind, front: r.front, back: r.back,
    lexical: parse(r.lexical, {}), extra: parse(r.extra, {}),
    sourceRef: r.source_ref, tags: parse(r.tags, []),
  });
  const mapHighlight = (r) => ({ id: r.id, ref: r.ref, targetRef: r.ref, text: r.text, color: r.color || "gold", tags: parse(r.tags, []), note: r.note || "", createdAt: r.created_at });
  const mapTag = (r) => ({ id: r.id, name: r.name });
  const mapDeck = (r) => ({ id: r.id, title: r.title, description: r.description, config: parse(r.config, {}), cards: parse(r.cards, []), createdAt: r.created_at, updatedAt: r.updated_at });
  const MAPPERS = { notebooks: mapNotebook, flashcards: mapFlashcard, highlights: mapHighlight, tags: mapTag, decks: mapDeck };

  async function listAll(table) {
    assertReady();
    const rows = await db().getAll(`SELECT * FROM ${table} ORDER BY created_at DESC`);
    const map = MAPPERS[table] || ((r) => r);
    return rows.map(map);
  }

  async function createNotebook({ title, description, body }) {
    assertReady();
    const id = uuid();
    await db().execute(
      "INSERT INTO notebooks (id, user_id, title, description, tags, notes, body, is_private, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [id, uid(), title, description || "", "[]", "[]", body || "", 0, now(), now()]
    );
    return { id, title, description: description || "", tags: [], notes: [], body: body || "", private: false, createdAt: now() };
  }

  async function updateNotebook(id, fields) {
    assertReady();
    const sets = [], args = [];
    if (fields.title !== undefined) { sets.push("title = ?"); args.push(fields.title || "Untitled notebook"); }
    if (fields.description !== undefined) { sets.push("description = ?"); args.push(fields.description || ""); }
    if (fields.body !== undefined) { sets.push("body = ?"); args.push(fields.body || ""); }
    if (fields.private !== undefined) { sets.push("is_private = ?"); args.push(fields.private ? 1 : 0); }
    if (fields.tags !== undefined) { sets.push("tags = ?"); args.push(JSON.stringify(fields.tags || [])); }
    if (fields.notes !== undefined) { sets.push("notes = ?"); args.push(JSON.stringify(fields.notes || [])); }
    if (!sets.length) return;
    sets.push("updated_at = ?"); args.push(now()); args.push(id);
    await db().execute(`UPDATE notebooks SET ${sets.join(", ")} WHERE id = ?`, args);
  }

  async function deleteNotebook(id) {
    assertReady();
    await db().execute("DELETE FROM notebooks WHERE id = ?", [id]);
  }

  async function updateNotebookNotes(id, notes) {
    assertReady();
    await db().execute(
      "UPDATE notebooks SET notes = ?, updated_at = ? WHERE id = ?",
      [JSON.stringify(notes || []), now(), id]
    );
  }

  async function createHighlight({ ref, text, color, tags, id, note }) {
    assertReady();
    const hid = id || uuid();
    await db().execute(
      "INSERT INTO highlights (id, user_id, ref, text, color, tags, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [hid, uid(), ref || "", text || "", color || "gold", JSON.stringify(tags || []), note || "", now()]
    );
    return { id: hid, ref, text, color: color || "gold", tags: tags || [], note: note || "", createdAt: now() };
  }

  async function updateHighlight(id, fields) {
    assertReady();
    const sets = [], args = [];
    if (fields.color !== undefined) { sets.push("color = ?"); args.push(fields.color || "gold"); }
    if (fields.tags !== undefined) { sets.push("tags = ?"); args.push(JSON.stringify(fields.tags || [])); }
    if (fields.note !== undefined) { sets.push("note = ?"); args.push(fields.note || ""); }
    if (!sets.length) return;
    await db().execute(`UPDATE highlights SET ${sets.join(", ")} WHERE id = ?`, [...args, id]);
  }

  async function deleteHighlight(id) {
    assertReady();
    await db().execute("DELETE FROM highlights WHERE id = ?", [id]);
  }

  async function createDeck({ title, description }) {
    assertReady();
    const id = uuid();
    await db().execute(
      "INSERT INTO decks (id, user_id, title, description, config, cards, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [id, uid(), title || "Untitled deck", description || "", "{}", "[]", now(), now()]
    );
    return { id, title: title || "Untitled deck", description: description || "", config: {}, cards: [], createdAt: now(), updatedAt: now() };
  }

  async function updateDeck(id, { title, description, config, cards }) {
    assertReady();
    await db().execute(
      "UPDATE decks SET title = ?, description = ?, config = ?, cards = ?, updated_at = ? WHERE id = ?",
      [title || "Untitled deck", description || "", JSON.stringify(config || {}), JSON.stringify(cards || []), now(), id]
    );
  }

  async function deleteDeck(id) {
    assertReady();
    await db().execute("DELETE FROM decks WHERE id = ?", [id]);
  }

  async function createFlashcard(f) {
    assertReady();
    const id = uuid();
    await db().execute(
      `INSERT INTO flashcards (id, user_id, kind, front, back, lexical, extra, source_ref, tags, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, uid(), f.kind || "custom", f.front || "", f.back || "",
       JSON.stringify(f.lexical || {}), JSON.stringify(f.extra || {}),
       f.sourceRef || "", JSON.stringify(f.tags || []), now(), now()]
    );
    return { id, kind: f.kind || "custom", front: f.front || "", back: f.back || "",
             lexical: f.lexical || {}, extra: f.extra || {}, sourceRef: f.sourceRef || "", tags: f.tags || [] };
  }

  async function updateFlashcard(id, fields) {
    assertReady();
    const sets = [], args = [];
    if (fields.front !== undefined) { sets.push("front = ?"); args.push(fields.front || ""); }
    if (fields.back !== undefined) { sets.push("back = ?"); args.push(fields.back || ""); }
    if (fields.lexical !== undefined) { sets.push("lexical = ?"); args.push(JSON.stringify(fields.lexical || {})); }
    if (fields.extra !== undefined) { sets.push("extra = ?"); args.push(JSON.stringify(fields.extra || {})); }
    if (fields.sourceRef !== undefined) { sets.push("source_ref = ?"); args.push(fields.sourceRef || ""); }
    if (fields.tags !== undefined) { sets.push("tags = ?"); args.push(JSON.stringify(fields.tags || [])); }
    if (!sets.length) return;
    sets.push("updated_at = ?"); args.push(now()); args.push(id);
    await db().execute(`UPDATE flashcards SET ${sets.join(", ")} WHERE id = ?`, args);
  }

  window.RitualData = { listAll, createNotebook, updateNotebook, updateNotebookNotes, deleteNotebook, createFlashcard, updateFlashcard, createHighlight, updateHighlight, deleteHighlight, createDeck, updateDeck, deleteDeck, get ready() { return !!db() && !!uid(); } };
})();
