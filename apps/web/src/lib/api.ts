export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** 응답 본문 전체 (예: 중복일 때 existingId) */
    readonly data: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/** 같은 도메인의 /api를 부른다. 세션은 httpOnly 쿠키라 따로 넣지 않는다 */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...init,
    credentials: 'same-origin',
    headers: { ...(init.body ? { 'content-type': 'application/json' } : {}), ...init.headers },
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      res.status,
      data.code ?? 'UNKNOWN',
      data.message ?? '잠시 후 다시 시도해 주세요',
      data,
    );
  }
  return data as T;
}
