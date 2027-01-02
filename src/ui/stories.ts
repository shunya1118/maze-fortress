import type { EnemyKind } from '../core/battle';
import type { GameSession } from '../core/session';
import { STAGES, type StageId } from '../core/stages';
import { ENEMY_NAME } from './enemyGuide';

/** お話のある庭と、すべての庭をクリアした後の結び。 */
export type StoryId = Exclude<StageId, 'long'> | 'ending';

export interface StoryLine {
  /** 話す動物。null なら語り。 */
  readonly who: EnemyKind | null;
  readonly text: string;
}

export interface Story {
  /** 左から並ぶ動物。 */
  readonly cast: readonly EnemyKind[];
  /** 押すたびに1つずつ増える。幅320pxでも2行に収まる長さにする。 */
  readonly lines: readonly StoryLine[];
}

const say = (who: EnemyKind | null, text: string): StoryLine => ({ who, text });

/**
 * おなかをすかせた動物たちの作戦会議。温室の野菜をねらい、庭ごとに作戦を立てては失敗する。
 * どの庭でも、その庭の敵か地形の手がかりを1つ入れる。
 */
export const STORIES: Readonly<Record<StoryId, Story>> = {
  small: {
    cast: ['goblin', 'wolf', 'boar'],
    lines: [
      say('goblin', 'あの温室から、いいにおいがする！'),
      say('wolf', '野菜がどっさりだ。みんなで食べに行こう'),
      say('boar', '道なりに歩けば、すぐ着くさ'),
    ],
  },
  open: {
    cast: ['goblin', 'slime', 'orc'],
    lines: [
      say('goblin', 'さっきは、遠回りばかりさせられた…'),
      say('orc', '今度の庭は広いぞ。まっすぐ行けるな'),
      say('slime', '…また迷路になる気がする'),
    ],
  },
  rocks: {
    cast: ['goblin', 'weasel'],
    lines: [
      say('weasel', '岩の庭なら、おれの出番だ'),
      say('weasel', '最初の1発は、葉っぱでひらりとかわすよ'),
      say('goblin', '…2発目は？'),
    ],
  },
  beds: {
    cast: ['goblin', 'shaman'],
    lines: [
      say('goblin', '花壇には、塔も垣も置けないらしいぞ'),
      say('shaman', 'けがをしたら、わたしが治すよ'),
      say('goblin', 'よし、カエルのそばを歩こう！'),
    ],
  },
  uturn: {
    cast: ['wolf', 'snail', 'goblin'],
    lines: [
      say('wolf', '行って、折り返して…長い道だなあ'),
      say('snail', '急がないよ。殻が硬いから、へっちゃら'),
      say('goblin', '着くころには、日が暮れそうだ'),
    ],
  },
  center: {
    cast: ['goblin', 'mole'],
    lines: [
      say('goblin', '温室が、庭の真ん中にあるぞ。近い！'),
      say('mole', 'もぐっている間は、何も当たらないぜ'),
      say('goblin', '顔を出したときが、心配だなあ'),
    ],
  },
  lane: {
    cast: ['goblin', 'slime', 'penguin'],
    lines: [
      say('goblin', '次は細道の庭だ。いい作戦はある？'),
      say('penguin', 'まっすぐ滑れば、すぐ着くよ！'),
      say('slime', '…曲がり角は？'),
    ],
  },
  sprout: {
    cast: ['orc', 'wolf', 'goblin'],
    lines: [
      say('orc', 'まだ、芽が出たばかりの庭だね'),
      say('wolf', '守りが少ないうちに、走りぬけよう'),
      say('goblin', 'どんぐり小屋が、もう建ち始めてる！'),
    ],
  },
  pond: {
    cast: ['duck', 'goblin', 'swan'],
    lines: [
      say('duck', '池の庭なら、わたしたちにまかせて'),
      say('swan', '困ったら、子どもたちを呼びましょう'),
      say('goblin', 'ハクチョウさままで来てくれた！'),
    ],
  },
  meadow: {
    cast: ['bee', 'goblin', 'mole'],
    lines: [
      say('bee', '花の上なら、だれよりも速いよ！'),
      say('mole', 'いよいよ最後の庭か。腹が鳴るぜ'),
      say('goblin', '今度こそ、野菜を食べるぞ！'),
    ],
  },
  ending: {
    cast: ['goblin', 'slime', 'boar', 'penguin'],
    lines: [
      say('goblin', 'どの庭も、だめだった…'),
      say('slime', '…「ください」って、言ってみた？'),
      say('goblin', 'あっ。…野菜を、分けてください！'),
      say(null, '温室の戸が開いて、みんなに野菜が配られました'),
      say('boar', '鍋なら、おれがかぶってる！ スープにしよう'),
    ],
  },
};

/** 見直すときに並べる順。 */
export const STORY_ORDER: readonly StoryId[] = [...STAGES.map(({ id }) => id as StoryId), 'ending'];

export function storyTitle(id: StoryId): string {
  return STAGES.find((stage) => stage.id === id)?.name ?? '作戦会議のおわり';
}

/**
 * 庭のマップを開いたとき、結びを出してよいか。waiting は、起動したときに続きがあったか、別に残した続きがあるか。
 * 決着の直後のほかは、何も置いていない続きも含めて、戻れるものがあれば邪魔をしない。
 */
export function endingReady(
  session: Pick<GameSession, 'phase' | 'isLong' | 'inProgress'>, allCleared: boolean, waiting: boolean,
): boolean {
  if (!allCleared || session.isLong) return false;
  return session.phase === 'result' || (!session.inProgress && !waiting);
}

/** 次へ進むボタン。最後のせりふでは、閉じた後に行く所を出す。 */
export function storyButton(id: StoryId, step: number): string {
  if (step < STORIES[id].lines.length) return '次へ';
  return id === 'ending' ? 'おしまい' : '庭へ';
}

export const speakerName = ({ who }: StoryLine): string => (who ? ENEMY_NAME[who] : '');
