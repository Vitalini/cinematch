/**
 * The street with the lit sign (scripts/scenes.ts). A phone has a file of its own, with only the
 * middle of the picture. It says nothing the text beside it does not say, so it has no words.
 */
export function Theatre() {
  return (
    <div className="theatre">
      <picture>
        <source media="(min-width: 640px)" srcSet="/scenes/theatre-1600.webp 1600w, /scenes/theatre-2400.webp 2400w" sizes="100vw" />
        <img src="/scenes/theatre-860.webp" alt={''} fetchPriority="high" />
      </picture>
    </div>
  );
}
