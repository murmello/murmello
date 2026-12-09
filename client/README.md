# @murmello/client

A client of the Murmello engine, in TypeScript with no framework, for Node 22 and later and for browsers.

Reaching an engine is part of the contract (`@murmello/contract/client`), and this package passes it on: finding this
computer's engine (`discover`, Node only), its authenticated calls (`EngineClient`, typed for the routes most apps use,
any other through `call`), whether the contract it speaks fits the one this client was built on (`fit`), and its
events across lost connections (`events`). What this package adds is an agent's conversation as an app holds it
(`Conversation`): its log as plain items, messages resent after a lost connection until the log shows them, approvals,
modes and models.

The engine wants its token on every request, WebSockets included. Node's own `WebSocket` sends it; a browser's can't,
so a page is given `{ url }` by a host that adds the token on the way out, or passes its own `WebSocket` factory.

```ts
import { discover } from '@murmello/client';

const engine = await discover();
const agent = (await engine.agents()).find((each) => each.state !== 'ended');
if (!agent) throw new Error('No agent to talk to');

const conversation = engine.conversation(agent.id);
conversation.subscribe(() => {
  // The reply: the log shows the message sent, the turn it started is over, and the agent's message is last.
  const last = conversation.items.at(-1);
  if (conversation.outgoing.length || conversation.working || last?.kind !== 'message') return;
  console.log(last.text);
  conversation.stop();
});
conversation.send('Which tests cover sign-in?'); // opens the conversation, and sends once it is open
```
