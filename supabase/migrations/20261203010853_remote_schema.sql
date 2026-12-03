SET local check_function_bodies = off;

CREATE ROLE "powersync_a800fb24bb07675d55c0cd4e" WITH NOSUPERUSER INHERIT NOCREATEROLE NOCREATEDB LOGIN REPLICATION BYPASSRLS;

CREATE ROLE "powersync_role" WITH NOSUPERUSER INHERIT NOCREATEROLE NOCREATEDB LOGIN REPLICATION BYPASSRLS;

CREATE TABLE "public"."credits" (
  "id"         uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "user_id"    uuid                     NOT NULL,
  "amount_mc"  integer                  NOT NULL,
  "reason"     text                     NOT NULL,
  "meta"       jsonb                    NOT NULL DEFAULT '{}'::jsonb,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "credits_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."credits"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."feedback" (
  "id"         uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "user_id"    uuid,
  "email"      text,
  "kind"       text                     NOT NULL DEFAULT 'feedback'::text,
  "message"    text                     NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "feedback_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."feedback"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."flashcards" (
  "id"         uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "user_id"    uuid                     NOT NULL,
  "kind"       text                     NOT NULL DEFAULT 'custom'::text,
  "front"      text                     NOT NULL DEFAULT ''::text,
  "back"       text                     NOT NULL DEFAULT ''::text,
  "lexical"    jsonb                    NOT NULL DEFAULT '{}'::jsonb,
  "extra"      jsonb                    NOT NULL DEFAULT '{}'::jsonb,
  "source_ref" text                     NOT NULL DEFAULT ''::text,
  "tags"       text[]                   NOT NULL DEFAULT '{}'::text[],
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "flashcards_kind_check" CHECK ((kind = ANY (ARRAY['word'::text, 'custom'::text]))),
  CONSTRAINT "flashcards_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."flashcards"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."highlights" (
  "id"         uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "user_id"    uuid                     NOT NULL,
  "ref"        text                     NOT NULL,
  "text"       text                     NOT NULL DEFAULT ''::text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "color"      text                     DEFAULT 'gold'::text,
  "tags"       jsonb                    DEFAULT '[]'::jsonb,
  CONSTRAINT "highlights_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."highlights"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."notebooks" (
  "id"          uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "user_id"     uuid                     NOT NULL,
  "title"       text                     NOT NULL DEFAULT ''::text,
  "description" text                     NOT NULL DEFAULT ''::text,
  "tags"        text[]                   NOT NULL DEFAULT '{}'::text[],
  "notes"       text[]                   NOT NULL DEFAULT '{}'::text[],
  "created_at"  timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"  timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "notebooks_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."notebooks"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."studies" (
  "id"         uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "user_id"    uuid                     NOT NULL,
  "slug"       text                     NOT NULL DEFAULT ''::text,
  "title"      text                     NOT NULL DEFAULT ''::text,
  "query"      text                     NOT NULL DEFAULT ''::text,
  "study_date" date,
  "markdown"   text                     NOT NULL DEFAULT ''::text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "cost"       real                     NOT NULL DEFAULT 0,
  CONSTRAINT "studies_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."studies"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."tags" (
  "id"         uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "user_id"    uuid                     NOT NULL,
  "name"       text                     NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "tags_pkey" PRIMARY KEY (id),
  CONSTRAINT "tags_user_id_name_key" UNIQUE (user_id, name)
);

ALTER TABLE "public"."tags"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."users" (
  "id"                uuid                     NOT NULL,
  "subscription"      boolean                  NOT NULL DEFAULT false,
  "tier"              text                     NOT NULL DEFAULT 'free'::text,
  "created_at"        timestamp with time zone NOT NULL DEFAULT now(),
  "email"             text,
  "credit_balance_mc" integer                  NOT NULL DEFAULT 0,
  "demo_credit_mc"    integer                  NOT NULL DEFAULT 0,
  "pro_credits"       integer                  NOT NULL DEFAULT 0,
  "pro_tokens"        bigint                   NOT NULL DEFAULT 0,
  "is_admin"          boolean                  NOT NULL DEFAULT false,
  CONSTRAINT "users_pkey" PRIMARY KEY (id),
  CONSTRAINT "users_tier_check" CHECK ((tier = ANY (ARRAY['free'::text, 'paid'::text])))
);

ALTER TABLE "public"."users"
  ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.admin_replenish_tokens()
  RETURNS bigint
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  uid uuid := auth.uid();
  refilled bigint;
begin
  if uid is null then raise exception 'auth required'; end if;
  if not exists (select 1 from public.users where id = uid and is_admin) then
    raise exception 'not admin';
  end if;
  update public.users
     set pro_tokens = 90000
   where id = uid and is_admin and pro_tokens < 30000
   returning pro_tokens into refilled;
  return coalesce(refilled, 0);
end;
$function$;

CREATE OR REPLACE FUNCTION public.enable_rls_on_new_table()
  RETURNS event_trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  obj record;
begin
  -- Only act on real table creation (not the ALTERs we run below — no recursion),
  -- and never outside an event-trigger context (TG_TAG is null then).
  if tg_tag not in ('CREATE TABLE', 'CREATE TABLE AS') or tg_tag is null then
    return;
  end if;
  for obj in
    select object_identity
    from pg_event_trigger_ddl_commands()
    where object_type = 'table'
      and schema_name = 'public'
  loop
    -- object_identity is server-provided and already quoted — interpolate as-is.
    execute 'alter table ' || obj.object_identity || ' enable row level security';
  end loop;
end;
$function$;

CREATE OR REPLACE FUNCTION public.grant_credits (
  p_user      uuid,
  p_amount_mc integer,
  p_reason    text    DEFAULT 'monthly_grant'::text
)
  RETURNS integer
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare new_balance integer;
begin
  if p_amount_mc <= 0 then raise exception 'grant must be positive'; end if;
  update public.users
     set credit_balance_mc = least(credit_balance_mc + p_amount_mc, 300000)
   where id = p_user
   returning credit_balance_mc into new_balance;
  if new_balance is null then raise exception 'user not found'; end if;
  insert into public.credits (user_id, amount_mc, reason, meta)
    values (p_user, p_amount_mc, p_reason, jsonb_build_object('balance_after_mc', new_balance));
  return new_balance;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."grant_credits"(uuid, integer, text) FROM PUBLIC, "authenticated";

CREATE OR REPLACE FUNCTION public.grant_pro_credits (
  p_user uuid,
  p_n    integer
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  update public.users set pro_credits = p_n where id = p_user;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."grant_pro_credits"(uuid, integer) FROM PUBLIC, "authenticated";

CREATE OR REPLACE FUNCTION public.grant_pro_tokens (
  p_user   uuid,
  p_tokens bigint
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  update public.users set pro_tokens = pro_tokens + p_tokens where id = p_user;
end;
$function$;

REVOKE ALL ON FUNCTION "public"."grant_pro_tokens"(uuid, bigint) FROM PUBLIC, "authenticated";

CREATE OR REPLACE FUNCTION public.handle_new_user()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
begin
  insert into public.users (id, email, pro_tokens)
  values (new.id, new.email, 90000)
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.rls_auto_enable()
  RETURNS event_trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'pg_catalog'
  AS $function$
DECLARE
  cmd record;
  tbl name;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        SELECT c.relname INTO tbl FROM pg_catalog.pg_class c WHERE c.oid = cmd.objid;
        EXECUTE format('alter table if exists %I.%I enable row level security', cmd.schema_name, tbl);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$function$;

CREATE OR REPLACE FUNCTION public.spend_credits (
  p_amount_mc integer,
  p_reason    text,
  p_meta      jsonb   DEFAULT '{}'::jsonb
)
  RETURNS integer
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare uid uuid := auth.uid(); new_balance integer;
begin
  if uid is null then raise exception 'auth required'; end if;
  if p_amount_mc <= 0 then raise exception 'spend must be positive'; end if;
  update public.users
     set credit_balance_mc = credit_balance_mc - p_amount_mc
   where id = uid and credit_balance_mc >= p_amount_mc
   returning credit_balance_mc into new_balance;
  if new_balance is null then raise exception 'insufficient credits'; end if;
  insert into public.credits (user_id, amount_mc, reason, meta)
    values (uid, -p_amount_mc, p_reason, p_meta || jsonb_build_object('balance_after_mc', new_balance));
  return new_balance;
end;
$function$;

CREATE OR REPLACE FUNCTION public.spend_demo_credits (
  p_amount_mc integer,
  p_reason    text,
  p_meta      jsonb   DEFAULT '{}'::jsonb
)
  RETURNS integer
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  uid uuid := auth.uid();
  new_bal integer;
begin
  if uid is null then raise exception 'auth required'; end if;
  if p_amount_mc <= 0 then raise exception 'spend must be positive'; end if;
  update public.users
     set demo_credit_mc = demo_credit_mc - p_amount_mc
   where id = uid and demo_credit_mc >= p_amount_mc
   returning demo_credit_mc into new_bal;
  if new_bal is null then raise exception 'demo budget exhausted'; end if;
  return new_bal;
end;
$function$;

CREATE OR REPLACE FUNCTION public.spend_pro_credit()
  RETURNS integer
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  uid uuid := auth.uid();
  new_credits integer;
begin
  if uid is null then raise exception 'auth required'; end if;
  update public.users
     set pro_credits = pro_credits - 1
   where id = uid and pro_credits > 0
   returning pro_credits into new_credits;
  if new_credits is null then raise exception 'no pro credits remaining'; end if;
  return new_credits;
end;
$function$;

CREATE OR REPLACE FUNCTION public.spend_pro_tokens (
  p_amount bigint
)
  RETURNS bigint
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
declare
  uid uuid := auth.uid();
  remaining bigint;
begin
  if uid is null then raise exception 'auth required'; end if;
  if p_amount <= 0 then raise exception 'amount must be positive'; end if;
  update public.users
     set pro_tokens = pro_tokens - p_amount
   where id = uid and pro_tokens >= p_amount
   returning pro_tokens into remaining;
  if remaining is null then raise exception 'insufficient pro tokens'; end if;
  return remaining;
end;
$function$;

ALTER TABLE "public"."feedback"
  ADD CONSTRAINT "feedback_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE "public"."users"
  ADD CONSTRAINT "users_id_fkey" FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."credits"
  ADD CONSTRAINT "credits_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."flashcards"
  ADD CONSTRAINT "flashcards_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."highlights"
  ADD CONSTRAINT "highlights_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."notebooks"
  ADD CONSTRAINT "notebooks_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."studies"
  ADD CONSTRAINT "studies_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."tags"
  ADD CONSTRAINT "tags_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;

CREATE INDEX credits_user_created_idx ON public.credits USING btree (user_id, created_at DESC);

CREATE INDEX flashcards_user_created_idx ON public.flashcards USING btree (user_id, created_at DESC);

CREATE INDEX highlights_user_created_idx ON public.highlights USING btree (user_id, created_at DESC);

CREATE INDEX notebooks_user_created_idx ON public.notebooks USING btree (user_id, created_at DESC);

CREATE INDEX studies_user_created_idx ON public.studies USING btree (user_id, created_at DESC);

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

CREATE TRIGGER on_auth_user_email_changed
  AFTER UPDATE OF email ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

CREATE POLICY "credits_ledger_own" ON "public"."credits"
  FOR SELECT
  TO "authenticated"
  USING ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "anon can submit feedback" ON "public"."feedback"
  FOR INSERT
  TO "anon"
  WITH CHECK ((user_id IS NULL));

CREATE POLICY "authenticated submits own feedback" ON "public"."feedback"
  FOR INSERT
  TO "authenticated"
  WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "flashcards_delete_own" ON "public"."flashcards"
  FOR DELETE
  TO "authenticated"
  USING ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "flashcards_insert_own" ON "public"."flashcards"
  FOR INSERT
  TO "authenticated"
  WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "flashcards_select_own" ON "public"."flashcards"
  FOR SELECT
  TO "authenticated"
  USING ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "flashcards_update_own" ON "public"."flashcards"
  FOR UPDATE
  TO "authenticated"
  USING ((( SELECT auth.uid() AS uid) = user_id))
  WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "highlights_delete_own" ON "public"."highlights"
  FOR DELETE
  TO "authenticated"
  USING ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "highlights_insert_own" ON "public"."highlights"
  FOR INSERT
  TO "authenticated"
  WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "highlights_select_own" ON "public"."highlights"
  FOR SELECT
  TO "authenticated"
  USING ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "highlights_update_own" ON "public"."highlights"
  FOR UPDATE
  TO "authenticated"
  USING ((( SELECT auth.uid() AS uid) = user_id))
  WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "notebooks_delete_own" ON "public"."notebooks"
  FOR DELETE
  TO "authenticated"
  USING ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "notebooks_insert_own" ON "public"."notebooks"
  FOR INSERT
  TO "authenticated"
  WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "notebooks_select_own" ON "public"."notebooks"
  FOR SELECT
  TO "authenticated"
  USING ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "notebooks_update_own" ON "public"."notebooks"
  FOR UPDATE
  TO "authenticated"
  USING ((( SELECT auth.uid() AS uid) = user_id))
  WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "studies_insert_own" ON "public"."studies"
  FOR INSERT
  TO "authenticated"
  WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "studies_select_own" ON "public"."studies"
  FOR SELECT
  TO "authenticated"
  USING ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "tags_delete_own" ON "public"."tags"
  FOR DELETE
  TO "authenticated"
  USING ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "tags_insert_own" ON "public"."tags"
  FOR INSERT
  TO "authenticated"
  WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "tags_select_own" ON "public"."tags"
  FOR SELECT
  TO "authenticated"
  USING ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "users_select_own" ON "public"."users"
  FOR SELECT
  TO "authenticated"
  USING ((( SELECT auth.uid() AS uid) = id));

CREATE EVENT TRIGGER "enable_rls_on_new_table"
  ON ddl_command_end
  WHEN TAG IN ('CREATE TABLE', 'CREATE TABLE AS')
  EXECUTE FUNCTION "public"."enable_rls_on_new_table"();

CREATE EVENT TRIGGER "ensure_rls"
  ON ddl_command_end
  WHEN TAG IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
  EXECUTE FUNCTION "public"."rls_auto_enable"();

CREATE PUBLICATION "powersync" FOR TABLE "public"."flashcards", "public"."highlights", "public"."notebooks", "public"."studies", "public"."tags", "public"."users" WITH (
  publish = 'insert, update, delete, truncate'
);

COMMENT ON COLUMN "public"."studies"."cost" IS 'Provider cost of this generation in USD (0 for free-tier models). Written server-side by the generation route.';

COMMENT ON COLUMN "public"."users"."credit_balance_mc" IS 'Levi balance in millicredits (1 LC = 1000 mLC = $1 of pro inference). Accrues with pro subscription; spends on any Levi output.';

COMMENT ON COLUMN "public"."users"."demo_credit_mc" IS 'DEMO_MODE budget: millicredits of paid-model chat coverage for free accounts. Seeded 3000 at signup; spendable only through spend_demo_credits(). Drop after demo.';

COMMENT ON COLUMN "public"."users"."email" IS 'Mirror of auth.users.email — maintained by trigger, never written by clients.';

COMMENT ON COLUMN "public"."users"."is_admin" IS 'Admin = paid-tier status; token pool auto-refills to 3 credits when below 1 credit.';

COMMENT ON COLUMN "public"."users"."pro_credits" IS 'December 2026 offer: pro studies remaining for this account (3 granted; use-or-lose — valid only Dec 2026).';

COMMENT ON COLUMN "public"."users"."pro_tokens" IS 'Pro compute in actual API tokens (one pool for chat + studies). 3 launch credits = 48,000 tokens. Grant closes New Year; balance never expires.';

COMMENT ON COLUMN "public"."users"."subscription" IS 'True when the user has a paid subscription.';

COMMENT ON COLUMN "public"."users"."tier" IS 'free | paid. Which server-side AI key the generation function selects.';

COMMENT ON FUNCTION "public"."enable_rls_on_new_table"() IS 'Guard: auto-enables RLS on every new table in public (CREATE TABLE / CREATE TABLE AS). Tables still need explicit policies — RLS without policies denies everything, which is the safe default.';

COMMENT ON FUNCTION "public"."handle_new_user"() IS 'Provisions public.users profile rows and mirrors auth.users.email (create + email change).';

COMMENT ON TABLE "public"."credits" IS 'Ledger of Levi credit movements: +monthly grant, -spend, ±adjustments. Appended by secure functions only.';

COMMENT ON TABLE "public"."users" IS 'One profile per auth user. Tier columns are written only by the service role (Stripe webhook), never by clients.';

REVOKE ALL ON FUNCTION "public"."admin_replenish_tokens"() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."admin_replenish_tokens"() TO "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."admin_replenish_tokens"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."admin_replenish_tokens"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."admin_replenish_tokens"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."enable_rls_on_new_table"() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."enable_rls_on_new_table"() TO "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."enable_rls_on_new_table"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."enable_rls_on_new_table"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."enable_rls_on_new_table"() TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."grant_credits"(uuid, integer, text) TO "anon";

REVOKE ALL ON FUNCTION "public"."grant_credits"(uuid, integer, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."grant_credits"(uuid, integer, text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."grant_credits"(uuid, integer, text) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."grant_pro_credits"(uuid, integer) TO "anon";

REVOKE ALL ON FUNCTION "public"."grant_pro_credits"(uuid, integer) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."grant_pro_credits"(uuid, integer) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."grant_pro_credits"(uuid, integer) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."grant_pro_tokens"(uuid, bigint) TO "anon";

REVOKE ALL ON FUNCTION "public"."grant_pro_tokens"(uuid, bigint) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."grant_pro_tokens"(uuid, bigint) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."grant_pro_tokens"(uuid, bigint) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."handle_new_user"() TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."handle_new_user"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."handle_new_user"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."handle_new_user"() TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."rls_auto_enable"() TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."rls_auto_enable"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."rls_auto_enable"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."rls_auto_enable"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."spend_credits"(integer, text, jsonb) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."spend_credits"(integer, text, jsonb) TO "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."spend_credits"(integer, text, jsonb) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."spend_credits"(integer, text, jsonb) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."spend_credits"(integer, text, jsonb) TO "service_role";

REVOKE ALL ON FUNCTION "public"."spend_demo_credits"(integer, text, jsonb) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."spend_demo_credits"(integer, text, jsonb) TO "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."spend_demo_credits"(integer, text, jsonb) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."spend_demo_credits"(integer, text, jsonb) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."spend_demo_credits"(integer, text, jsonb) TO "service_role";

REVOKE ALL ON FUNCTION "public"."spend_pro_credit"() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."spend_pro_credit"() TO "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."spend_pro_credit"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."spend_pro_credit"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."spend_pro_credit"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."spend_pro_tokens"(bigint) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."spend_pro_tokens"(bigint) TO "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."spend_pro_tokens"(bigint) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."spend_pro_tokens"(bigint) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."spend_pro_tokens"(bigint) TO "service_role";

REVOKE ALL ON SCHEMA "public" FROM "powersync_a800fb24bb07675d55c0cd4e";

GRANT USAGE ON SCHEMA "public" TO "powersync_a800fb24bb07675d55c0cd4e";

REVOKE ALL ON SCHEMA "public" FROM "powersync_role";

GRANT USAGE ON SCHEMA "public" TO "powersync_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."credits" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."credits" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."credits" TO "postgres";

GRANT SELECT ON TABLE "public"."credits" TO "powersync_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."credits" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."feedback" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."feedback" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."feedback" TO "postgres";

GRANT SELECT ON TABLE "public"."feedback" TO "powersync_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."feedback" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."flashcards" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."flashcards" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."flashcards" TO "postgres";

GRANT SELECT ON TABLE "public"."flashcards" TO "powersync_a800fb24bb07675d55c0cd4e", "powersync_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."flashcards" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."highlights" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."highlights" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."highlights" TO "postgres";

GRANT SELECT ON TABLE "public"."highlights" TO "powersync_a800fb24bb07675d55c0cd4e", "powersync_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."highlights" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."notebooks" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."notebooks" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."notebooks" TO "postgres";

GRANT SELECT ON TABLE "public"."notebooks" TO "powersync_a800fb24bb07675d55c0cd4e", "powersync_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."notebooks" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."studies" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."studies" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."studies" TO "postgres";

GRANT SELECT ON TABLE "public"."studies" TO "powersync_a800fb24bb07675d55c0cd4e", "powersync_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."studies" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."tags" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."tags" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."tags" TO "postgres";

GRANT SELECT ON TABLE "public"."tags" TO "powersync_a800fb24bb07675d55c0cd4e", "powersync_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."tags" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."users" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."users" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."users" TO "postgres";

GRANT SELECT ON TABLE "public"."users" TO "powersync_a800fb24bb07675d55c0cd4e", "powersync_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."users" TO "service_role";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT SELECT ON TABLES TO "powersync_role";

