import { gated } from '../gate.ts';
import { getRuntime } from '../runtime.ts';
import { filmImagesOn, filmImagesShown } from './layer.ts';

/** Whether a page shows film images and their credit. An error or a running restore means no. Without the layer it opens no database. */
export async function pageShowsImages(open = getRuntime): Promise<boolean> {
  if (!filmImagesOn()) return false;
  try {
    return (await gated(async () => filmImagesShown((await open()).db))) === true;
  } catch (err) {
    console.error('[cinematch]', err);
    return false;
  }
}
