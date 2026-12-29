import type { BoardCover } from './boardCover';

export interface Sheet {
  readonly isOpen: boolean;
  setOpen(open: boolean): void;
}

/** 開いている説明や一覧。同時に開くのは1枚だけにする。 */
let current: Sheet | null = null;

/** 盤面の上に重ねて出す1枚。閉じた直後の連打は、下にある盤面へ通さない。 */
export function mountSheet(
  { opener, sheet, list, close }: Readonly<Record<'opener' | 'sheet' | 'list' | 'close', HTMLElement>>,
  cover: BoardCover,
  /** 開閉したとき。中身を作り、下の画面を操作できるかを切り替える。 */
  onChange: (open: boolean) => void = () => {},
): Sheet {
  const self: Sheet = {
    get isOpen() {
      return sheet.hidden === false;
    },
    setOpen(open) {
      if (self.isOpen === open) return;
      if (open && current !== self) current?.setOpen(false);
      current = open ? self : null;
      sheet.hidden = !open;
      // onChange で、見せたい所までスクロールできるように、先に戻す。
      if (open) list.scrollTop = 0;
      opener.setAttribute('aria-expanded', String(open));
      onChange(open);
      if (open) {
        cover.cover();
        close.focus({ preventScroll: true });
        return;
      }
      cover.uncover();
      const focused = document.activeElement;
      if (focused === document.body || sheet.contains(focused)) opener.focus({ preventScroll: true });
    },
  };
  opener.addEventListener('click', () => self.setOpen(!self.isOpen));
  sheet.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') self.setOpen(false);
  });
  return self;
}

export function node(tag: string, className: string, ...children: (Node | string)[]): HTMLElement {
  const made = document.createElement(tag);
  made.className = className;
  made.append(...children);
  return made;
}
