import { pageOf } from '../../lib/pagination.js';
import type { ModuleDocs } from '../../lib/route-doc.js';
import {
  adminReviewSchema,
  listAllReviewsSchema,
  listReviewsSchema,
  myReviewSchema,
  publishedReviewSchema,
  replySchema,
  reviewPageSchema,
  reviewSchema,
} from './schemas.js';

export const reviewDocs: ModuleDocs = {
  listReviews: {
    method: 'get',
    path: '/products/:id/reviews',
    access: 'public',
    summary: 'The reviews of a product, newest first',
    query: listReviewsSchema,
    answer: reviewPageSchema,
    errors: ['NOT_FOUND'],
  },
  getMyReview: {
    method: 'get',
    path: '/products/:id/reviews/me',
    access: 'user',
    summary: 'My review of a product, and whether I may write one',
    answer: myReviewSchema,
    errors: ['NOT_FOUND'],
  },
  saveMyReview: {
    method: 'put',
    path: '/products/:id/reviews/me',
    access: 'user',
    summary: 'Write or change my review of a product I bought',
    body: reviewSchema,
    answer: publishedReviewSchema,
    errors: ['NOT_FOUND', 'NOT_PURCHASED'],
  },
  deleteMyReview: {
    method: 'delete',
    path: '/products/:id/reviews/me',
    access: 'user',
    summary: 'Delete my review of a product',
    errors: ['NOT_FOUND'],
  },
  listAllReviews: {
    method: 'get',
    path: '/admin/reviews',
    access: 'admin',
    summary: 'The reviews of all products, newest first',
    query: listAllReviewsSchema,
    answer: pageOf(adminReviewSchema),
  },
  replyToReview: {
    method: 'put',
    path: '/admin/reviews/:id/reply',
    access: 'admin',
    summary: 'Answer a review, or change the answer',
    body: replySchema,
    answer: adminReviewSchema,
    errors: ['NOT_FOUND'],
  },
  deleteReviewReply: {
    method: 'delete',
    path: '/admin/reviews/:id/reply',
    access: 'admin',
    summary: 'Take the answer back',
    errors: ['NOT_FOUND'],
  },
  deleteReview: {
    method: 'delete',
    path: '/admin/reviews/:id',
    access: 'admin',
    summary: 'Delete any review',
    errors: ['NOT_FOUND'],
  },
};
