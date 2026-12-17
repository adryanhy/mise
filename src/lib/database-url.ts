/**
 * The Supabase signs the certificates of its database with its own authority,
 * which no system trusts by default. Without it, the driver either refuses the
 * connection or, without TLS settings, sends the password in clear text.
 */
export const SUPABASE_CA_FILE = "prisma/supabase-ca.crt";

const TLS_PARAMS = [
  "sslmode",
  "sslaccept",
  "sslcert",
  "sslkey",
  "sslrootcert",
  "sslidentity",
  "sslpassword",
  "sslnegotiation",
  "uselibpqcompat",
];

export function isSupabaseHost(value: string): boolean {
  return /\.supabase\.(com|co)$/.test(new URL(value).hostname);
}

/** Options of the application pool, with TLS forced for the Supabase. */
export function appPoolConfig(value: string, supabaseCa: string) {
  // Without a limit, a database that does not answer holds the request until
  // the function times out.
  const base = { connectionTimeoutMillis: 5_000 };
  if (!isSupabaseHost(value)) return { ...base, connectionString: value };

  // In the URL, these would replace the `ssl` option below.
  const url = new URL(value);
  for (const name of TLS_PARAMS) url.searchParams.delete(name);
  return { ...base, connectionString: url.href, ssl: { ca: supabaseCa } };
}

/** URL of the migrations, which check the certificate of the Supabase. */
export function migrationUrl(value: string, caPath: string): string {
  if (!value || !isSupabaseHost(value)) return value;

  const url = new URL(value);
  for (const name of TLS_PARAMS) url.searchParams.delete(name);
  url.searchParams.set("sslmode", "require");
  url.searchParams.set("sslaccept", "strict");
  url.searchParams.set("sslcert", caPath);
  return url.href;
}
