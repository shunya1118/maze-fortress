import { version } from '../../package.json';
import type { MotionChoice, MotionSetting } from './motionSetting';
import { PhaseGuard } from './phaseGuard';
import type { SoundChannel, SoundLevel, SoundSetting } from './soundSetting';
import { storyTitle, type StoryId } from './stories';

const ERASE_NOTE = '開いた庭、途中の状態、庭ごとの最高HP、称号を消します。演出と音の設定は残ります';
const ERASE_UNAVAILABLE = 'URLで番号か庭を指定して開いている間は、消せません';
const ERASE_FAILED = '消せなかったものがあります。もう一度試してください';
const UNSAVED = '端末に残せませんでした。閉じるまでは、この設定で遊べます';
const LICENSE_FAILED = '読み込めませんでした。開き直すと、もう一度読み込みます';

/**
 * Escape で、確認 → 設定 → マップと1段ずつ戻る。
 * pass：マップに任せる、ignore：消し終えるまで閉じない、cancel：確認だけを取り消す、close：設定だけを閉じる。
 */
export function escapeStep(
  { open, asking, erasing }: Readonly<Record<'open' | 'asking' | 'erasing', boolean>>,
): 'pass' | 'ignore' | 'cancel' | 'close' {
  if (!open) return 'pass';
  if (erasing) return 'ignore';
  return asking ? 'cancel' : 'close';
}

/** 庭のマップの上に重ねる、設定の画面。マップを開ける間だけ使える。 */
export function mountSettings(
  { motion, sound, onSound, onGuide, stories, onStory, erase, restart }: {
    readonly motion: MotionSetting;
    readonly sound: SoundSetting;
    /** 音量を選んだとき。効果音なら、その大きさで試しに鳴らす。 */
    readonly onSound: (channel: SoundChannel) => void;
    /** 遊び方の案内を始めるとき。途中の状態が消えるかは、マップで確かめる。 */
    readonly onGuide: () => void;
    /** 見直せるお話。 */
    readonly stories: () => readonly StoryId[];
    readonly onStory: (id: StoryId) => void;
    /** 進み具合と記録を消し、すべて消せたかを返す。消せない開き方なら null。 */
    readonly erase: (() => Promise<boolean>) | null;
    /** 消した後に、最初から開き直す。 */
    readonly restart: () => void;
  },
): void {
  const find = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
  const [app, map, sheet, confirm] = [find('app'), find('map'), find('settings'), find('settings-confirm')];
  const [opener, close, eraser] = [find('map-settings'), find('settings-close'), find<HTMLButtonElement>('erase')];
  const [cancel, accept] = confirm.querySelectorAll('button');
  const choices = [...sheet.querySelectorAll<HTMLButtonElement>('[data-motion-choice]')];
  const volumes = [...sheet.querySelectorAll<HTMLButtonElement>('[data-sound-level]')].map((button) => ({
    button, channel: button.parentElement!.dataset.soundChannel as SoundChannel, level: button.dataset.soundLevel as SoundLevel,
  }));
  const behind = [...map.children].filter((other) => other !== sheet);
  const front = [...sheet.children].filter((other) => other !== confirm);
  // 開閉や確認の直後の連打が、同じ場所に現れた別のボタンに当たるのを防ぐ。
  const guard = new PhaseGuard();

  const applyMotion = () => { app.dataset.motion = motion.reduced ? 'reduce' : 'full'; };
  const renderMotion = () => {
    applyMotion();
    for (const button of choices) button.setAttribute('aria-pressed', String(button.dataset.motionChoice === motion.choice));
  };

  const renderSound = () => {
    for (const { button, channel, level } of volumes) button.setAttribute('aria-pressed', String(level === sound.level(channel)));
  };

  const renderStories = () => {
    const seen = stories();
    // 見たものがないうちは、欄ごと出さない。
    find('settings-stories').hidden = seen.length === 0;
    sheet.querySelector('.stories')!.replaceChildren(...seen.map((id) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = storyTitle(id);
      button.addEventListener('click', () => onStory(id));
      return button;
    }));
  };

  const ask = (asking: boolean) => {
    confirm.hidden = !asking;
    for (const part of front) part.toggleAttribute('inert', asking);
    guard.phaseChanged(performance.now());
    (asking ? cancel! : eraser).focus({ preventScroll: true });
  };

  const setOpen = (open: boolean) => {
    sheet.hidden = !open;
    for (const part of behind) part.toggleAttribute('inert', open);
    guard.phaseChanged(performance.now());
    if (!open) {
      opener.focus({ preventScroll: true });
      return;
    }
    find('motion-note').textContent = '';
    find('sound-note').textContent = '';
    find('erase-note').textContent = erase ? ERASE_NOTE : ERASE_UNAVAILABLE;
    renderStories();
    find('settings-body').scrollTop = 0;
    close.focus({ preventScroll: true });
  };

  map.addEventListener('click', (event) => {
    if (!guard.accepts(performance.now())) event.stopPropagation();
  }, { capture: true });
  opener.addEventListener('click', () => setOpen(true));
  close.addEventListener('click', () => setOpen(false));
  // 余白を押すとフォーカスが親のマップへ移る。マップだけが先に閉じて確認が残らないように、マップより先に受け取る。
  map.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const step = escapeStep({ open: !sheet.hidden, asking: !confirm.hidden, erasing: accept!.disabled });
    if (step === 'pass') return;
    event.stopImmediatePropagation();
    if (step === 'cancel') ask(false);
    if (step === 'close') setOpen(false);
  }, { capture: true });

  for (const button of choices) {
    button.addEventListener('click', () => {
      const saved = motion.choose(button.dataset.motionChoice as MotionChoice);
      renderMotion();
      find('motion-note').textContent = saved ? '' : UNSAVED;
    });
  }
  for (const { button, channel, level } of volumes) {
    button.addEventListener('click', () => {
      const saved = sound.choose(channel, level);
      renderSound();
      find('sound-note').textContent = saved ? '' : UNSAVED;
      onSound(channel);
    });
  }
  window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', applyMotion);

  find('settings-guide').addEventListener('click', () => {
    setOpen(false);
    onGuide();
  });

  eraser.disabled = erase === null;
  eraser.addEventListener('click', () => ask(true));
  cancel!.addEventListener('click', () => ask(false));
  accept!.addEventListener('click', async () => {
    if (!erase) return;
    // 消し終えて開き直すまで、何も操作できないようにする。後の操作で、消したものを書き戻さないため。
    cancel!.disabled = accept!.disabled = true;
    accept!.textContent = '消しています…';
    if (await erase()) {
      restart();
      return;
    }
    cancel!.disabled = accept!.disabled = false;
    accept!.textContent = '消す';
    find('erase-note').textContent = ERASE_FAILED;
    ask(false);
  });

  find('version').textContent = version;
  const licenses = find<HTMLDetailsElement>('licenses');
  let loaded = false;
  licenses.addEventListener('toggle', async () => {
    if (!licenses.open || loaded) return;
    const text = licenses.querySelector('pre')!;
    try {
      const response = await fetch('./licenses.txt');
      if (!response.ok) throw new Error(String(response.status));
      text.textContent = await response.text();
      loaded = true;
    } catch {
      text.textContent = LICENSE_FAILED;
    }
  });

  renderMotion();
  renderSound();
}
