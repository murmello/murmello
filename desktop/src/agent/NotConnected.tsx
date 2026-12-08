import { Button, Icon } from '../kit.tsx';
import { useSource, useWorld } from '../world.tsx';

/** An agent's coding agent refused to work for want of a sign-in. It is signed in as the person signs it in, in its own
 *  terminal command; Try again says what was said last again. */
export function NotConnected({
  runtime: type,
  agent,
  again,
}: {
  runtime: string | null;
  agent: string;
  again: string | null;
}) {
  const source = useSource();
  const runtime = useWorld((world) => world.runtimes.find((each) => each.type === type));
  const name = runtime?.name ?? 'The coding agent';
  return (
    <div className="banner warn notconnected" role="group" aria-label={`${name} isn’t signed in`}>
      <Icon name="credentials" />
      <div className="grow">
        <b>{`${name} isn’t signed in`}</b>
        <small>Sign it in as you do in a terminal, then try again. Murmello uses it as you signed it in.</small>
      </div>
      {again ? (
        <Button kind="sec" small onClick={() => source.send(agent, again)}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}
