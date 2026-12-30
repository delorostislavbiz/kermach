// Removes the folder of a test at its end. Windows may hold a folder for a moment after the last process in it has ended, and
// a plain rmSync then fails with EPERM although every test has passed. This one tries again: a folder that is let go within
// about five seconds goes. One that is held for good still throws, so a program that a test has left running is seen.
import fs from 'node:fs';

export function removeFolder(dir: string): void {
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
