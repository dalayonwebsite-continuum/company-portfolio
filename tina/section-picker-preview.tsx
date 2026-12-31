import React from 'react';

type Shape = 'banner' | 'button' | 'card' | 'copy' | 'dots' | 'field' | 'heading' | 'links' | 'media' | 'play' | 'question' | 'ticker';
const layouts: Record<string, Shape[][]> = {
  announcement: [['ticker']],
  booking: [['heading'], ['copy'], ['field', 'field'], ['field', 'field'], ['button']],
  contact: [['heading'], ['field', 'field'], ['field'], ['button']],
  faq: [['heading'], ['question'], ['question'], ['question']],
  footer: [['copy', 'links', 'links']],
  gallery: [['heading'], ['media', 'media', 'media']],
  header: [['heading', 'links']],
  hero: [['banner']],
  image: [['media', 'copy']],
  principles: [['heading', 'copy'], ['media', 'copy'], ['media', 'copy'], ['button']],
  impact: [['heading', 'media'], ['copy', 'copy', 'copy', 'copy']],
  jumplinks: [['button', 'button', 'button']],
  listing: [['heading'], ['card', 'card'], ['card', 'card']],
  marquee: [['ticker', 'ticker', 'ticker']],
  multicolumn: [['heading'], ['copy', 'copy', 'copy']],
  multirow: [['media', 'copy'], ['copy', 'media']],
  newsletter: [['heading'], ['copy'], ['field', 'button']],
  posts: [['heading'], ['card', 'card', 'card']],
  slideshow: [['banner'], ['dots']],
  story: [['heading'], ['media'], ['copy']],
  text: [['heading'], ['copy'], ['button']],
  utilities: [['ticker', 'links']],
  video: [['play']],
  work: [['heading'], ['card', 'card']],
};

export function SectionPickerSketch({ type }: { type: string }) {
  return (
    <div className="dalayon-section-sketch" data-section-layout={type} aria-hidden="true">
      {(layouts[type] ?? layouts.text).map((row, index) => (
        <div className="dalayon-section-sketch__row" key={index}>
          {row.map((shape, part) => <span data-shape={shape} key={part} />)}
        </div>
      ))}
    </div>
  );
}
