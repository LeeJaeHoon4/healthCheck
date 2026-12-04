import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '../../components/Button';
import { useToast } from '../../components/Toast';
import { errorMessage } from '../useRecordActions';
import { isIos, isStandalone, promptInstall, useCanPromptInstall } from './install';
import { enablePush, pushSupported, usePushState } from './push';
import styles from './WelcomePage.module.css';

export const WELCOME_KEY = 'hc_welcome_seen';

export function welcomeSeen(): boolean {
  try {
    return localStorage.getItem(WELCOME_KEY) === '1';
  } catch {
    return true;
  }
}

function markSeen() {
  try {
    localStorage.setItem(WELCOME_KEY, '1');
  } catch {
    /* 다음에 다시 보일 뿐 */
  }
}

/** SCR-09 첫 실행 안내: 홈 화면 설치와 알림 권한 요청 */
export function WelcomePage() {
  const navigate = useNavigate();
  const toast = useToast();
  const push = usePushState();
  const canPrompt = useCanPromptInstall();
  const [installed, setInstalled] = useState(isStandalone);
  const [busy, setBusy] = useState(false);
  const ios = isIos();
  // 아이폰은 홈 화면 앱에서만 알림 권한을 물을 수 있다
  const canAskPush = pushSupported() && (!ios || installed);
  const pushOn = push.permission === 'granted' && push.subscribed;

  const finish = () => {
    markSeen();
    navigate('/', { replace: true });
  };

  const onPush = async () => {
    setBusy(true);
    try {
      const r = await enablePush();
      if (r === 'granted') toast('알림을 켰어요');
      else if (r === 'denied') toast('알림이 꺼져 있어요. 휴대폰 설정에서 켤 수 있어요');
      else if (r === 'no-key') toast('서버에 알림 설정이 아직 없어요');
      else toast('이 브라우저는 알림을 지원하지 않아요');
      push.refresh();
    } catch (e) {
      toast(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className={styles.page}>
      <img src="/icons/icon-192.png" alt="" className={styles.icon} />
      <h1 className={styles.title}>시작하기 전에 두 가지만</h1>
      <p className={styles.sub}>측정·식사 시간에 알림을 받으려면 필요해요.</p>

      <ol className={styles.steps}>
        <li className={installed ? styles.done : undefined}>
          <span className={styles.num}>{installed ? '✓' : 1}</span>
          <div>
            <strong>홈 화면에 앱 설치</strong>
            {installed ? (
              <p>설치된 앱으로 열었어요.</p>
            ) : ios ? (
              <p>
                Safari 아래 <b>공유</b> 버튼 → <b>홈 화면에 추가</b> → <b>추가</b>. 그다음 홈 화면의
                &lsquo;혈당기록&rsquo; 아이콘으로 다시 열어 주세요.
              </p>
            ) : canPrompt ? (
              <Button
                variant="secondary"
                onClick={() => void promptInstall().then((ok) => ok && setInstalled(true))}
              >
                설치하기
              </Button>
            ) : (
              <p>
                브라우저 메뉴(⋮)에서 <b>앱 설치</b> 또는 <b>홈 화면에 추가</b>를 눌러 주세요.
              </p>
            )}
          </div>
        </li>
        <li className={pushOn ? styles.done : undefined}>
          <span className={styles.num}>{pushOn ? '✓' : 2}</span>
          <div>
            <strong>알림 허용</strong>
            {pushOn ? (
              <p>알림을 받을 수 있어요.</p>
            ) : push.permission === 'denied' ? (
              <p>알림이 차단돼 있어요. 휴대폰 설정 → 알림에서 이 앱을 허용해 주세요.</p>
            ) : canAskPush ? (
              <>
                <p>09:30 공복, 11:30 점심, 13:30 점심 식후, 저녁 식후 2시간, 21:00 저녁 약 알림.</p>
                <Button variant="secondary" disabled={busy} onClick={() => void onPush()}>
                  알림 허용하기
                </Button>
              </>
            ) : (
              <p>아이폰은 홈 화면에 설치한 앱에서만 알림을 켤 수 있어요. 1번을 먼저 해 주세요.</p>
            )}
          </div>
        </li>
      </ol>

      <div className={styles.footer}>
        <Button onClick={finish}>{installed && pushOn ? '시작하기' : '나중에 할게요'}</Button>
        <p>설정 → 알림에서 언제든 다시 할 수 있어요.</p>
      </div>
    </main>
  );
}
