import { useEffect, useState } from 'react';
import { VisuallyHidden } from '@mantine/core';
import { useReducedMotion } from '@mantine/hooks';
import classes from './AuthLayout.module.css';

const TYPE_MS = 45;
const ERASE_MS = 22;
const HOLD_MS = 2600;
const REDUCED_HOLD_MS = 5000;

/**
 * Frases que se escrevem e se apagam, uma de cada vez, com cursor piscando.
 * Com "reduzir movimento" ligado no sistema, só troca a frase inteira de tempos em tempos.
 * Leitores de tela ouvem só a primeira frase (o texto animado fica fora da árvore de acessibilidade).
 */
export function Typewriter({ phrases }: { phrases: string[] }) {
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [length, setLength] = useState(0);
  const [erasing, setErasing] = useState(false);
  const phrase = phrases[index] ?? '';

  useEffect(() => {
    if (reduced) {
      const t = setTimeout(() => setIndex((i) => (i + 1) % phrases.length), REDUCED_HOLD_MS);
      return () => clearTimeout(t);
    }
    let t: ReturnType<typeof setTimeout>;
    if (!erasing && length < phrase.length) t = setTimeout(() => setLength(length + 1), TYPE_MS);
    else if (!erasing) t = setTimeout(() => setErasing(true), HOLD_MS);
    else if (length > 0) t = setTimeout(() => setLength(length - 1), ERASE_MS);
    else
      t = setTimeout(() => {
        setErasing(false);
        setIndex((i) => (i + 1) % phrases.length);
      }, 300);
    return () => clearTimeout(t);
  }, [reduced, erasing, length, phrase, phrases.length]);

  return (
    <>
      <VisuallyHidden>{phrases[0]}</VisuallyHidden>
      <span aria-hidden="true">
        {reduced ? phrase : phrase.slice(0, length)}
        <span className={classes.caret} />
      </span>
    </>
  );
}
