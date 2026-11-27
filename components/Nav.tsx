"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Pricing queue", match: (p: string) => p === "/" || p.startsWith("/price") },
  { href: "/learnings", label: "Learnings", match: (p: string) => p.startsWith("/learnings") },
  { href: "/approach", label: "Approach", match: (p: string) => p.startsWith("/approach") },
];

export default function Nav() {
  const path = usePathname() ?? "/";
  return (
    <nav className="nav">
      <Link href="/" className="logo">
        <span className="mark">R</span>
        <span className="name">RentSense</span>
      </Link>
      <div className="links">
        {LINKS.map((l) => (
          <Link key={l.href} href={l.href} className={l.match(path) ? "active" : ""}>
            {l.label}
          </Link>
        ))}
      </div>
      <div className="spacer" />
      <div className="who">Prototype · Bengaluru portfolio · synthetic data</div>
    </nav>
  );
}
