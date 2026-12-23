import { Button, Icon } from '../kit.tsx';
import type { ComputerAccess, Permission } from '../model/computer.ts';
import { complain } from '../model/computer-access.ts';
import { useSource } from '../world.tsx';

const asked: { id: Permission; icon: string; name: string; why: string }[] = [
  {
    id: 'accessibility',
    icon: 'cursor',
    name: 'Accessibility',
    why: 'To read what a window says and press what is in it.',
  },
  {
    id: 'screen',
    icon: 'eye',
    name: 'Screen Recording',
    why: 'To show you the window live, and for pictures when text isn’t enough.',
  },
];

export function ComputerPermissions({
  access,
  machine,
  changed,
}: {
  access: ComputerAccess;
  machine: string;
  changed: (access: ComputerAccess) => void;
}) {
  const source = useSource().computer;
  return (
    <ul className="cu-permits">
      {asked.map(({ id, icon, name, why }) => (
        <li key={id}>
          <Icon name={icon} />
          <span className="grow">
            <b>{name}</b>
            <small>{why}</small>
          </span>
          {access.permissions?.[id] ? (
            <span className="cu-granted">
              <Icon name="check" size="sm" />
              Allowed
            </span>
          ) : (
            <Button kind="sec" small onClick={() => void source.permit(machine, id).then(changed).catch(complain)}>
              Allow…
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}
