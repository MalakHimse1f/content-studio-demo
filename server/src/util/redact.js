// Anything that might carry a credential is dropped line by line before it reaches a log or an error.

const SECRET_LINE = new RegExp(
  [
    'token=',
    '(?:access|refresh|id|auth)_token',
    '\\bbearer\\s',
    'authorization\\s*[:=]',
    'api[_-]?key',
    'client_secret',
    'password',
    'cookie\\s*[:=]',
    '[?&](?:key|token|code|state|secret|sig)=',
    '\\bya29\\.',
    '\\bsk-[A-Za-z0-9_-]{8,}',
    '\\beyJ[A-Za-z0-9_-]{20,}\\.',
    'authenticate the ACP server',
    '__STUDIO_AUTH_URL__',
  ].join('|'),
  'i',
);

/**
 * A command or address a person is asked to allow: a signed address keeps everything but its signature,
 * so they can still see which file goes where. Anything else that looks like a secret goes as usual.
 * @param {unknown} text
 */
export function redactAsk(text) {
  return redact(String(text ?? '').replace(/(https?:\/\/[^\s"'<>?]+\?)[^\s"'<>]+/g, '$1[signature hidden]'));
}

/** @param {unknown} text */
export function redact(text) {
  return String(text ?? '')
    .split('\n')
    .map((line) => (SECRET_LINE.test(line) ? '[redacted]' : line))
    .join('\n');
}
