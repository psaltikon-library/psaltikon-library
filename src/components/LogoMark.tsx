interface LogoMarkProps {
  /** Height in px; the width follows from the drawing. */
  size?: number;
  className?: string;
}

/**
 * The library's own mark: the Greek letter Psi (for Psaltikon) under an ison,
 * the held note. Uses currentColor, so it takes the colour of whatever it sits
 * in. The same drawing is in public/favicon.svg and the loader in index.html.
 */
export default function LogoMark({ size = 28, className }: LogoMarkProps) {
  return (
    <svg
      className={className}
      height={size}
      width={(size * 600) / 820}
      viewBox="240 125 600 820"
      fill="currentColor"
      stroke="currentColor"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {/* ison */}
      <path
        transform="translate(-3 -12)"
        strokeWidth="7"
        d="M352 176C322 136 262 134 258 192C254 250 318 284 424 288C530 292 640 284 738 286C772 287 798 306 828 304C814 268 782 226 736 226C640 226 530 238 424 236C346 234 310 222 310 202C311 186 330 184 352 176Z"
      />
      {/* Psi */}
      <path
        transform="translate(0 8)"
        strokeWidth="9"
        d="M266 455L366 382C371 486 408 562 497 584L497 436L598 363L597 590C660 580 702 526 711 440L813 367C803 520 716 626 595 667C594 735 591 797 587 853L488 924C492 845 495 765 495 679C352 675 272 606 266 455Z"
      />
    </svg>
  );
}
