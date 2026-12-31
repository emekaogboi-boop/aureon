import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

const supabaseDir = new URL("../../", import.meta.url);

// The parts of a Supabase project the migrations rely on. Supabase grants new public objects to anon
// and authenticated by default, so the migrations' explicit revokes are exercised for real.
const bootstrap = `
  create role anon nologin noinherit;
  create role authenticated nologin noinherit;
  create role service_role nologin noinherit bypassrls;
  create schema auth;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    aud text, role text, email text unique, local_password text,
    is_anonymous boolean not null default false, created_at timestamptz not null default now());
  create function auth.uid() returns uuid language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
      (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $$;
  grant usage on schema auth, public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

export async function readSupabaseFile(path) {
  return readFile(new URL(path, supabaseDir), "utf8");
}

export async function migrationFiles() {
  const names = (await readdir(new URL("migrations/", supabaseDir))).filter(name => name.endsWith(".sql")).sort();
  return ["schema.sql", ...names.map(name => "migrations/" + name)];
}

export async function createDatabase() {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(bootstrap);
  for (const path of await migrationFiles()) {
    try { await db.exec(await readSupabaseFile(path)); }
    catch (error) { throw new Error(path + ": " + error.message, { cause: error }); }
  }
  return db;
}
