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
      opener.setAttribute('aria-expanded', String(open));
      if (open) {
        cover.cover();
        list.scrollTop = 0;
        close.focus({ preventScroll: true });
        return;
      }
      cover.uncover();
      if (document.activeElement === document.body) opener.focus({ preventScroll: true });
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
