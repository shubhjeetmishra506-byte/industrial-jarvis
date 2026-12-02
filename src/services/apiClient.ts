export interface ApiError extends Error {
  status?: number;
  errorCode?: string;
}

const RAW_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ?? '';
const API_BASE = RAW_BASE.endsWith('/') ? RAW_BASE.slice(0, -1) : RAW_BASE;

export function buildApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return API_BASE ? `${API_BASE}${normalizedPath}` : normalizedPath;
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    token?: string | null;
    body?: unknown;
    signal?: AbortSignal;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }

  let response: Response;
  try {
    response = await fetch(buildApiUrl(path), {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    });
  } catch (networkErr) {
    const err: ApiError = new Error(
      networkErr instanceof Error && networkErr.message
        ? `Network error reaching backend API (${networkErr.message}).`
        : 'Network connection failure reaching backend API.'
    );
    err.status = 0;
    err.errorCode = 'NETWORK_ERROR';
    throw err;
  }

  let payload: unknown = null;
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
  } else {
    try {
      const text = await response.text();
      payload = text ? { detail: text } : null;
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const parsed = (payload && typeof payload === 'object' ? payload : {}) as {
      error?: string;
      detail?: string;
      errorCode?: string;
    };
    const msg =
      parsed.error ||
      parsed.detail ||
      `Backend request failed (${response.status} ${response.statusText || 'Error'})`;
    const err: ApiError = new Error(msg);
    err.status = response.status;
    err.errorCode = parsed.errorCode;
    throw err;
  }

  return payload as T;
}

export async function apiDownloadText(
  path: string,
  token: string | null
): Promise<string> {
  const headers: Record<string, string> = {};
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(buildApiUrl(path), {
      method: 'GET',
      headers,
    });
  } catch {
    throw new Error('Network failure downloading CSV report from backend.');
  }

  if (!response.ok) {
    let msg = `Download failed (${response.status})`;
    try {
      const data = (await response.json()) as { error?: string; detail?: string };
      msg = data.error || data.detail || msg;
    } catch {
      // keep status msg
    }
    throw new Error(msg);
  }

  return response.text();
}
