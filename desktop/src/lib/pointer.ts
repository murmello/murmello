export function capture(element: Element, pointer: number): void {
  try {
    element.setPointerCapture(pointer);
  } catch {}
}
