/** Where someone types, so the browser undoes their typing. Not a tick box, slider or colour: those have nothing to undo. */
const TYPED_IN = 'input:not([type="checkbox"], [type="radio"], [type="range"], [type="color"]), textarea, [contenteditable]';

/** Whether ⌘Z and the like belong to a text box, not to the canvas. */
export const undoesTyping = (target: Element): boolean => Boolean(target.closest?.(TYPED_IN));
