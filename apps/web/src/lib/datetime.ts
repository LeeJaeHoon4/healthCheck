/**
 * <input type="datetime-local">은 기기 시간대 기준이다.
 * 사용자 시간대(기본 Asia/Seoul)와 기기 시간대가 같다고 보고 기기 시간으로 다룬다.
 */
const pad = (n: number) => String(n).padStart(2, '0');

/** Date → 'YYYY-MM-DDTHH:mm' (기기 시간) */
export function toInputValue(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 'YYYY-MM-DDTHH:mm' → Date. 형식이 틀리면 null */
export function fromInputValue(v: string): Date | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** 'HH:mm' (기기 시간) */
export function hm(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
