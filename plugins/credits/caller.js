// @ts-check
'use strict';
// Who has called the command: a person and an agent look the same in a terminal, but the tab of an agent has its mark in the environment.
const { envOf } = require('../../daemon/platform');

/** @param {string} name */
const mark = (name) => String(envOf(process.env, name) || '').trim();

/** The agent of a card: KERMACH_CARD like t12, or t12,t13 for a pack of cards. */
const cardAgent = () => /^t\d{1,6}(?:,t\d{1,6})*$/.test(mark('CARD'));
/** An automation run (t2134): KERMACH_AUTOMATION like a-1234abcd, set by run.js for both the agent and the script. */
const autoRun = () => /^a-[0-9a-f]{8}$/.test(mark('AUTOMATION'));
/** Any tab that the program has opened for a task: also the builder of the cards and the summary of a phase. What it queues is not queued by the person. */
const agent = () => !!mark('CARD') || !!mark('AUTOMATION');

module.exports = { cardAgent, autoRun, agent };
