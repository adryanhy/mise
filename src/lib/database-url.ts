/**
 * The Supabase signs the certificates of its database with its own authority,
 * which no system trusts by default. Without it, the driver either refuses the
 * connection or, without TLS settings, sends the password in clear text.
 */
export const SUPABASE_CA_FILE = "prisma/supabase-ca.crt";

// Every TLS setting of the URL, such as `ssl=0`, `sslmode` or `sslrootcert`,
// in any case. Left in the URL, they would replace the forced settings.
const TLS_PARAM = /^(ssl|uselibpqcompat)/i;

function withoutTlsParams(value: string): URL {
  const url = new URL(value);
  for (const name of [...url.searchParams.keys()]) {
    if (TLS_PARAM.test(name)) url.searchParams.delete(name);
  }
  return url;
}

export function isSupabaseHost(value: string): boolean {
  return /\.supabase\.(com|co)$/.test(new URL(value).hostname);
}

/** Options of the application pool, with TLS forced for the Supabase. */
export function appPoolConfig(value: string, supabaseCa: string) {
  // Without a limit, a database that does not answer holds the request until
  // the function times out.
  const base = { connectionTimeoutMillis: 5_000 };
  if (!isSupabaseHost(value)) return { ...base, connectionString: value };

  const url = withoutTlsParams(value);
  return { ...base, connectionString: url.href, ssl: { ca: supabaseCa } };
}

/** URL of the migrations, which check the certificate of the Supabase. */
export function migrationUrl(value: string, caPath: string): string {
  if (!value || !isSupabaseHost(value)) return value;

  const url = withoutTlsParams(value);
  url.searchParams.set("sslmode", "require");
  url.searchParams.set("sslaccept", "strict");
  url.searchParams.set("sslcert", caPath);
  return url.href;
}
