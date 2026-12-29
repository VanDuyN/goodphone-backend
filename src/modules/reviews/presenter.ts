import type { ReviewWithAuthor } from './repository.js';
import type { Review } from './schemas.js';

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
  };
}
