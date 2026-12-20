// Offsets are in the original UTF-16 string so they can be used with a textarea.
export function rhymeSegments(raw) {
  const segments = [];
  let start = 0;
  const push = end => {
    const span = raw.slice(start, end);
    const text = span.trim();
    if (text && /[\p{L}\p{N}]/u.test(text)) {
      const offset = start + span.length - span.trimStart().length;
      segments.push({text, start: offset, end: offset + text.length});
    }
  };
  for (const match of raw.matchAll(/\r?\n|[。？！；!?;]+|\.(?=\s|$)/g)) {
    push(match.index);
    start = match.index + match[0].length;
  }
  push(raw.length);
  return segments;
}
