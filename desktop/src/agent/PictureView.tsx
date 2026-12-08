import { Button, cx, IconButton } from '../kit.tsx';
import { closePicture, isSvg, pictureShown } from '../model/pictures.ts';
import { revealFile } from '../model/reveal.ts';
import { useStore } from '../model/store.ts';
import { Sheet } from '../screens/Sheet.tsx';
import { usePicture } from './FileLinks.tsx';

/** The picture and its foot: its path, a way to it in Files, and Close. A drawing fills the room there is; a
 *  photograph is never made larger than it is. */
function Shown({ agent, path }: { agent: string; path: string }) {
  const url = usePicture(agent, path);
  return (
    <figure className="picture-in">
      <div className="picture-stage" aria-busy={!url}>
        {url ? <img className={cx(isSvg(path) && 'vector')} src={url} alt={path.split('/').at(-1) ?? path} /> : null}
      </div>
      <figcaption>
        <span className="mono clip grow">{path}</span>
        <Button
          kind="quiet"
          small
          onClick={() => {
            closePicture();
            revealFile(agent, path);
          }}
        >
          Show in Files
        </Button>
        <IconButton small icon="x" label="Close" onClick={closePicture} />
      </figcaption>
    </figure>
  );
}

/** One of an agent's pictures shown big, over the window: opened from its name or from the picture in a reply. */
export function PictureView() {
  const shown = useStore(pictureShown, (state) => state);
  return (
    <Sheet
      open={shown !== null}
      label={shown ? `The picture ${shown.path}` : 'A picture'}
      className="picture"
      close={closePicture}
    >
      {shown ? <Shown agent={shown.agent} path={shown.path} /> : null}
    </Sheet>
  );
}
