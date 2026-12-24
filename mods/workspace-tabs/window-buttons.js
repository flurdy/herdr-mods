const BUTTONS = ["minimize", "maximize", "close"];

// A layout that does not declare a switch keeps that button.
export const windowButtons = (w, options) =>
  w?.buttons ? BUTTONS.filter(id => options[`${id}_button`] !== false) : [];

export const captionWidth = (count, { size, gap, margin }) =>
  count ? count * size + (count - 1) * gap + margin : 0;
