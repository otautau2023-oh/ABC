let accessToken: string | null = null;
let onAppLockedCallback: (() => void) | null = null;

export function setAccessToken(token: string | null) {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function registerAppLockedHandler(handler: (() => void) | null) {
  onAppLockedCallback = handler;
}

export async function apiFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (accessToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${accessToken}`);
  }
  const response = await fetch(input, { ...init, headers });
  if (response.status === 401 && response.headers.get('X-App-Locked') === '1') {
    accessToken = null;
    if (onAppLockedCallback) {
      onAppLockedCallback();
    }
  }
  return response;
}
