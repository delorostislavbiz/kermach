// Hiding secrets in text (t809, a shared place with t1135): kermach sessions --tail and the daemon's "asks permission" line.

// Secrets in the screen tail (t809) — the same patterns and placeholders as memclean.py of the MemPalace (loose mode).
// A value is replaced by the label [REDACTED:kind]; for a pattern with a group only the group is replaced, the field name stays.
const A0 = '(?<![A-Za-z0-9_])';
const A1 = '(?![A-Za-z0-9_])';
/** Narrow ones before general ones, sk-ant- before sk-. */
const SECRETS: [string, RegExp][] = [
  [
    'private_key_pem',
    /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY(?: BLOCK)?-----(?:[\s\S]{0,8000}?-----END (?:[A-Z]+ )?PRIVATE KEY(?: BLOCK)?-----)?/g,
  ],
  ...[
    ['anthropic_key', 'sk-ant-[A-Za-z0-9_-]{20,}'],
    ['openai_project_key', 'sk-proj-[A-Za-z0-9_-]{48,}'],
    ['openai_admin_key', 'sk-admin-[A-Za-z0-9_-]{40,}'],
    ['openai_key', 'sk-[A-Za-z0-9_-]{20,}'],
    ['google_api_key', 'AIza[0-9A-Za-z_-]{35}'],
    ['google_oauth_token', 'ya29\\.[0-9A-Za-z_-]{20,}'],
    ['xai_key', 'xai-[A-Za-z0-9]{40,}'],
    ['groq_key', 'gsk_[A-Za-z0-9]{20,}'],
    ['huggingface_token', 'hf_[A-Za-z0-9]{30,}'],
    ['replicate_token', 'r8_[A-Za-z0-9]{30,}'],
    ['perplexity_key', 'pplx-[A-Za-z0-9]{40,}'],
    ['databricks_token', 'dapi[A-Za-z0-9]{32}'],
    ['aws_access_key', 'AKIA[0-9A-Z]{16}'],
    ['aws_session_token', 'ASIA[0-9A-Z]{16}'],
    ['digitalocean_token', 'dop_v1_[a-f0-9]{64}'],
    ['github_fg_pat', 'github_pat_[A-Za-z0-9_]{60,}'],
    ['github_token', 'gh[pousr]_[A-Za-z0-9]{20,}'],
    ['gitlab_pat', 'glpat-[A-Za-z0-9_-]{16,}'],
    ['npm_token', 'npm_[A-Za-z0-9]{30,}'],
    ['pypi_token', 'pypi-AgEIcHlwaS5vcmc[A-Za-z0-9_-]{20,}'],
    ['stripe_secret', 'sk_(?:live|test)_[A-Za-z0-9]{20,}'],
    ['stripe_restricted', 'rk_(?:live|test)_[A-Za-z0-9]{20,}'],
    ['square_token', 'sq0[a-z]{3}-[A-Za-z0-9_-]{22,}'],
    ['braintree_token', 'access_token\\$production\\$[a-z0-9]{16}\\$[a-f0-9]{32}'],
    ['slack_token', 'xox[abprs]-[0-9A-Za-z-]{10,}'],
    ['twilio_api_key', 'SK[0-9a-fA-F]{32}'],
    ['twilio_account_sid', 'AC[0-9a-fA-F]{32}'],
    ['sendgrid_key', 'SG\\.[A-Za-z0-9_-]{22}\\.[A-Za-z0-9_-]{43}'],
    ['mailgun_key', 'key-[A-Za-z0-9]{32}'],
    ['discord_bot', '[MNO][A-Za-z0-9]{23}\\.[A-Za-z0-9_-]{6}\\.[A-Za-z0-9_-]{27}'],
    ['telegram_bot', '[0-9]{8,10}:[A-Za-z0-9_-]{35}'],
    ['shopify_token', 'shpat_[a-fA-F0-9]{32}'],
    ['jwt', 'eyJ[A-Za-z0-9_-]{10,}\\.eyJ[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}'],
  ].map(([k, body]) => [k, new RegExp(A0 + body + A1, 'g')] as [string, RegExp]),
  ['aws_secret_key', /aws.{0,20}?(?:secret|private)?[\s_-]?access[\s_-]?key[\s_-]?[:=][\s"']*([A-Za-z0-9/+=]{40})/gi],
  ['slack_webhook', /https:\/\/hooks\.slack\.com\/services\/T[A-Za-z0-9_]{8,}\/B[A-Za-z0-9_]{8,}\/[A-Za-z0-9_]{20,}/g],
  [
    'url_password',
    /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|rediss|amqp|s?ftp|ssh|https?):\/\/[^\s:/@"'<>]+:([^\s/@"'<>]+)@/gi,
  ],
  ['bearer_token', /\bbearer\s+([A-Za-z0-9._~+/=-]{20,})/gi],
  [
    'pass_in_backticks',
    /(?<![A-Za-z0-9_])(?:pass(?:word|wd|phrase)?|pwd|пароль|пароля)[*_]*\s*[:=]\s*[*_]*\s*`([^`\s]{4,})`/giu,
  ],
];
// \b in Python understands Cyrillic, in JS it does not: word boundaries are made with \p{L} and the u flag.
// t1938: the name may be the tail of a variable (DB_PASSWORD, OPENAI_API_KEY) and may end in _KEY or _TOKEN (SECRET_KEY); password_hash may not.
const SECRET_FIELD =
  /(?<![\p{L}\p{N}])(?:пароль|пароля|password|passwd|pass|pwd|token|токен|api[\s_-]?key|apikey|secret|секрет|ключ)(?:_(?:key|token))?(?![\p{L}\p{N}_])["'`]?\s*[:=]\s*["'`]?([^\s"'`,;]{8,})/giu;
const PLACEHOLDER = new RegExp(
  '^(?:x{3,}|\\*{3,}|\\.{3,}|-{3,}|<.*>|\\{.*\\}|\\[.*\\]|‹.*|' +
    'your[_\\-]?\\w*|my[_\\-]\\w*|some[_\\-]\\w*|test[_\\-]?(?:key|token|pass\\w*|secret)|example\\w*|sample\\w*|' +
    'changeme|placeholder|password|секрет|пароль|токен|ключ|тут|сюда|имя[_\\-]?записи|запись|keepass|\\.{0,3}|null|none|empty|' +
    '\\$\\{?[\\w:]+\\}?|\\$\\(.*|%\\w+%|(?:process\\.env|os\\.environ)\\S*)$',
  'i',
);
const placeholder = (v: string) => {
  const s = String(v || '')
    .trim()
    .replace(/…+$/, '')
    .replace(/^["'`]+|["'`]+$/g, '');
  return !s || PLACEHOLDER.test(s);
};

/** Hides the secrets in screen text. */
function hideSecrets(text: string) {
  let s = String(text);
  for (const [label, rx] of SECRETS) {
    s = s.replace(rx, (g: string, ...m: any[]) => {
      const v = typeof m[0] === 'string' ? m[0] : null;
      if (v === null) return `[REDACTED:${label}]`;
      if (placeholder(v)) return g;
      const at = g.lastIndexOf(v);
      return `${g.slice(0, at)}[REDACTED:${label}]${g.slice(at + v.length)}`;
    });
  }
  return s.replace(SECRET_FIELD, (g: string, v: string) => {
    // t1938 (d881): a short Russian word after the field name (for example a status such as "expired") is an ordinary word, not a secret.
    if (placeholder(v) || /^\p{Script=Cyrillic}{1,12}[.!?…]*$/u.test(v)) return g; // longer than 12 letters may be a password in Cyrillic
    const at = g.lastIndexOf(v);
    return `${g.slice(0, at)}[REDACTED:поле_с_секретом]${g.slice(at + v.length)}`;
  });
}

/**
 * Hides in the text the values already hidden in a command of the same tab (t1853): the agent's reply repeats a short token
 * from the command, and hideSecrets has no pattern for it (bearer needs 20 characters). Long values go before short ones: a short one may be part of a long one.
 * t1898: whole words only — "string" does not cut "substring", "1000" does not cut "10000"; a space or line break inside the value
 * (the agent wrapped a token, a password with a space) does not matter — the memory keeps the value without spaces.
 */
function hideKnown(text: string, values: Iterable<string>) {
  let s = String(text);
  for (const v of [...values].sort((a, b) => b.length - a.length)) {
    const chars = [...String(v).replace(/\s+/g, '')];
    if (!chars.length || !s.includes(chars[0] as string)) continue;
    const body = chars.map((c) => c.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('\\s*');
    s = s.replace(new RegExp(`(?<![\\p{L}\\p{N}_])${body}(?![\\p{L}\\p{N}_])`, 'gu'), '[REDACTED:из_команды]');
  }
  return s;
}

export { hideSecrets, hideKnown };
