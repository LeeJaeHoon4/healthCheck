/**
 * 웹 푸시용 VAPID 키 한 쌍을 만들어 출력한다. 서버에서 한 번만 실행:
 *   docker compose run --rm --no-deps api node dist/cli/vapid-keys.js >> .env
 * 키를 바꾸면 기존 알림 구독이 모두 끊기므로 .env를 백업해 둔다.
 */
import { generateVAPIDKeys } from 'web-push';

const keys = generateVAPIDKeys();
process.stdout.write(`VAPID_PUBLIC_KEY=${keys.publicKey}\nVAPID_PRIVATE_KEY=${keys.privateKey}\n`);
