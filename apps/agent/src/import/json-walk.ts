/**
 * Reads a JSON text of any size, handing over only the values asked for: a v5 export can be larger
 * than a JavaScript string can hold, so it is never parsed whole.
 */
export interface JsonFrame {
  array: boolean;
  /** The key being read inside an object; null in an array or before the first key. */
  key: string | null;
}

export async function walkJson(
  chunks: AsyncIterable<string>,
  /** Called at the start of every value with the frames around it. */
  want: (path: readonly JsonFrame[]) => boolean,
  onValue: (path: readonly JsonFrame[], value: unknown) => void,
): Promise<void> {
  const stack: JsonFrame[] = [];
  let awaitingKey = false;
  let inString = false;
  let isKey = false;
  let escaped = false;
  let inScalar = false;
  let seen = false;
  /** Text kept from earlier chunks, and where the kept text starts in this one (-1: nothing kept). */
  let kept = "";
  let from = -1;
  let captureDepth = -1;

  for await (const chunk of chunks) {
    if (from >= 0) from = 0;
    const begin = (i: number): void => {
      if (stack.length === 0) {
        if (seen) throw new SyntaxError("more than one JSON value");
        seen = true;
      }
      if (captureDepth < 0 && want(stack)) {
        captureDepth = stack.length;
        kept = "";
        from = i;
      }
    };
    const end = (i: number): void => {
      if (captureDepth !== stack.length) return;
      const text = kept + chunk.slice(from, i);
      captureDepth = -1;
      from = -1;
      kept = "";
      onValue(stack, JSON.parse(text));
    };
    for (let i = 0; i < chunk.length; i++) {
      const c = chunk.charCodeAt(i);
      if (inString) {
        if (escaped) escaped = false;
        else if (c === 92) escaped = true;
        else if (c === 34) {
          inString = false;
          if (!isKey) end(i + 1);
          else if (captureDepth < 0) {
            const top = stack[stack.length - 1];
            if (top !== undefined) top.key = JSON.parse(kept + chunk.slice(from, i + 1)) as string;
            from = -1;
            kept = "";
          }
        }
        continue;
      }
      if (inScalar && (c <= 32 || c === 44 || c === 93 || c === 125)) {
        inScalar = false;
        end(i);
      }
      if (c <= 32) continue;
      if (c === 34) {
        inString = true;
        isKey = awaitingKey;
        if (!isKey) begin(i);
        else if (captureDepth < 0) from = i;
        awaitingKey = false;
      } else if (c === 123 || c === 91) {
        begin(i);
        stack.push({ array: c === 91, key: null });
        awaitingKey = c === 123;
      } else if (c === 125 || c === 93) {
        const top = stack.pop();
        if (top === undefined || top.array !== (c === 93)) throw new SyntaxError("unbalanced JSON");
        awaitingKey = false;
        end(i + 1);
      } else if (c === 44) {
        awaitingKey = stack[stack.length - 1]?.array === false;
      } else if (c !== 58 && !inScalar) {
        begin(i);
        inScalar = true;
      }
    }
    if (from >= 0) kept += chunk.slice(from);
  }
  if (!seen || stack.length > 0 || inString) throw new SyntaxError("the JSON is cut short");
}
