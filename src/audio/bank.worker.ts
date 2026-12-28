import { LOAD_ORDER, SOUND_RECIPES } from './bank.ts';

/** Synthesizes the sound bank off the main thread and streams each sound back when ready. */
const scope = self as unknown as {
  postMessage(message: unknown, transfer: Transferable[]): void;
  close(): void;
};

for (const name of LOAD_ORDER) {
  const samples = SOUND_RECIPES[name]!();
  // Each recipe is consumed exactly once. The two stems own independent arrays.
  scope.postMessage({ name, samples }, [samples.buffer]);
}
scope.close();
