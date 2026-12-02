"use client";

import { useReveal } from "@/components/animations/useReveal";
import { ForestDivider } from "./DestinationDecorations";
import "./ExploreDestinationsHeader.css";

export default function ExploreDestinationsHeader() {
  const scopeRef = useReveal<HTMLElement>();

  return (
    <section
      ref={scopeRef}
      className="explore-dest-band"
      aria-labelledby="explore-destinations-heading"
    >
      <div className="explore-dest-texture" aria-hidden="true" />

      <div className="explore-dest-content" data-reveal-group data-reveal-stagger="0.1">
        <ForestDivider className="explore-dest-divider" data-reveal />

        <h2
          id="explore-destinations-heading"
          className="explore-dest-title"
          data-reveal
        >
          Explore Our Destinations
        </h2>

        <p className="explore-dest-subtitle" data-reveal>
          Discover amazing stays across India
        </p>
      </div>
    </section>
  );
}
