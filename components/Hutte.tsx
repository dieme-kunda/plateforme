// La case à impluvium joola, dessinée à la main : toit de chaume en entonnoir, murs de banco,
// grenier, rôniers et baobab. Animation lente : le soleil se lève, le chaume se tisse, les palmes bougent.

const chaume = Array.from({ length: 46 }, (_, i) => {
  const t = i / 45;
  const xTop = 236 + t * 368;                               // bord haut du toit
  const yTop = t < 0.5 ? 262 + Math.abs(t - 0.25) * 40 : 262 + Math.abs(t - 0.75) * 40;
  const xBas = 200 + t * 440;                               // bord de l'avant-toit
  const yBas = 352 + Math.sin(t * Math.PI) * 26;
  return { x1: xTop, y1: yTop + 6, x2: xBas, y2: yBas - 4, d: (i % 7) * 0.05 };
});

const briques = Array.from({ length: 5 }, (_, r) =>
  Array.from({ length: 9 }, (_, c) => ({ x: 268 + c * 36 + (r % 2 ? 18 : 0), y: 376 + r * 17, k: r * 9 + c }))
).flat().filter((b) => b.x < 572 && !(b.x > 380 && b.x < 452));

export default function Hutte({ className = '' }: { className?: string }) {
  return (
    <svg className={`hutte ${className}`} viewBox="0 0 800 560" role="img"
      aria-label="Une case à impluvium de Casamance, entourée de rôniers et d'un baobab, au soleil couchant">
      <defs>
        <linearGradient id="hCiel" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#F8F3EF" />
          <stop offset="1" stopColor="#EBDDCB" />
        </linearGradient>
        <radialGradient id="hSoleil" cx=".5" cy=".5" r=".5">
          <stop offset="0" stopColor="#E2C7A6" />
          <stop offset=".6" stopColor="#D7B48C" stopOpacity=".55" />
          <stop offset="1" stopColor="#D7B48C" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="hToit" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#B08A5F" />
          <stop offset="1" stopColor="#7C5E3F" />
        </linearGradient>
        <linearGradient id="hMur" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#9C7550" />
          <stop offset=".45" stopColor="#C9A27A" />
          <stop offset="1" stopColor="#8E6A48" />
        </linearGradient>
        <linearGradient id="hSol" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#E3D2BC" />
          <stop offset="1" stopColor="#D5BFA2" />
        </linearGradient>
        <filter id="hGrain"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" stitchTiles="stitch" /><feColorMatrix values="0 0 0 0 .1  0 0 0 0 .08  0 0 0 0 .06  0 0 0 .09 0" /><feComposite in2="SourceGraphic" operator="in" /></filter>
        <clipPath id="hCadre"><rect x="0" y="0" width="800" height="560" rx="28" /></clipPath>
      </defs>

      <g clipPath="url(#hCadre)">
        <rect width="800" height="560" fill="url(#hCiel)" />
        <g className="h-soleil"><circle cx="560" cy="210" r="150" fill="url(#hSoleil)" /><circle cx="560" cy="210" r="62" fill="#E2C7A6" opacity=".9" /></g>

        {/* Oiseaux */}
        <g className="h-oiseaux" fill="none" stroke="#1B283B" strokeWidth="2" strokeLinecap="round" opacity=".55">
          <path d="M150 110 q8 -7 16 0 q8 -7 16 0" /><path d="M196 88 q6 -5 12 0 q6 -5 12 0" /><path d="M120 140 q5 -4 10 0 q5 -4 10 0" />
        </g>

        {/* Horizon : rizières et bolong */}
        <path d="M0 392 Q200 372 400 384 T800 378 V560 H0Z" fill="#E6D6C1" />
        <g stroke="#1B283B" strokeOpacity=".16" strokeWidth="1.4" fill="none">
          <path d="M0 404 Q200 390 400 400 T800 396" /><path d="M0 418 Q220 404 420 414 T800 410" /><path d="M0 434 Q240 420 440 430 T800 426" />
        </g>
        <path d="M0 400 Q120 392 260 398 Q180 406 0 412Z" fill="#1B283B" opacity=".12" />

        {/* Baobab */}
        <g fill="#1B283B">
          <path d="M650 478 C652 430 654 380 652 340 C650 312 656 296 666 288 L694 288 C704 296 710 312 708 340 C706 380 708 430 712 478Z" />
          <path d="M660 300 C640 280 616 262 588 246 L594 238 C622 252 646 268 668 290Z" />
          <path d="M700 296 C720 276 744 262 770 252 L774 260 C750 270 726 284 706 302Z" />
          <path d="M672 292 C668 266 660 240 648 214 L656 210 C668 234 678 262 682 290Z" />
          <path d="M688 292 C696 262 708 238 726 214 L733 219 C716 242 704 266 696 294Z" />
          <g opacity=".95">
            <circle cx="586" cy="236" r="20" /><circle cx="606" cy="226" r="17" /><circle cx="570" cy="248" r="14" />
            <circle cx="646" cy="204" r="19" /><circle cx="628" cy="210" r="14" /><circle cx="664" cy="196" r="13" />
            <circle cx="728" cy="204" r="20" /><circle cx="748" cy="212" r="15" /><circle cx="710" cy="198" r="13" />
            <circle cx="770" cy="244" r="19" /><circle cx="786" cy="256" r="13" /><circle cx="754" cy="240" r="12" />
          </g>
          <g fill="#947352" opacity=".55"><circle cx="600" cy="220" r="5" /><circle cx="740" cy="200" r="5" /><circle cx="652" cy="196" r="4" /></g>
        </g>

        {/* Rôniers */}
        <g className="h-palme h-palme1" fill="none" stroke="#1B283B" strokeLinecap="round">
          <path d="M112 474 C116 400 120 320 132 226" strokeWidth="7" />
          <g strokeWidth="3.2">
            <path d="M132 226 C112 214 88 216 64 230" /><path d="M132 226 C116 200 98 190 72 190" /><path d="M132 226 C130 198 138 178 154 166" />
            <path d="M132 226 C156 206 180 204 204 212" /><path d="M132 226 C160 224 180 236 194 254" /><path d="M132 226 C112 236 98 252 92 274" />
          </g>
        </g>
        <g className="h-palme h-palme2" fill="none" stroke="#1B283B" strokeLinecap="round" opacity=".8">
          <path d="M196 470 C198 420 196 360 206 300" strokeWidth="5.5" />
          <g strokeWidth="2.6">
            <path d="M206 300 C190 290 172 292 154 302" /><path d="M206 300 C196 280 182 272 164 270" /><path d="M206 300 C210 280 222 268 236 262" />
            <path d="M206 300 C226 288 246 290 262 300" /><path d="M206 300 C222 304 236 318 242 334" />
          </g>
        </g>

        {/* Grenier */}
        <g>
          <path d="M150 470 V420 Q176 428 202 420 V470 Q176 478 150 470Z" fill="#A9825C" />
          <path d="M140 424 Q176 372 212 424 Q176 434 140 424Z" fill="url(#hToit)" />
          <path d="M176 380 L176 372" stroke="#1B283B" strokeWidth="3" strokeLinecap="round" />
        </g>

        {/* Ombre au sol */}
        <ellipse cx="420" cy="476" rx="260" ry="20" fill="#1B283B" opacity=".14" />

        {/* Murs de banco */}
        <path d="M250 352 L250 452 Q420 486 590 452 L590 352 Q420 380 250 352Z" fill="url(#hMur)" />
        <g className="h-briques">
          {briques.map((b) => (
            <rect key={b.k} x={b.x} y={b.y} width="30" height="11" rx="2" fill="#7C5E3F" opacity={0.16 + (b.k % 5) * 0.03}
              style={{ animationDelay: `${1.2 + b.k * 0.035}s` }} />
          ))}
        </g>
        <path d="M250 440 Q420 474 590 440 L590 452 Q420 486 250 452Z" fill="#6E5236" opacity=".55" />

        {/* Porte sculptée */}
        <path d="M388 462 V398 Q416 376 444 398 V466 Q416 470 388 462Z" fill="#1B283B" />
        <g stroke="#C29E78" strokeWidth="1.6" fill="none" opacity=".9">
          <path d="M396 410 Q416 394 436 410" /><path d="M402 424 h28" /><path d="M402 436 l14 10 l14 -10" /><path d="M402 450 h28" />
        </g>
        <circle cx="434" cy="438" r="2.4" fill="#E2C7A6" />

        {/* Toit en entonnoir (impluvium) */}
        <path d="M196 354 Q230 300 300 262 L382 286 Q420 296 458 286 L540 262 Q610 300 644 354 Q420 386 196 354Z" fill="url(#hToit)" />
        <g className="h-chaume" stroke="#E2C7A6" strokeWidth="1.3" strokeLinecap="round" opacity=".55">
          {chaume.map((l, i) => (
            <line key={i} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} style={{ animationDelay: `${0.4 + l.d + i * 0.012}s` }} />
          ))}
        </g>
        <ellipse cx="420" cy="282" rx="104" ry="15" fill="#1B283B" />
        <path d="M316 280 Q420 300 524 280" stroke="#E2C7A6" strokeWidth="2" fill="none" opacity=".5" />
        <path d="M196 354 Q420 386 644 354" stroke="#5E452E" strokeWidth="5" fill="none" strokeLinecap="round" />
        <g stroke="#5E452E" strokeWidth="2.4" strokeLinecap="round" opacity=".7">
          <path d="M214 356 l-4 12" /><path d="M262 364 l-3 12" /><path d="M318 370 l-2 12" /><path d="M520 370 l2 12" /><path d="M576 364 l3 12" /><path d="M626 356 l4 12" />
        </g>

        {/* Herbes au premier plan */}
        <g stroke="#1B283B" strokeLinecap="round" fill="none" opacity=".5">
          <path d="M60 520 q4 -24 0 -40" strokeWidth="2" /><path d="M70 520 q8 -20 16 -30" strokeWidth="2" /><path d="M52 520 q-8 -18 -16 -26" strokeWidth="2" />
          <path d="M700 522 q4 -22 0 -36" strokeWidth="2" /><path d="M712 522 q8 -18 14 -26" strokeWidth="2" />
        </g>
        <path d="M0 500 Q200 488 400 498 T800 494 V560 H0Z" fill="url(#hSol)" />
        <rect className="h-carre" x="64" y="512" width="18" height="18" fill="#947352" />

        <rect width="800" height="560" filter="url(#hGrain)" opacity=".55" />
      </g>
    </svg>
  );
}
