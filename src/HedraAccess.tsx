import { gameFor } from './games';
import type { TableMode } from './parlor';
import { isTrialGame, trialLimit, type TrialGame } from './trialGames';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Frame, sprite } from './CasinoArt';
import {
  trialInfo,
  refreshTrial,
  connectHedra,
  disconnectHedra,
  hosted,
  judgeAvailable,
  sessionInfo,
  refreshAllowance,
} from './hostedAccess';
import type { Lang } from './lab';
import './hedraAccess.css';

const keyIcon = sprite([
  '..KKKK........',
  '.KYYYYK.......',
  'KYGKKYGKKKKKKK',
  'KYGKKGYYYYYYGK',
  'KYGGGGGGGGGGGK',
  '.KGGGGKKKGKGKK',
  '..KKKK..KKKK..',
]);

export function TrialMeter({ mode, lang }: { mode: TableMode; lang: Lang }) {
  const game = gameFor(mode) ?? mode;
  if (!trialInfo() || !isTrialGame(game)) return null;
  return (
    <div className="lobby trial-meter">
      <HedraAccess game={game} lang={lang} key={game} />
    </div>
  );
}

export function HedraAccess({ lang, game }: { lang: Lang; game?: TrialGame }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<'key' | 'judge'>('key');
  const [, repaint] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (hosted && window.location.hash === '#connect' && !sessionInfo()) {
      dialog.current?.showModal();
      history.replaceState(null, '', '#lobby');
    }
  }, []);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    if (!trialInfo()) return;
    const refresh = () => {
      void refreshTrial();
    };
    const show = (event: Event) => {
      if (!game || (event as CustomEvent).detail !== game) return;
      setBlocked(true);
      if (!dialog.current?.open) dialog.current?.showModal();
    };
    const update = () => repaint((n) => n + 1);
    window.addEventListener('casino-trial-update', update);
    window.addEventListener('casino-key-needed', show);
    window.addEventListener('focus', refresh);
    if (game) refresh();
    return () => {
      window.removeEventListener('casino-trial-update', update);
      window.removeEventListener('casino-key-needed', show);
      window.removeEventListener('focus', refresh);
    };
  }, [game]);
  if (!hosted) return null;

  const t = (en: string, zh: string) => (lang === 'zh' ? zh : en);
  const session = sessionInfo();
  const trial = trialInfo();
  const remaining = game ? trial?.remaining[game] : undefined;
  const judge = (session?.kind ?? kind) === 'judge';
  const label = session ? t('Hedra Live', 'Hedra 实时') : t('Connect Hedra', '连接 Hedra');
  const field = judge ? t('Invite code', '邀请码') : t('Hedra API key', 'Hedra API 密钥');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const value = input.current?.value.trim() ?? '';
    if (!session && !value) {
      setError(t('Enter your ' + field.toLowerCase() + '.', '请输入' + field + '。'));
      input.current?.focus();
      return;
    }
    setBusy(true);
    setError('');
    // Leave the credential out of React state, form serialization and error messages.
    if (input.current) input.current.value = '';
    try {
      if (session) await disconnectHedra();
      else await connectHedra(kind, value);
    } catch (e) {
      const code = e instanceof Error ? e.message : '';
      if (session) setError(t('Could not confirm disconnection. Try again.', '未能确认断开，请重试。'));
      else if (code === 'invalid')
        setError(
          judge
            ? t('Check your invite code.', '请检查邀请码。')
            : t('Check your Hedra API key.', '请检查 Hedra API 密钥。'),
        );
      else if (code === 'busy') setError(t('Too many attempts. Try again shortly.', '请求过多，请稍后重试。'));
      else if (code === 'budget') setError(t('No budget left for this session.', '当前可用预算不足。'));
      else if (code === 'pricing')
        setError(t('Could not verify Hedra prices. Try again later.', '无法核实 Hedra 价格，请稍后重试。'));
      else setError(t('Could not connect to Hedra. Try again shortly.', '无法连接 Hedra，请稍后重试。'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        className={game ? 'trial-key' : 'lobby-btn lobby-hedra'}
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          dialog.current?.showModal();
          void refreshAllowance().then(() => repaint((n) => n + 1));
        }}
      >
        {game && trial ? (
          <>
            <span className="trial-count" aria-live="polite">
              {trial.available ? (
                <>
                  <i aria-hidden="true">
                    {Array.from({ length: trialLimit }, (_, i) => (
                      <b key={i} data-left={i < remaining!} />
                    ))}
                  </i>
                  {t('Free Hedra games left', 'Hedra 免费局剩余')} {remaining}/{trialLimit}
                </>
              ) : (
                t('Shared credit used up', '免费额度已用完')
              )}
            </span>
            <strong>
              {keyIcon} {t('Use my key', '自备密钥')}
            </strong>
          </>
        ) : (
          <>
            <Frame tone={session ? 'green' : 'plum'} />
            {session ? <i aria-hidden="true" /> : keyIcon}
            <span>{trial?.available ? t('Hedra · Free trial', 'Hedra 免费体验') : label}</span>
          </>
        )}
      </button>
      <dialog
        className="lobby-dialog hedra-access"
        ref={dialog}
        aria-labelledby="hedra-access-title"
        onKeyDown={(event) => event.stopPropagation()}
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
        onClick={(event) => {
          if (!busy && event.target === event.currentTarget) dialog.current?.close();
        }}
        onClose={() => {
          if (input.current) input.current.value = '';
          setError('');
          setKind('key');
          setBlocked(false);
        }}
      >
        <div className="lobby-sheet">
          <Frame tone="plum" />
          <header>
            <h2 id="hedra-access-title">{label}</h2>
            <button
              type="button"
              className="lobby-btn lobby-close"
              aria-label={t('Close', '关闭')}
              disabled={busy}
              onClick={() => dialog.current?.close()}
            >
              <Frame tone="crimson" />
              <span aria-hidden="true">X</span>
            </button>
          </header>
          <form className="lobby-sheet-body" method="dialog" autoComplete="off" onSubmit={submit}>
            {trial && !session && (
              <p className="trial-notice">
                {!trial.available
                  ? t(
                      'The shared trial budget has run out. Use your own key for live games.',
                      '共享体验预算已用完。请使用自己的密钥继续实时对局。',
                    )
                  : remaining === 0
                    ? t(
                        'You’ve used all 3 free games here. Connect your own key for the next game.',
                        '这款游戏的 3 局免费体验已用完。下一局请使用自己的密钥。',
                      )
                    : blocked
                      ? t(
                          'This game cannot continue on the shared budget. Use your own key to keep playing live.',
                          '本局无法继续使用共享额度。请使用自己的密钥继续实时对局。',
                        )
                      : t(
                          'Try each game 3 times without a key in this browser while shared credit lasts. Play and Pick share those games.',
                          '共享额度还有余额时，本浏览器每款游戏可免费体验 3 局。亲自上桌和押冠军共用次数。',
                        )}
              </p>
            )}
            {!session && judgeAvailable() && (
              <div className="hedra-methods" role="group" aria-label={t('Access method', '连接方式')}>
                {(['key', 'judge'] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={kind === option}
                    disabled={busy}
                    onClick={() => {
                      setKind(option);
                      setError('');
                    }}
                  >
                    {option === 'key' ? t('My API key', '自备密钥') : t('Invite code', '邀请码')}
                  </button>
                ))}
              </div>
            )}
            {session ? (
              <p className="hedra-allowance">
                {judge
                  ? t('Shared invite budget left', '邀请体验共享预算剩余')
                  : t('Session budget left', '本次连接预算剩余')}
                <strong>${(Math.floor(session.remainingMicros / 100) / 10_000).toFixed(4)}</strong>
              </p>
            ) : (
              <>
                <label htmlFor="hedra-credential">{field}</label>
                <input
                  key={kind}
                  ref={input}
                  id="hedra-credential"
                  type="password"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  aria-describedby="hedra-cost"
                  disabled={busy}
                  required
                />
                {!judge && (
                  <p>
                    <a href="https://www.hedra.com/develop/api-keys" target="_blank" rel="noreferrer">
                      {t('Get a Hedra key ↗', '创建 Hedra 密钥 ↗')}
                    </a>{' '}
                    {t(
                      'Your key goes to this server over HTTPS to request a temporary Hedra token with chat:write only. Only the token stays in memory.',
                      '密钥经 HTTPS 发送到游戏服务器，用于申请仅限推理的 Hedra 临时令牌（chat:write）。服务器只在内存中保留令牌。',
                    )}
                  </p>
                )}
              </>
            )}
            <p id="hedra-cost">
              {judge
                ? t('Live games and retries use the shared invite budget.', '实时对局和重试使用共享体验预算。')
                : t(
                    'Live games and retries spend your prepaid Hedra credits. Each session is capped at $1.',
                    '实时对局和重试消耗你的 Hedra 预付余额。每次连接预算上限为 $1。',
                  )}{' '}
              {t(
                'We reserve the maximum estimated cost before each call. Actual charges may be lower.',
                '每次调用前按预计最高费用预留预算，实际扣费可能更低。',
              )}
            </p>
            <p className="hedra-terms">
              {t(
                'Disconnects after 30 minutes idle or one hour total. Heist Sandbox requires its own key and budget.',
                '闲置 30 分钟或连接满 1 小时自动断开。大劫案沙箱需另备密钥和预算。',
              )}
            </p>
            {error && (
              <p className="hedra-access-error" role="alert">
                {error}
              </p>
            )}
            <button type="submit" disabled={busy} className="lobby-btn hedra-submit">
              <Frame tone={session ? 'plum' : 'green'} />
              <span>
                {busy
                  ? t('Please wait…', '请稍候…')
                  : session
                    ? t('Disconnect my key', '断开个人密钥')
                    : t('Connect', '连接')}
              </span>
            </button>
          </form>
        </div>
      </dialog>
    </>
  );
}
