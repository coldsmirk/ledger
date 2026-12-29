import type { FactoryPayload, GetStylesApi } from "@mantine/core";
import type { CSSProperties } from "react";

/**
 * Keeps one identity for the Styles API for as long as it resolves the same answers.
 *
 * Mantine's `useStyles` re-resolves theme, `classNames`, `styles`, `vars`, `attributes` and the
 * props those read on every render, and returns a fresh getter each time. Neither obvious thing to
 * do with that getter works: handing it to a context rebuilds the context value on every render, so
 * nothing below stays memoized; pinning it behind a ref keeps the identity but freezes the answers,
 * so a real `styles.row` change never reaches a memoized row — and writing that ref during render
 * lets a transition React throws away restyle the tree on screen.
 *
 * The way out is to compare what the getter *resolves* rather than the getter itself. A revision
 * holds the answer to every selector and answers from those alone, so two that hold the same are
 * interchangeable: the committed one is kept and nothing below re-renders. The moment an answer
 * differs, this render's revision is returned, and because it goes into a context value that
 * identity change reaches even a `React.memo`ed row.
 *
 * Holding the answers is also what makes asking cheap. Every row and every cell asks as it is drawn,
 * and Mantine's getter puts the class names and the style of its selector together anew at each call.
 *
 * Committed in an insertion effect, never during render: a render React discards must not be able
 * to say what the tree on screen is styled with.
 */
import { useInsertionEffect, useRef } from "react";

/**
 * One selector's resolved props: whatever `attributes` put there, plus `className` and `style`.
 */
export type StylesAnswer = ReturnType<GetStylesApi<any>>;

/**
 * The Styles API as the table's parts ask it: a selector's answer, with a `style` of the asker's own over it.
 */
export type StylesRevision<Selector extends string> = (selector: Selector, own?: { style: CSSProperties | undefined }) => StylesAnswer;

type SelectorOf<Payload extends FactoryPayload> = NonNullable<Payload["stylesNames"]>;

type Answers<Selector extends string> = Record<Selector, StylesAnswer>;

/**
 * Own string keys, compared by identity. Never serialized: `attributes` carries whatever the
 * application put in it — event handlers, objects that refer to themselves — and writing answers
 * down as text would silently drop a replaced handler and throw on the rest.
 */
function sameShallow(previous: object, next: object): boolean {
  const before = Object.entries(previous);

  return before.length === Object.keys(next).length
    && before.every(([key, value]) => Object.hasOwn(next, key) && Object.is(value, (next as Record<string, unknown>)[key]));
}

function sameAnswer({ style: previousStyle, ...previous }: StylesAnswer, { style, ...next }: StylesAnswer): boolean {
  // Mantine builds a fresh `style` object on every render, so identity says nothing there; one
  // level of its own keys does. Everything else is compared by identity, which is what makes a
  // replaced handler a real change — and what makes an object-valued attribute conservatively
  // count as one.
  return sameShallow(previousStyle, style) && sameShallow(previous, next);
}

function resolveAnswers<Selector extends string>(
  getStyles: (selector: Selector) => StylesAnswer,
  selectors: readonly Selector[]
): Answers<Selector> {
  return Object.fromEntries(selectors.map(selector => [selector, getStyles(selector)])) as Answers<Selector>;
}

function revisionOf<Selector extends string>(answers: Answers<Selector>): StylesRevision<Selector> {
  return (selector, own) => {
    const answer = answers[selector];

    return own?.style === undefined ? answer : { ...answer, style: { ...answer.style, ...own.style } };
  };
}

export function useStylesRevision<Payload extends FactoryPayload>(
  getStyles: GetStylesApi<Payload>,
  selectors: ReadonlyArray<SelectorOf<Payload>>
): StylesRevision<SelectorOf<Payload>> {
  const answers = resolveAnswers<SelectorOf<Payload>>(getStyles, selectors);
  const committed = useRef<{ answers: Answers<SelectorOf<Payload>>; revision: StylesRevision<SelectorOf<Payload>> } | null>(null);
  const standing = committed.current;
  const drawn = standing !== null && selectors.every(selector => sameAnswer(standing.answers[selector], answers[selector]))
    ? standing
    : { answers, revision: revisionOf(answers) };

  useInsertionEffect(() => {
    committed.current = drawn;
  });

  return drawn.revision;
}
