import { IconButton } from '../kit.tsx';
import { toast } from '../lib/toast.tsx';

/** Reading a tab again: one glyph under one name, the first of the buttons at the end of a tab's top row (the Web
 *  tab's is beside Back and Forward, where a browser has it). A read that works says nothing, since the tab then
 *  shows it; one that fails is said. `read` rejects with the words to say. */
export function Reload({ read, disabled }: { read: () => Promise<unknown>; disabled?: boolean }) {
  return (
    <IconButton
      icon="reload"
      label="Reload"
      disabled={disabled === true}
      onClick={() =>
        void read().catch((error: unknown) =>
          toast(error instanceof Error && error.message ? error.message : 'It couldn’t be read again.'),
        )
      }
    />
  );
}
