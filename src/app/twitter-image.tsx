import { renderDynamicFestivalSocialCard } from './opengraph-image';

export const dynamic = 'force-dynamic';
export const alt = 'Festival Official Portal';
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = 'image/png';

export default async function TwitterImage() {
  return renderDynamicFestivalSocialCard();
}
