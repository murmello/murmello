import type { RepositoryAsks } from '../model/sandbox.ts';

export function RepositoryRequest({ asks }: { asks: RepositoryAsks }) {
  return (
    <dl className="kv sb-asks">
      <dt>File</dt>
      <dd className="mono">{asks.file}</dd>
      {asks.allow.length ? (
        <>
          <dt>Reach</dt>
          <dd className="mono">
            {asks.allow.map((domain) => (
              <div key={domain}>{domain}</div>
            ))}
          </dd>
        </>
      ) : null}
      {asks.afterWorktree ? (
        <>
          <dt>Run once</dt>
          <dd>
            <div className="code">{asks.afterWorktree}</div>
            <small>In its folder, inside the sandbox, before the agent next starts.</small>
          </dd>
        </>
      ) : null}
    </dl>
  );
}
