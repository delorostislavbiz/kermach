// @ts-check
// The removal of the temporary folder of a download (main.js download()).

/**
 * Removes the folder. Another program (an antivirus) can hold the file for a moment: the removal is retried, and a folder
 * that stayed is named in the log.
 * @param {string} dir
 * @param {{ cancelled: boolean, log: (m: string) => void, fs?: Pick<typeof import('fs'), 'rm' | 'existsSync'> }} o
 */
function removeTemp(dir, { log, fs = require('fs') }) {
  fs.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }, (e) => {
    if (e) log(`браузер: временная папка загрузки не удалена (${e.code}): ${dir}`);
  });
}

module.exports = { removeTemp };
