import { IconButton } from '../kit.tsx';
import { toast } from '../lib/toast.tsx';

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
