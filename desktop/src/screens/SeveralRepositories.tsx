import { useEffect, useState } from 'react';
import { Button, Icon, IconButton } from '../kit.tsx';
import { Picker } from '../lib/Picker.tsx';
import { toast } from '../lib/toast.tsx';
import {
  type Access,
  accessWords,
  type RepositoryNamed,
  type RepositorySet,
  repositoryName,
} from '../model/repositories.ts';
import { useSource } from '../world.tsx';
import { FolderField, tidyFolder } from './FolderField.tsx';

const where = (each: RepositoryNamed) => each.folder ?? each.origin ?? '';
const problem = (error: unknown) =>
  toast(error instanceof Error ? error.message : 'That didn’t go through. Try again in a moment.');
const accesses = (['rw', 'ro'] as const).map((id) => ({
  id,
  name: accessWords[id],
  note: id === 'rw' ? 'On a branch of its own, in a copy of its own' : 'In a copy it can’t change',
}));

export function SeveralRepositories({
  id,
  folder,
  machine,
  used,
  value,
  onChange,
}: {
  id: string;
  folder: string;
  machine: string;
  used: string[];
  value: RepositoryNamed[];
  onChange: (next: RepositoryNamed[]) => void;
}) {
  const source = useSource();
  const [adding, setAdding] = useState('');
  const [sets, setSets] = useState<RepositorySet[]>([]);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const [asked, ask] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again once a set is kept
  useEffect(() => {
    let current = true;
    source.repositories.sets(tidyFolder(folder), machine).then(
      (found) => {
        if (!current) return;
        setSets(found.sets);
        setTrouble(found.problem);
      },
      () => current && setSets([]),
    );
    return () => {
      current = false;
    };
  }, [source, folder, machine, asked]);

  const add = async () => {
    const typed = tidyFolder(adding);
    if (!typed) return;
    const top = machine === 'this' ? await source.repository(typed).catch(() => null) : typed;
    if (!top) return toast('That folder isn’t in a git repository.');
    if (value.some((each) => each.folder === top)) return toast(`${repositoryName(top)} is in the list already.`);
    onChange([...value, { folder: top, access: 'ro' }]);
    setAdding('');
  };
  const keep = () => {
    const name = naming?.trim();
    if (!name) return;
    source.repositories.keepSet(name, value, machine).then(() => {
      setNaming(null);
      ask((count) => count + 1);
      toast(`Kept as ${name}`);
    }, problem);
  };
  const act = (picked: string) => {
    if (picked === 'keep') return setNaming('');
    const [what, at] = picked.split(' ');
    const set = sets[Number(at)];
    if (!set) return;
    if (what === 'use') return onChange(set.repositories);
    source.repositories
      .shareSet(set.name, tidyFolder(folder), machine)
      .then((file) => toast(`Written to ${file}. Commit it to share it with the team.`, 6000), problem);
  };
  const choices = [
    ...sets.map((set, at) => ({
      id: `use ${at}`,
      name: set.name,
      note: `${set.shared ? 'The team’s' : 'Yours'} · ${set.repositories.map((each) => repositoryName(where(each))).join(', ')}`,
    })),
    ...(value.length ? [{ id: 'keep', name: 'Keep this list as a set…' }] : []),
    ...sets.flatMap((set, at) =>
      set.shared
        ? []
        : [{ id: `share ${at}`, name: `Share ${set.name} with the team`, note: 'Writes it in this repository' }],
    ),
  ];

  return (
    <div className="several">
      <ul aria-label="Repositories">
        {value.map((each, at) => (
          <li key={where(each)}>
            <Icon name="folder" size="sm" />
            <span className="grow clip" data-tip={where(each)}>
              {repositoryName(where(each))}
            </span>
            <Picker
              label={`What it may do in ${repositoryName(where(each))}`}
              look="tool"
              says={accessWords[each.access]}
              value={each.access}
              options={accesses}
              onPick={(access) =>
                onChange(value.map((one, place) => (place === at ? { ...one, access: access as Access } : one)))
              }
            />
            <IconButton
              small
              icon="x"
              label={`Leave ${repositoryName(where(each))} out`}
              onClick={() => onChange(value.filter((_, place) => place !== at))}
            />
          </li>
        ))}
      </ul>
      <form
        className="several-add"
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <FolderField
          id={`${id}-more`}
          value={adding}
          onChange={setAdding}
          used={used.filter((each) => !value.some((one) => one.folder === each))}
          choose={machine === 'this'}
          machine={machine}
          placeholder="Add a repository"
        />
        {adding.trim() ? <IconButton small icon="plus" label="Add it" onClick={() => void add()} /> : null}
        <Picker
          label="Sets of repositories"
          look="icon"
          small
          icon="list"
          value={null}
          options={choices}
          onPick={act}
        />
      </form>
      {naming !== null ? (
        <form
          className="several-add"
          onSubmit={(event) => {
            event.preventDefault();
            keep();
          }}
        >
          <div className="field sm grow">
            <input
              // biome-ignore lint/a11y/noAutofocus: a field opened on purpose: the keyboard goes where its typing goes
              autoFocus
              type="text"
              aria-label="Name of the set"
              placeholder="Name of the set"
              maxLength={60}
              value={naming}
              onChange={(event) => setNaming(event.target.value)}
              onKeyDown={(event) => event.key === 'Escape' && setNaming(null)}
            />
          </div>
          <Button kind="sec" small onClick={keep}>
            Keep
          </Button>
        </form>
      ) : null}
      <p>{trouble ?? 'It asks you when it needs another repository.'}</p>
    </div>
  );
}
