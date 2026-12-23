// @ts-check
// The removal of the temporary folder of a download (main.js download()).

// Chromium moves the file of a download into the folder on its own file thread, and creates the folder first. A download
// cancelled before that move gets its folder back, empty, after the program has removed it (#362: at most 0.2 s later in
// the experiment, also with the disk busy). So the folder of a cancelled download is looked for again.
const EVERY_MS = 500;
const TIMES = 20;

/**
 * Removes the folder. Another program (an antivirus) can hold the file for a moment: the removal is retried, and a folder
 * that stayed is named in the log, once. The folder of a cancelled download is then looked for every 500 ms for 10 s.
 * A program that ends within those seconds can leave the empty folder.
 * @param {string} dir
 * @param {{ cancelled: boolean, log: (m: string) => void, fs?: Pick<typeof import('fs'), 'rm' | 'existsSync'> }} o
 */
function removeTemp(dir, { cancelled, log, fs = require('fs') }) {
  let told = false;
  // One removal at a time: it can go on for seconds while the file is held, and the next look comes back.
  let busy = false;
  const remove = () => {
    if (busy) return;
    busy = true;
    fs.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }, (e) => {
      busy = false;
      if (!e || told) return;
      told = true;
      log(`браузер: временная папка загрузки не удалена (${e.code}): ${dir}`);
    });
  };
  remove();
  if (!cancelled) return;
  let left = TIMES;
  const timer = setInterval(() => {
    if (--left === 0) clearInterval(timer);
    if (fs.existsSync(dir)) remove();
  }, EVERY_MS);
  timer.unref();
}

module.exports = { removeTemp };
