/**
 * Application routes configuration
 *
 * Defines all public and private routes for reuse across the application (e.g., middleware, sitemap, robots.txt)
 */

export const PUBLIC_ROUTES = [
  '/',
  '/playground',
  '/reference',
  '/reference/mad',
] as const;

export const PRIVATE_ROUTES = [
  '/classes',
  '/leaderboard',
  '/learn',
  '/sections',
  '/practice',
  '/profile',
  '/quests',
  '/settings',
  '/shop',
  '/teach',
] as const;

export type PublicRoute = (typeof PUBLIC_ROUTES)[number];
export type PrivateRoute = (typeof PRIVATE_ROUTES)[number];
export type AppRoute = PublicRoute | PrivateRoute;
