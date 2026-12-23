/**
 * The picture the scene is drawn into. The canvas can be sharper than this: the
 * scene is stretched to fill it, so ask here, not the renderer, how big a pixel is.
 */
export const drawn = { width: 1, height: 1, /** Drawn pixels to one CSS pixel. */ ratio: 1 };
