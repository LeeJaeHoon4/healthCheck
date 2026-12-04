import { useState } from 'react';
import { Button } from '../../components/Button';
import {
  dismissInstall,
  installDismissedRecently,
  isIos,
  isStandalone,
  promptInstall,
  useCanPromptInstall,
} from './install';
import styles from './InstallPopup.module.css';

/** 홈 화면 앱으로 설치하라는 레이어 팝업. 설치돼 있거나 7일 안에 '나중에'를 눌렀으면 안 뜬다 */
export function InstallPopup() {
  const [open, setOpen] = useState(() => !isStandalone() && !installDismissedRecently());
  const canPrompt = useCanPromptInstall();
  if (!open) return null;

  const close = () => {
    dismissInstall();
    setOpen(false);
  };

  return (
    <div className={styles.backdrop} onClick={close}>
      <div
        className={styles.popup}
        role="dialog"
        aria-modal="true"
        aria-labelledby="install-title"
        onClick={(e) => e.stopPropagation()}
      >
        <img src="/icons/icon-192.png" alt="" className={styles.icon} />
        <h2 id="install-title" className={styles.title}>
          홈 화면에 앱을 설치해 주세요
        </h2>
        <p className={styles.desc}>
          설치하면 앱처럼 바로 열리고,
          <br />
          측정·식사 시간에 알림을 받을 수 있어요.
        </p>

        {isIos() ? (
          <ol className={styles.steps}>
            <li>
              Safari 아래쪽 <ShareIcon /> <strong>공유</strong> 버튼을 누르고
            </li>
            <li>
              <strong>홈 화면에 추가</strong>를 고른 뒤
            </li>
            <li>
              오른쪽 위 <strong>추가</strong>를 누르세요
            </li>
          </ol>
        ) : canPrompt ? null : (
          <p className={styles.note}>
            브라우저 메뉴(⋮)에서 <strong>앱 설치</strong> 또는 <strong>홈 화면에 추가</strong>를
            눌러 주세요.
          </p>
        )}

        <div className={styles.buttons}>
          {!isIos() && canPrompt ? (
            <>
              <button type="button" className={styles.later} onClick={close}>
                나중에
              </button>
              <Button
                onClick={() => {
                  void promptInstall().then((ok) => (ok ? setOpen(false) : close()));
                }}
              >
                설치하기
              </Button>
            </>
          ) : (
            <Button variant="secondary" onClick={close}>
              확인했어요
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function ShareIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-label="공유" className={styles.share}>
      <path
        d="M12 3v12M8 7l4-4 4 4M6 11H5v10h14V11h-1"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
