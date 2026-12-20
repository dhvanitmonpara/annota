export function Artwork() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 300 200"
      width="260"
      className="max-w-full mb-6"
    >
      <defs>
        <linearGradient id="sky" x2="0.4" y2="1">
          <stop stopColor="#5145a6" />
          <stop offset=".62" stopColor="#ae8cff" />
          <stop offset="1" stopColor="#ffbcba" />
        </linearGradient>
        <linearGradient id="rock" x2=".3" y2="1">
          <stop stopColor="#7263d5" />
          <stop offset="1" stopColor="#30295e" />
        </linearGradient>
        <clipPath id="photo">
          <rect x="64" y="37" width="172" height="126" rx="11" />
        </clipPath>
      </defs>
      <g stroke="#595074" fill="#262239">
        <rect
          x="62"
          y="35"
          width="172"
          height="126"
          rx="12"
          transform="rotate(-13 150 100)"
        />
        <rect
          x="66"
          y="40"
          width="172"
          height="126"
          rx="12"
          transform="rotate(10 150 100)"
          fill="#332b51"
        />
      </g>
      <g clipPath="url(#photo)">
        <path fill="url(#sky)" d="M64 37H236V163H64Z" />
        <circle cx="111" cy="82" r="17" fill="#ffdfa9" />
        <path
          fill="#8972cc"
          d="M64 101L83 86L119 115L147 94L185 117L221 81L240 100V166H64Z"
        />
        <path
          fill="url(#rock)"
          d="M60 131L102 101L122 114L169 61L205 104L215 100L240 129V167H60Z"
        />
        <path
          fill="#afa0fc"
          d="M169 61L159 95L163 102L133 136L112 146L122 114Z"
        />
        <path fill="#ebe6ff" d="M169 61L143 90L159 84L164 90L170 82L187 91Z" />
        <path
          fill="#46378a"
          d="M64 113L86 120L131 146L194 112L236 126V165H64Z"
        />
        <path
          fill="#211c49"
          d="M64 148L98 136L144 145L193 130L236 110V166H64Z"
        />
      </g>
      <rect
        x="64"
        y="37"
        width="172"
        height="126"
        rx="11"
        fill="none"
        stroke="#c8b5ff"
        strokeOpacity=".6"
      />
      <g stroke="#eeeaff" strokeWidth="2" fill="#8560fd">
        <rect x="126" y="51" width="83" height="80" fill="none" />
        {[126, 209].flatMap((x) =>
          [51, 131].map((y) => (
            <rect
              key={x + "-" + y}
              x={x - 4}
              y={y - 4}
              width="8"
              height="8"
              rx="1"
            />
          )),
        )}
      </g>
      <path
        d="M213 135L226 174L233 160L249 154Z"
        fill="#faf9ff"
        stroke="#282143"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path
        d="M35 60v12m-6-6h12m220 33v14m-7-7h14M92 182v8m-4-4h8"
        stroke="#a58afb"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}
