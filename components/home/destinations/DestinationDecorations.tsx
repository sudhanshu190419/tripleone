export function ForestDivider({
  className = "",
  ...rest
}: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      {...rest}
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 360 44"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      {/* Thin decorative copper lines on left & right */}
      <line
        x1="18"
        y1="24"
        x2="128"
        y2="24"
        stroke="#C6824B"
        strokeWidth="1.35"
        strokeLinecap="round"
        opacity="0.9"
      />
      <line
        x1="232"
        y1="24"
        x2="342"
        y2="24"
        stroke="#C6824B"
        strokeWidth="1.35"
        strokeLinecap="round"
        opacity="0.9"
      />

      {/* Forest floor base line */}
      <path
        d="M150 37.5 Q180 39 210 37.5"
        stroke="#4D6652"
        strokeWidth="1.1"
        strokeLinecap="round"
        opacity="0.45"
      />

      {/* Left symmetrical conifer tree */}
      <g fill="#45604A">
        <path d="M162 12 L156 22 H160 L154 30 H159 L153 37 H171 L165 30 H170 L164 22 H168 Z" />
        <rect x="161" y="36.5" width="2" height="2" rx="0.6" fill="#324737" />
      </g>

      {/* Right symmetrical conifer tree */}
      <g fill="#45604A">
        <path d="M198 12 L192 22 H196 L190 30 H195 L189 37 H207 L201 30 H206 L200 22 H204 Z" />
        <rect x="197" y="36.5" width="2" height="2" rx="0.6" fill="#324737" />
      </g>

      {/* Center tallest conifer tree */}
      <g fill="#2E4735">
        <path d="M180 4 L173 14.5 H177.2 L170 24.5 H175.5 L168.5 34 H174.5 L167 37.5 H193 L185.5 34 H191.5 L184.5 24.5 H190 L182.8 14.5 H187 Z" />
        <rect x="178.7" y="37" width="2.6" height="2.4" rx="0.7" fill="#233728" />
      </g>
    </svg>
  );
}

export function MountainDivider({ className = "" }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 360 32"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      {/* Left horizontal decorative rule with subtle inward tip */}
      <line
        x1="14"
        y1="20"
        x2="132"
        y2="20"
        stroke="#B8AA98"
        strokeWidth="1.15"
        strokeLinecap="round"
        opacity="0.85"
      />
      <path d="M132 18.2 L136.5 20 L132 21.8 Z" fill="#9E9484" opacity="0.85" />

      {/* Right horizontal decorative rule with subtle inward tip */}
      <line
        x1="228"
        y1="20"
        x2="346"
        y2="20"
        stroke="#B8AA98"
        strokeWidth="1.15"
        strokeLinecap="round"
        opacity="0.85"
      />
      <path d="M228 18.2 L223.5 20 L228 21.8 Z" fill="#9E9484" opacity="0.85" />

      {/* Left lower mountain peak */}
      <polygon points="150,24 163,11 176,24" fill="#C2C8BA" />
      <polygon points="163,11 167,24 176,24" fill="#9FA897" />

      {/* Right lower mountain peak */}
      <polygon points="184,24 197,11 210,24" fill="#B9C1B1" />
      <polygon points="197,11 200,24 210,24" fill="#8E9886" />

      {/* Center taller geometric mountain peak */}
      <polygon points="163,24 180,5 197,24" fill="#D0D5C8" />
      <polygon points="180,5 182,24 197,24" fill="#8C9784" />
    </svg>
  );
}
