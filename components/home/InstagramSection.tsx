"use client";

import { useEffect, useState } from "react";
import { CardCarousel } from "@/components/ui/card-carousel";
import { getLatestCarouselImages } from "@/lib/services/carousel";

const reels = [
  {
    src: "/instagram/reel1.jpg",
    alt: "Property reel 1",
  },
  {
    src: "/instagram/reel2.jpg",
    alt: "Property reel 2",
  },
  {
    src: "/instagram/reel3.jpg",
    alt: "Property reel 3",
  },
  {
    src: "/instagram/reel4.jpg",
    alt: "Property reel 4",
  },
];

export default function InstagramSection() {
  const [images, setImages] = useState<typeof reels | null>(null);

  useEffect(() => {
    let active = true;

    const loadImages = async () => {
      try {
        const nextImages = await getLatestCarouselImages(4);
        const mapped = nextImages
          .filter((item) => item.src)
          .map((item) => ({
            src: item.src,
            alt: item.alt || "Carousel image",
          }));

        if (active) {
          setImages(mapped.length > 0 ? mapped : reels);
        }
      } catch {
        if (active) setImages(reels);
      }
    };

    void loadImages();

    return () => {
      active = false;
    };
  }, []);

  return (
    <section className="pt-0 pb-14 sm:pt-10 sm:pb-16">
      <div className="max-w-7xl mx-auto px-6">
        {images ? (
          <CardCarousel images={images} />
        ) : (
          <div className="animate-pulse">
            <div className="mb-8 flex flex-col items-center text-center sm:mb-12">
              <div className="mb-3 h-3 w-28 rounded-full bg-[#E8DED4]" />
              <div className="h-8 w-72 sm:w-96 rounded bg-[#E8DED4]" />
              <div className="mt-4 h-4 w-64 sm:w-80 rounded bg-[#E8DED4]" />
            </div>
            <div className="flex gap-3 sm:gap-4 lg:gap-5 overflow-hidden">
              {Array.from({ length: 4 }).map((_, index) => (
                <div
                  key={`carousel-skel-${index}`}
                  className="w-[180px] h-[320px] sm:w-[220px] sm:h-[391px] md:w-[260px] md:h-[462px] lg:w-[300px] lg:h-[533px] shrink-0 rounded-[20px] sm:rounded-[24px] lg:rounded-[28px] bg-[#EFE6DC]"
                />
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
