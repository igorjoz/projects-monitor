import { createBrowserRouter } from 'react-router';
import { PublicLayout } from '@/components/layout/public-layout';
import { NotFoundPage } from '@/features/not-found-page';
import { HomePage } from '@/features/public/home-page';

// The public page is in the main chunk; admin code (Recharts, forms) is loaded on demand.
export const router = createBrowserRouter([
  {
    element: <PublicLayout />,
    children: [
      { path: '/', element: <HomePage /> },
      {
        // Charts live here; the home page stays in the main chunk without Recharts.
        path: '/p/:slug',
        lazy: async () => ({ Component: (await import('@/features/public/project-page')).PublicProjectPage }),
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  {
    path: '/login',
    lazy: async () => ({ Component: (await import('@/features/auth/login-page')).LoginPage }),
  },
  {
    path: '/admin',
    lazy: async () => ({ Component: (await import('@/components/layout/admin-layout')).AdminLayout }),
    children: [
      {
        index: true,
        lazy: async () => ({ Component: (await import('@/features/admin/dashboard-page')).DashboardPage }),
      },
      {
        path: 'projects/new',
        lazy: async () => ({
          Component: (await import('@/features/admin/project-editor-page')).ProjectEditorPage,
        }),
      },
      {
        path: 'projects/:id',
        lazy: async () => ({
          Component: (await import('@/features/admin/project-details-page')).ProjectDetailsPage,
        }),
      },
      {
        path: 'projects/:id/edit',
        lazy: async () => ({
          Component: (await import('@/features/admin/project-editor-page')).ProjectEditorPage,
        }),
      },
      {
        path: 'incidents',
        lazy: async () => ({ Component: (await import('@/features/admin/incidents-page')).IncidentsPage }),
      },
      {
        path: 'technologies',
        lazy: async () => ({
          Component: (await import('@/features/admin/technologies-page')).TechnologiesPage,
        }),
      },
      {
        path: 'system',
        lazy: async () => ({ Component: (await import('@/features/admin/system-page')).SystemPage }),
      },
      {
        path: 'design',
        lazy: async () => ({ Component: (await import('@/features/admin/tokens-page')).TokensPage }),
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
