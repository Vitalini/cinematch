/**
 * The bridge at dusk (scripts/scenes.ts): a band at the top of the new releases on a phone, and the
 * right half of the page on a laptop until a film stands there. It has no words, as the theatre.
 */
export function Bridge() {
  return (
    <div className="bridge">
      <picture>
        <source media="(min-width: 640px)" srcSet="/scenes/bridge-1600.webp" />
        <img src="/scenes/bridge-860.webp" alt={''} fetchPriority="high" />
      </picture>
    </div>
  );
}
