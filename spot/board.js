// Pointer capture keeps a drag (including either finger of a pinch) on the original canvas.
export function bindControls(game) {
  const canvas = game.canvas;
  const point = event => {
    const rect = canvas.getBoundingClientRect();
    return { clientX: (event.clientX - rect.left) * game.width / rect.width,
      clientY: (event.clientY - rect.top) * game.height / rect.height, identifier: event.pointerId };
  };
  const touch = event => ({ timeStamp: event.timeStamp, changedTouches: [point(event)] });
  const active = new Set();
  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    active.add(event.pointerId);
    game.touchStart(touch(event));
  });
  canvas.addEventListener('pointermove', event => {
    if (active.has(event.pointerId)) game.touchMove(touch(event));
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(type, event => {
      if (active.delete(event.pointerId)) game.touchEnd(touch(event), type === 'pointerup');
    });
  }
  canvas.addEventListener('wheel', event => {
    const pos = point(event);
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? game.height : 1;
    if (game.wheel({ x: pos.clientX, y: pos.clientY, deltaX: event.deltaX * unit, deltaY: event.deltaY * unit,
      ctrlKey: event.ctrlKey || event.metaKey, shiftKey: event.shiftKey })) event.preventDefault();
  }, { passive: false });
}
