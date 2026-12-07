/**
 * Grows a small (32px) button's touch area to 44px without changing how it looks: an invisible
 * layer reaches 6px above and below and 4px to each side (half of the usual 8px gap).
 */
export const TAP_AREA = "relative after:absolute after:-inset-x-1 after:-inset-y-1.5";
