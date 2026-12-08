/** Gives an element every later event of a pointer, wherever the pointer goes, until it is let go: how a drag keeps
 *  hold of what is dragged. A pointer that is already gone can't be given, and the drag simply never starts. */
export function capture(element: Element, pointer: number): void {
  try {
    element.setPointerCapture(pointer);
  } catch {
    // The pointer was released between the press and this call.
  }
}
