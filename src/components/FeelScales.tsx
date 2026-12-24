import { AXES } from '../engine/moods.ts';
import type { Axes } from '../engine/types.ts';
import { axisStep, axisWord, capitalised, t } from '../i18n/index.ts';

const STEPS = [1, 2, 3, 4, 5];

/**
 * How a film feels: tone, pace, intensity and story, each as five steps between its two end words,
 * the film's step filled. `loved` marks the average of the films this profile loved under it.
 * Assistive tech reads one sentence for each scale in place of the drawing.
 */
export function FeelScales({ axes, loved }: { axes: Axes; loved?: Axes }) {
  return (
    <div className="feel" data-testid="feel-scales">
      <ul className="feel-scales">
        {AXES.map((axis) => {
          const step = axisStep(axes[axis]);
          const lovedStep = loved ? axisStep(loved[axis]) : null;
          return (
            <li key={axis}>
              <span className="visually-hidden">{t.detail.step(t.detail.axes[axis], axisWord(axis, axes[axis]), step, lovedStep)}</span>
              <div aria-hidden="true">
                <p className="feel-words">
                  <span>{capitalised(t.axes[axis].low)}</span>
                  <span>{capitalised(t.axes[axis].high)}</span>
                </p>
                <div className="feel-steps">
                  {STEPS.map((n) => (
                    <span key={n} className={n === step ? 'feel-step is-film' : 'feel-step'}>
                      {n === lovedStep && <span className="feel-loved" />}
                    </span>
                  ))}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {loved && (
        <p className="feel-legend" aria-hidden="true">
          <span>
            <span className="feel-step is-film" />
            {t.detail.thisFilm}
          </span>
          <span>
            <span className="feel-loved" />
            {t.detail.lovedFilms}
          </span>
        </p>
      )}
    </div>
  );
}
