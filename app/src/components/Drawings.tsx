/* Shared SVG defs for the drawings. Mount once per page. Colours come from the --n-* tokens. */
export function DrawingDefs() {
  return (
    <svg aria-hidden="true" width="0" height="0" style={{ position: "absolute" }}>
      <defs>
        <filter id="hand" x="-10%" y="-10%" width="120%" height="120%" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency="0.022" numOctaves="2" seed="4" result="w" />
          <feDisplacementMap in="SourceGraphic" in2="w" scale="4.5" xChannelSelector="R" yChannelSelector="G" result="d" />
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="11" result="n" />
          <feColorMatrix in="n" type="matrix" values="0 0 0 0 0.05  0 0 0 0 0.16  0 0 0 0 0.2  2.6 0 0 0 -1.62" result="g" />
          <feComposite in="g" in2="d" operator="in" result="gi" />
          <feColorMatrix in="n" type="matrix" values="0 0 0 0 1  0 0 0 0 0.97  0 0 0 0 0.9  0 -2.4 0 0 0.78" result="l" />
          <feComposite in="l" in2="d" operator="in" result="li" />
          <feMerge>
            <feMergeNode in="d" />
            <feMergeNode in="li" />
            <feMergeNode in="gi" />
          </feMerge>
        </filter>

        <filter id="hand-sm" x="-10%" y="-10%" width="120%" height="120%" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency="0.03" numOctaves="2" seed="4" result="w" />
          <feDisplacementMap in="SourceGraphic" in2="w" scale="3" xChannelSelector="R" yChannelSelector="G" result="d" />
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="11" result="n" />
          <feColorMatrix in="n" type="matrix" values="0 0 0 0 0.05  0 0 0 0 0.16  0 0 0 0 0.2  1.6 0 0 0 -1.15" result="g" />
          <feComposite in="g" in2="d" operator="in" result="gi" />
          <feColorMatrix in="n" type="matrix" values="0 0 0 0 1  0 0 0 0 0.97  0 0 0 0 0.9  0 -1.8 0 0 0.52" result="l" />
          <feComposite in="l" in2="d" operator="in" result="li" />
          <feMerge>
            <feMergeNode in="d" />
            <feMergeNode in="li" />
            <feMergeNode in="gi" />
          </feMerge>
        </filter>

        <symbol id="i-moon" viewBox="0 0 120 120">
          <mask id="i-moon-cut" maskUnits="userSpaceOnUse" x="-20" y="-20" width="160" height="160">
            <rect x="-20" y="-20" width="160" height="160" fill="white" />
            <circle cx="84" cy="44" r="42" fill="black" />
          </mask>
          <g mask="url(#i-moon-cut)">
            <g filter="url(#hand)">
              <path d="M58 8c29-1 53 21 54 50s-21 53-50 54S9 91 8 62 29 9 58 8z" style={{ fill: "var(--n-sun)" }} />
            </g>
          </g>
        </symbol>

        <symbol id="i-sun" viewBox="0 0 120 120">
          <g filter="url(#hand)">
            <path d="M58 8c29-1 53 21 54 50s-21 53-50 54S9 91 8 62 29 9 58 8z" style={{ fill: "var(--n-sun)" }} />
          </g>
        </symbol>

        <symbol id="i-strip" viewBox="0 0 600 120" preserveAspectRatio="xMidYMid slice">
          <g filter="url(#hand)">
            <rect x="-20" y="-20" width="640" height="160" style={{ fill: "var(--n-sky)" }} />
            <g style={{ fill: "var(--n-dot)", opacity: "var(--dots-o, .55)" }}>
              <circle cx="109" cy="69.9" r="4.5" />
              <circle cx="199" cy="37.1" r="4.5" /><circle cx="244" cy="24.9" r="4.5" /><circle cx="289" cy="22.2" r="4.5" />
              <circle cx="334" cy="25.1" r="4.5" /><circle cx="379" cy="29.7" r="4.5" /><circle cx="424" cy="43.9" r="4.5" />
              <circle cx="469" cy="57.7" r="4.5" /><circle cx="514" cy="78.6" r="4.5" />
            </g>
            <circle cx="173" cy="44" r="19" style={{ fill: "var(--n-sun)", opacity: "var(--sun-o)" }} />
            <path d="M-20 98C40 72 70 54 96 52c20-1 34 16 54 26 40 18 80 4 112-16 18-11 34-8 50 6 38 30 88 18 128-4 18-9 34-4 50 10 40 28 90 24 130 18v50H-20z" style={{ fill: "var(--n-far)" }} />
            <path d="M300 140c40-40 72-56 92-56 18 0 32 12 52 20 56 20 116 6 176-4v40z" style={{ fill: "var(--n-near)" }} />
            <path d="M-20 104c170-6 420-4 640 2v34H-20z" style={{ fill: "var(--n-water)" }} />
          </g>
          {/* night: the sun is a moon */}
          <use href="#i-moon" x="152" y="23" width="42" height="42" style={{ opacity: "var(--moon-o)" }} />
        </symbol>

        {/* The house of the strip, on its own, so that it keeps to the left edge when the strip is cut. */}
        <symbol id="i-strip-shore" viewBox="0 0 600 120" preserveAspectRatio="xMinYMid slice">
          <g filter="url(#hand)">
            <path d="M-20 108c40-12 96-12 134 0 16 5 24 14 30 32H-20z" style={{ fill: "var(--n-land)" }} />
            <path d="M44 110l1-19 14-12 14 12 1 19z" style={{ fill: "var(--n-cabin)" }} />
            <path d="M40 93l19-17 19 17" fill="none" strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--n-roof)" }} />
            <rect x="54" y="94" width="10" height="9" rx="2" style={{ fill: "var(--n-win)" }} />
          </g>
        </symbol>
      </defs>
    </svg>
  );
}

export function Strip() {
  return (
    <svg className="strip-svg" aria-hidden="true" focusable="false">
      <use href="#i-strip" />
    </svg>
  );
}

export function StripShore() {
  return (
    <svg className="strip-svg" aria-hidden="true" focusable="false">
      <use href="#i-strip-shore" />
    </svg>
  );
}
