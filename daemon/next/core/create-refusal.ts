// Pure core (plan 03 S8): why a `create` is refused — tagged records, and the one function that gives the text the
// client gets. The texts are those of legacy, word for word (daemon/daemon.js: `create`, `createSession`).
// Plain records: `core/` takes nothing from Effect but `Schema`.

/** How long the check of a network folder may take (t1301). */
export const CWD_WAIT_MS = 3000;

export type CreateRefusal =
  /** The daemon is stopping. */
  | { readonly _tag: 'Stopping' }
  /** A network folder did not answer in CWD_WAIT_MS. */
  | { readonly _tag: 'DirSlow'; readonly cwd: unknown }
  | { readonly _tag: 'NoDir'; readonly cwd: unknown }
  /** No program was named. */
  | { readonly _tag: 'NoFile' }
  /** The process did not start: the reason as the terminal library gave it. */
  | { readonly _tag: 'SpawnFailed'; readonly message: string };

/**
 * The terminal start error, in words for the person. The node-pty folder was replaced while the daemon ran (a new version was moved in): conpty.dll
 * is not at the old path, new terminals do not open until the daemon is restarted (t1216, d276). Other messages go as they are.
 */
export const spawnErrorText = (msg: string): string =>
  /Cannot find conpty\.dll/i.test(msg)
    ? `Файлы программы заменены, пока она работала: новый терминал не открыть. Остановите программу полностью («Остановить всё» в окне «Проекты») и откройте снова. (${msg})`
    : msg;

/** The text of a refusal, as legacy words it. */
export function createRefusalText(r: CreateRefusal): string {
  switch (r._tag) {
    case 'Stopping':
      return 'демон останавливается';
    case 'DirSlow':
      return `папка ${r.cwd} не отвечает ${CWD_WAIT_MS / 1000} с — сетевой диск недоступен?`;
    case 'NoDir':
      return `нет папки ${r.cwd}`;
    case 'NoFile':
      return 'не указана программа (file)';
    case 'SpawnFailed':
      return spawnErrorText(r.message);
  }
}

/**
 * The answer of the folder check of a `create`, in the order of legacy: the stop of the daemon first, then a network
 * folder that did not answer ('slow'), then a folder that is not there (anything but 'ok'). null — go on.
 */
export function dirRefusal(stopping: boolean, st: string, cwd: unknown): CreateRefusal | null {
  if (stopping) return { _tag: 'Stopping' };
  if (st === 'slow') return { _tag: 'DirSlow', cwd };
  if (st !== 'ok') return { _tag: 'NoDir', cwd };
  return null;
}

/** A `create` that is refused where the tab is being made (domain/Tab.ts): the message is the text of the refusal. */
export class CreateRefused extends Error {
  readonly why: CreateRefusal;
  constructor(why: CreateRefusal) {
    super(createRefusalText(why));
    this.why = why;
  }
}

/** What was thrown while a tab was being made, as a refusal: ours as it is, anything else — a start that failed. */
export const refusalOf = (e: unknown): CreateRefusal =>
  e instanceof CreateRefused ? e.why : { _tag: 'SpawnFailed', message: String((e as Error)?.message || e) };
