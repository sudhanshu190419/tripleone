"use client";

import { useState, type FormEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";

interface FooterLinkItem {
  label: string;
  href: string;
}

const EXPLORE_LINKS: FooterLinkItem[] = [
  { label: "Stays", href: "/search" },
  { label: "Destinations", href: "/#explore-destinations-heading" },
  { label: "Experiences", href: "/#tripleone-showcase-heading" },
  { label: "Categories", href: "/#find-perfect-stay-heading" },
  { label: "Offers & Deals", href: "/search?sort=Price%3A+low+to+high" },
];

const COMPANY_LINKS: FooterLinkItem[] = [
  { label: "About TripleOne", href: "/#tripleone-showcase-heading" },
  { label: "How It Works", href: "/search" },
  { label: "Careers", href: "mailto:swapniltripleone@gmail.com?subject=Careers%20at%20TripleOne" },
  { label: "Contact Us", href: "mailto:swapniltripleone@gmail.com" },
];

const SUPPORT_LINKS: FooterLinkItem[] = [
  { label: "Help Center", href: "tel:+919311149346" },
  { label: "FAQs", href: "mailto:swapniltripleone@gmail.com?subject=TripleOne%20FAQs" },
  { label: "Cancellation Policy", href: "mailto:swapniltripleone@gmail.com?subject=Cancellation%20Policy" },
  { label: "Terms & Conditions", href: "#footer-legal" },
  { label: "Privacy Policy", href: "#footer-legal" },
];

function SocialIcon({ network }: { network: "instagram" | "youtube" | "facebook" | "linkedin" }) {
  switch (network) {
    case "instagram":
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
        </svg>
      );
    case "youtube":
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M21.6 7.2a2.7 2.7 0 0 0-1.9-1.9C18 4.8 12 4.8 12 4.8s-6 0-7.7.5A2.7 2.7 0 0 0 2.4 7.2 28.4 28.4 0 0 0 2 12a28.4 28.4 0 0 0 .4 4.8 2.7 2.7 0 0 0 1.9 1.9c1.7.5 7.7.5 7.7.5s6 0 7.7-.5a2.7 2.7 0 0 0 1.9-1.9A28.4 28.4 0 0 0 22 12a28.4 28.4 0 0 0-.4-4.8ZM10 15.2V8.8l5.5 3.2-5.5 3.2Z" />
        </svg>
      );
    case "facebook":
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M13.5 21v-7.5h2.5l.4-3h-2.9V8.6c0-.9.3-1.5 1.5-1.5h1.6V4.4c-.3 0-1.3-.1-2.4-.1-2.4 0-4 1.4-4 4.1v2.1H7.5v3h2.7V21h3.3Z" />
        </svg>
      );
    case "linkedin":
      return (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M6.5 8.5a2 2 0 1 1 0-4 2 2 0 0 1 0 4ZM4.8 10.2h3.4V20H4.8v-9.8Zm5.4 0h3.3v1.3h.1c.5-.9 1.6-1.6 3.2-1.6 3.4 0 4 2.2 4 5V20h-3.4v-4.4c0-1.1 0-2.5-1.6-2.5s-1.8 1.2-1.8 2.4V20h-3.8v-9.8Z" />
        </svg>
      );
  }
}

const SOCIAL_LINKS = [
  { name: "Instagram", network: "instagram" as const, href: "https://instagram.com" },
  { name: "YouTube", network: "youtube" as const, href: "https://youtube.com" },
  { name: "Facebook", network: "facebook" as const, href: "https://facebook.com" },
  { name: "LinkedIn", network: "linkedin" as const, href: "https://linkedin.com" },
];

function HostCardCornerLeaves() {
  return (
    <svg
      className="pointer-events-none absolute -top-1 -right-1 h-16 w-20 select-none"
      viewBox="0 0 88 72"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M36 4 C 54 12, 68 24, 84 42" stroke="#5A7D36" strokeWidth="1.2" strokeOpacity="0.65" />
      <path d="M32 3 C 42 1, 51 6, 56 14 C 45 14, 37 10, 32 3 Z" fill="#6F943E" />
      <path d="M48 13 C 58 8, 68 11, 73 20 C 62 21, 54 19, 48 13 Z" fill="#587C33" />
      <path d="M62 24 C 72 19, 82 22, 86 31 C 75 32, 67 29, 62 24 Z" fill="#7CA14B" />
      <path d="M72 36 C 81 35, 87 42, 87 51 C 79 48, 74 43, 72 36 Z" fill="#4E722C" />
      <path d="M40 12 C 33 17, 29 24, 29 31 C 37 27, 41 20, 40 12 Z" fill="#82A64F" />
    </svg>
  );
}

function GoldMountainCrest() {
  return (
    <div className="flex items-center justify-center gap-4 select-none" aria-hidden="true">
      <span className="h-px w-16 sm:w-24 bg-gradient-to-r from-transparent via-[#D7B56D]/65 to-[#D7B56D]/85" />
      <svg width="34" height="18" viewBox="0 0 34 18" fill="none" focusable="false">
        <path
          d="M2 15.5L9.5 4.5L14.5 11.8L17.6 7.5L22.2 14L25 10.2L31.5 15.5"
          stroke="#D7B56D"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M12.2 8.2L14.5 5.2L16.8 8.4" stroke="#E8CCA0" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="h-px w-16 sm:w-24 bg-gradient-to-l from-transparent via-[#D7B56D]/65 to-[#D7B56D]/85" />
    </div>
  );
}

export default function Footer() {
  const [hostEmail, setHostEmail] = useState("");
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null);

  const handleHostSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cleaned = hostEmail.trim();
    if (!cleaned) return;
    setSubmittedEmail(cleaned);
    setHostEmail("");
  };

  return (
    <footer className="relative overflow-hidden border-t border-[#E9E2D8] bg-[#FAF6F0]">
      {/* Upper Content Grid */}
      <div className="relative z-10 mx-auto max-w-[1340px] px-6 pt-12 pb-0 sm:px-8 lg:px-10 lg:pt-14">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-2 lg:grid-cols-[1.35fr_0.75fr_0.82fr_0.9fr_1.3fr] lg:items-start lg:gap-8">
          {/* Brand Column */}
          <div className="flex flex-col items-start lg:border-r lg:border-[#E5DDD2] lg:pr-8">
            <div className="flex w-full max-w-[215px] justify-center">
              <Link href="/" className="inline-block" aria-label="TripleOne home">
                <Image
                  src="/brand/tripleone-animation.svg"
                  alt="TripleOne"
                  width={140}
                  height={78}
                  className="h-14 w-auto object-contain sm:h-16"
                />
              </Link>
            </div>

            <h2
              className="mt-4 text-[clamp(1.6rem,2.4vw,2rem)] font-semibold leading-[1.12] tracking-[-0.02em] text-[#17281F]"
              style={{ fontFamily: "var(--font-display), 'Cormorant Garamond', Georgia, serif" }}
            >
              More Than a Stay,
              <br />
              It&apos;s an <em className="italic font-medium text-[#15422D]">Experience</em>
            </h2>

            <p className="mt-3 max-w-[270px] text-[13.5px] leading-[1.6] text-[#575049]">
              Handpicked stays across stunning destinations, designed for comfort,
              experiences and memorable getaways.
            </p>

            <div className="mt-5 flex items-center gap-2.5">
              {SOCIAL_LINKS.map((item) => (
                <a
                  key={item.name}
                  href={item.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={item.name}
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-[#DCD3C7] bg-white/80 text-[#2E2A26] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#0B3A26] hover:bg-[#0B3A26] hover:text-[#FAF6F0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B3A26]"
                >
                  <SocialIcon network={item.network} />
                </a>
              ))}
            </div>
          </div>

          {/* Explore Links */}
          <div>
            <h3
              className="mb-3.5 text-[18px] font-semibold tracking-[-0.01em] text-[#153C2A]"
              style={{ fontFamily: "var(--font-display), 'Cormorant Garamond', Georgia, serif" }}
            >
              Explore
            </h3>
            <ul className="space-y-2.5">
              {EXPLORE_LINKS.map((link) => (
                <li key={link.label}>
                  <Link
                    href={link.href}
                    className="text-[13.5px] font-medium text-[#3D3731] transition-colors hover:text-[#15422D] focus-visible:underline"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Company Links */}
          <div>
            <h3
              className="mb-3.5 text-[18px] font-semibold tracking-[-0.01em] text-[#153C2A]"
              style={{ fontFamily: "var(--font-display), 'Cormorant Garamond', Georgia, serif" }}
            >
              Company
            </h3>
            <ul className="space-y-2.5">
              {COMPANY_LINKS.map((link) => (
                <li key={link.label}>
                  <Link
                    href={link.href}
                    className="text-[13.5px] font-medium text-[#3D3731] transition-colors hover:text-[#15422D] focus-visible:underline"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Support Links */}
          <div>
            <h3
              className="mb-3.5 text-[18px] font-semibold tracking-[-0.01em] text-[#153C2A]"
              style={{ fontFamily: "var(--font-display), 'Cormorant Garamond', Georgia, serif" }}
            >
              Support
            </h3>
            <ul className="space-y-2.5">
              {SUPPORT_LINKS.map((link) => (
                <li key={link.label}>
                  <a
                    href={link.href}
                    className="text-[13.5px] font-medium text-[#3D3731] transition-colors hover:text-[#15422D] focus-visible:underline"
                  >
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          {/* Become a Host Card */}
          <div className="md:col-span-2 lg:col-span-1">
            <div className="relative overflow-hidden rounded-[22px] border border-[#E5DDD0] bg-[#FDFBF7] p-5 shadow-[0_14px_38px_-14px_rgba(20,42,30,0.12)] sm:p-6">
              <HostCardCornerLeaves />

              <div className="relative z-10 flex items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#D4DFD5] bg-[#EAF2EC] text-[#15422D]">
                  <svg
                    width="17"
                    height="17"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M3 10.5L12 3l9 7.5" />
                    <path d="M5.5 9.5V20a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V9.5" />
                    <path d="M10 21v-6h4v6" />
                  </svg>
                </span>

                <h3
                  className="text-[21px] font-semibold leading-tight text-[#153C2A]"
                  style={{ fontFamily: "var(--font-display), 'Cormorant Garamond', Georgia, serif" }}
                >
                  Become a Host
                </h3>
              </div>

              <p className="relative z-10 mt-2.5 text-[13px] leading-[1.55] text-[#575049]">
                List your property on TripleOne and welcome travelers from everywhere.
              </p>

              {submittedEmail ? (
                <div
                  className="relative z-10 mt-4 flex items-center gap-2 rounded-2xl border border-[#C6DBC9] bg-[#EEF6F0] px-3.5 py-3 text-[12.5px] font-medium text-[#15422D]"
                  role="status"
                >
                  <Check size={15} className="shrink-0" aria-hidden="true" />
                  <span>
                    Received for <span className="font-semibold">{submittedEmail}</span>. Our onboarding desk will reach out shortly.
                  </span>
                </div>
              ) : (
                <form
                  onSubmit={handleHostSubmit}
                  className="relative z-10 mt-4 flex items-center rounded-full border border-[#DED5C8] bg-[#F7F3EC] p-1 pl-4 transition-colors focus-within:border-[#15422D]"
                >
                  <input
                    type="email"
                    required
                    value={hostEmail}
                    onChange={(e) => setHostEmail(e.target.value)}
                    placeholder="Enter your email"
                    aria-label="Enter your email to become a host"
                    className="min-w-0 flex-1 bg-transparent text-[13px] text-[#1C1917] outline-none placeholder:text-[#7A7168]"
                  />
                  <button
                    type="submit"
                    aria-label="Submit host onboarding email"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#063322] text-[#FAF6F0] transition-colors hover:bg-[#0D4A33] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#063322]"
                  >
                    <ArrowRight size={17} strokeWidth={2} aria-hidden="true" />
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Scenic Mountain & Villa Horizon Artwork */}
      <div className="pointer-events-none relative z-0 -mt-6 w-full sm:-mt-12 lg:-mt-20">
        <Image
          src="/footer.webp"
          alt=""
          width={1920}
          height={424}
          sizes="100vw"
          loading="lazy"
          className="block w-full min-h-[130px] object-cover object-bottom select-none pointer-events-none sm:min-h-[175px]"
        />
      </div>

      {/* Bottom Dark Pine Green Copyright Bar merged seamlessly with footer.webp wave */}
      <div
        id="footer-legal"
        className="relative z-10 -mt-[22px] bg-[#053322] px-6 pt-3 pb-6 text-[#FAF6F0] sm:-mt-[42px] sm:pt-3.5 sm:pb-6 lg:-mt-[58px] lg:px-10"
      >
        <div className="mx-auto flex max-w-[1340px] flex-col items-center justify-between gap-3.5 md:flex-row">
          <p className="text-center text-[12.5px] font-normal text-[#EAE4D7]/90 md:text-left">
            © {new Date().getFullYear()} TripleOne. All rights reserved.
          </p>

          <GoldMountainCrest />

          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-[12.5px] text-[#EAE4D7]/90 md:justify-end">
            <a href="#footer-legal" className="transition-colors hover:text-[#EAD1AC]">
              Terms &amp; Conditions
            </a>
            <span className="text-[#FAF6F0]/35 select-none" aria-hidden="true">
              |
            </span>
            <a href="#footer-legal" className="transition-colors hover:text-[#EAD1AC]">
              Privacy Policy
            </a>
            <span className="text-[#FAF6F0]/35 select-none" aria-hidden="true">
              |
            </span>
            <Link href="/search" className="transition-colors hover:text-[#EAD1AC]">
              Site Map
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
