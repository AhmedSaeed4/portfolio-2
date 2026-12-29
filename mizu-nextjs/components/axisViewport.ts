// A clockwise quarter turn puts the scene's horizontal axis down the phone
// and its vertical axis to the left. Keep gestures in scene coordinates.
export function scenePointer(stage: HTMLElement, e: PointerEvent) {
  return stage.dataset.turned !== undefined
    ? { x: e.clientY, y: -e.clientX }
    : { x: e.clientX, y: e.clientY }
}
