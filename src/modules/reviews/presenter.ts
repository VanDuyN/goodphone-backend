import type { ReviewWithAuthor, ReviewWithProduct } from './repository.js';
import type { AdminReview, Review } from './schemas.js';

/** Reviews are public, so the family name is cut to its first letter: "An N." */
function toAuthorName({ first_name, last_name }: ReviewWithAuthor) {
  const [initial = ''] = last_name;
  return `${first_name} ${initial.toUpperCase()}.`;
}

export function toReview(row: ReviewWithAuthor): Review {
  return {
    id: row.id,
    rating: row.rating,
    comment: row.comment,
    authorName: toAuthorName(row),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    reply: row.reply && row.replied_at ? { text: row.reply, at: row.replied_at } : null,
  };
}

export const toAdminReview = (row: ReviewWithProduct): AdminReview => ({
  ...toReview(row),
  product: { id: row.product_id, name: row.product_name, imageUrl: row.product_image_url },
});
