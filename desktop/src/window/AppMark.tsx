import { Wordmark } from './Wordmark.tsx';

/**
 * Murmello's name, beside the traffic lights at the top of the sidebar. It is drawn only while the sidebar is shown.
 * It opens nothing yet: what the app's menu held (an account, its plan) isn't part of this app.
 */
export function AppMark() {
  return (
    <span className="brand-btn brand-still">
      <Wordmark />
      <span className="vh">Murmello</span>
    </span>
  );
}
