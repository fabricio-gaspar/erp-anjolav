// Core DEV only: reject unsafe query/hash links before importing the app.
// The current backend's console mode puts tokens in a query and logs them;
// do not automatically consume, copy, or forward those links.
export function rejectRecoveryUrlSecret(): boolean {
  if (!["/reset-password", "/redefinir-senha"].includes(window.location.pathname)) return false;
  if (!window.location.search && !window.location.hash) return false;
  try {
    window.history.replaceState(window.history.state, "", window.location.pathname);
  } catch {
    // Fail closed; never start the application with this URL.
  }
  return true;
}
