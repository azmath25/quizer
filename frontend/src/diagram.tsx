// Original construction drawing for the dashboard and sign-in spread.
export function Diagram() {
  return (
    <svg className="qx-drawing" viewBox="0 0 530 304" fill="none" aria-hidden="true">
      <defs>
        <pattern id="squares" patternUnits="userSpaceOnUse" width="16" height="16">
          <path d="M16 0H0V16" stroke="#8ec6df" strokeWidth=".85" opacity=".55" />
        </pattern>
        <linearGradient id="book" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#199dcf" />
          <stop offset="1" stopColor="#036795" />
        </linearGradient>
        <linearGradient id="tool">
          <stop stopColor="#ffcd56" />
          <stop offset="1" stopColor="#ffa500" />
        </linearGradient>
        <filter id="paperShadow" x="-30%" y="-30%" width="165%" height="180%">
          <feDropShadow dx="2" dy="9" stdDeviation="8" floodColor="#14436e" floodOpacity=".18" />
        </filter>
      </defs>
      <g stroke="#4c9cc5" strokeWidth="1.2">
        <circle cx="273" cy="161" r="134" strokeDasharray="4 6" opacity=".55" />
        <path d="M40 233 464 53M76 96 482 239" strokeDasharray="4 6" opacity=".45" />
        <g transform="translate(54 130) rotate(-16)" strokeWidth="1.65">
          <path d="M0 18 31 0l31 18v35L31 71 0 53Z" fill="#badfee" fillOpacity=".33" />
          <path d="m0 18 31 18 31-18M31 36v35" />
          <path d="M31 0v35L0 53m31-18 31 18" strokeDasharray="4 3" />
        </g>
        <circle cx="69" cy="63" r="6" stroke="#ffad13" strokeWidth="3" />
        <g strokeWidth="2.6" strokeLinecap="round">
          <path d="M134 41v14m-7-7h14M442 236v16m-8-8h16" />
          <path stroke="#fa9d03" d="M83 248v14m-7-7h14M457 101v14m-7-7h14" />
        </g>
      </g>
      <g fill="#277ba8" fontFamily="Georgia,serif" fontStyle="italic">
        <text x="373" y="62" fontSize="22" transform="rotate(9 373 62)">
          a² + b² = c²
        </text>
        <text x="101" y="106" fontSize="32" transform="rotate(-10 101 106)">
          π
        </text>
        <text x="463" y="192" fontSize="34" transform="rotate(11 463 192)">
          ∑
        </text>
      </g>
      <g transform="rotate(-10 252 153)">
        <g filter="url(#paperShadow)">
          <rect x="158" y="41" width="194" height="234" rx="12" fill="#005780" />
          <rect x="159" y="34" width="192" height="236" rx="11" fill="url(#book)" />
          <rect x="166" y="32" width="179" height="231" rx="8" fill="#b4e1ee" stroke="#005580" />
          <rect x="166" y="28" width="179" height="231" rx="8" fill="#ddf2f6" stroke="#81b8cd" />
          <rect x="166" y="24" width="179" height="231" rx="8" fill="#fff" />
          <rect x="173" y="32" width="165" height="218" rx="4" fill="url(#squares)" />
          <path d="M191 25v228" stroke="#ffa650" strokeOpacity=".7" />
        </g>
        {Array.from({ length: 12 }, (_, i) => (
          <g key={i} transform={'translate(0 ' + i * 17.7 + ')'}>
            <circle cx="175" cy="43" r="3.1" fill="#23516c" />
            <path d="M175 43c-3-9-23-8-20 1" stroke="#184765" strokeWidth="3.8" strokeLinecap="round" />
            <path d="M173 41q-6-4-14-1" stroke="#99cfde" strokeWidth="1.6" strokeLinecap="round" />
          </g>
        ))}
        <g strokeLinecap="round" strokeLinejoin="round">
          <circle cx="265" cy="113" r="55" stroke="#2599c4" strokeWidth="1.6" />
          <path
            d="m215 136 87-64 13 64z"
            fill="#0098c5"
            fillOpacity=".12"
            stroke="#086a9a"
            strokeWidth="2.3"
          />
          <path d="M302 72v64M215 136l100-46M265 113l37-41" stroke="#128bb5" strokeDasharray="3 3" />
          <path d="M302 127h-9v9M231 124q5 5 4 12" stroke="#045784" strokeWidth="1.5" />
          {[
            [215, 136],
            [302, 72],
            [315, 136],
            [265, 113],
          ].map(([x, y]) => (
            <circle key={x} cx={x} cy={y} r="3.8" fill="#ffa500" stroke="#fff" strokeWidth="1" />
          ))}
          <path d="M213 199h85m-85 13h56m-56 13h76" stroke="#86bbd1" strokeWidth="3" />
        </g>
        <g fontFamily="Georgia,serif" fontStyle="italic" fontSize="14" fill="#085f88">
          <text x="201" y="148">
            A
          </text>
          <text x="318" y="149">
            B
          </text>
          <text x="304" y="66">
            C
          </text>
          <text x="253" y="107">
            O
          </text>
        </g>
      </g>
      <g transform="translate(415 85) rotate(29)" filter="url(#paperShadow)">
        <rect width="21" height="35" rx="6" fill="#f79073" />
        <path d="M0 24h21v164L10.5 216 0 188Z" fill="#f7d89e" />
        <path d="M0 24h21v164l-6-4-5 4-5-4-5 4Z" fill="url(#tool)" />
        <path d="M15 24h6v164l-6-4Z" fill="#e78502" />
        <path d="M3 25v155" stroke="#ffe495" strokeWidth="3" />
        <path d="M6 204h9l-4.5 12Z" fill="#174664" />
        <path d="M0 16h21v15H0Z" fill="#32779d" />
        <path d="M0 20h21M0 27h21" stroke="#9dd9eb" strokeWidth="2" />
      </g>
      <g transform="translate(410 263) rotate(19)" stroke="#116b99" strokeWidth="1.5">
        <path d="M-55 0a55 55 0 0 1 110 0Z" fill="#90d9ec" fillOpacity=".8" />
        <path d="M-34-7a35 35 0 0 1 68 0Z" fill="#def2f9" />
        {Array.from({ length: 17 }, (_, i) => (
          <path key={i} d={'M0-54v' + (i % 3 === 2 ? 12 : 7)} transform={'rotate(' + (10 * i - 80) + ')'} />
        ))}
      </g>
    </svg>
  )
}
