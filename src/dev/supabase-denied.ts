// This is a fail-closed boundary, not a Supabase implementation. The local
// bridge cannot use a legacy identity, read legacy data, or perform writes.
// The DEV-only Vite alias maps legacy imports here; MAIN never uses this file.
export const supabase = new Proxy(Object.create(null), {
  get() { throw new Error("Operação Supabase indisponível na ponte de sessão DEV."); },
});
