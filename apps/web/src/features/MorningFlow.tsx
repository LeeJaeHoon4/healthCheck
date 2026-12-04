import { Navigate } from 'react-router';
import { useMeals, useMedLogs, useReadings, useToday } from '../lib/records';

/**
 * 09:30 흐름 시작점 (/flow/morning). 공복 혈당 → 아침 약 → 아침 메뉴 중
 * 아직 안 한 단계부터 연다. 알림(M6)도 이 주소를 연다.
 */
export function MorningFlow() {
  const { today } = useToday();
  const readings = useReadings(today, today);
  const logs = useMedLogs(today, today);
  const meals = useMeals(today, today);
  if (!readings.data || !logs.data || !meals.data) return null;

  if (!readings.data.some((r) => r.slot === 'FASTING')) {
    return <Navigate to="/new/glucose?slot=FASTING&flow=morning" replace />;
  }
  if (!logs.data.some((l) => l.slot === 'MORNING')) {
    return <Navigate to="/new/meds?slot=MORNING&flow=morning" replace />;
  }
  if (!meals.data.some((m) => m.type === 'BREAKFAST')) {
    return <Navigate to="/new/meal?type=BREAKFAST&flow=morning" replace />;
  }
  return <Navigate to="/" replace state={{ morningDone: true }} />;
}
