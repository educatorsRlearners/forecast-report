// The access code is kept in memory (React state) and in sessionStorage so a
// reload keeps the session and closing the tab ends it. Never localStorage.
const KEY = "league-table.token";

export function readToken(): string | null {
  try {
    return window.sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function writeToken(token: string): void {
  try {
    window.sessionStorage.setItem(KEY, token);
  } catch {
    // storage blocked: the in-memory copy still works for this page load
  }
}

export function clearToken(): void {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
}
