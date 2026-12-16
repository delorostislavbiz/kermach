// A width of the window as a value a component reads. The change event of matchMedia comes to a hidden window only with a
// frame (t2171), so the query is looked at on `resize` too, as renderer/projects-page.js does.
import { Atom } from 'effect/reactivity';

type Page = Pick<Window, 'matchMedia' | 'addEventListener' | 'removeEventListener'>;

/** Whether the window fits a media query now. Share it once per query: `UiAtom.share(mediaAtom('(min-width: 900px)'), …)`. */
export const mediaAtom = (query: string, page: () => Page = () => window): Atom.Atom<boolean> =>
  Atom.make((get) => {
    const w = page();
    const mq = w.matchMedia(query);
    let now = mq.matches;
    const look = (): void => {
      if (mq.matches !== now) get.setSelf((now = mq.matches));
    };
    mq.addEventListener('change', look);
    w.addEventListener('resize', look);
    get.addFinalizer(() => {
      mq.removeEventListener('change', look);
      w.removeEventListener('resize', look);
    });
    return now;
  });
