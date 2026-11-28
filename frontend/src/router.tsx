import { createBrowserRouter, Outlet } from 'react-router-dom'
import { AuthProvider } from './auth/AuthProvider'
import {
  CHANGE_PASSWORD_PATH,
  HomeRedirect,
  LOGIN_PATH,
  PublicOnly,
  RequireAuth,
  RequireManager,
  RequirePermission,
  RequireSession,
} from './auth/guards'
import { CustomersPage } from './features/customers/CustomersPage'
import { DashboardPage } from './features/dashboard/DashboardPage'
import { OrdersPage } from './features/orders/OrdersPage'
import { ProductFormPage } from './features/products/ProductFormPage'
import { ProductsPage } from './features/products/ProductsPage'
import { SalesPage } from './features/sales/SalesPage'
import { TeamPage } from './features/team/TeamPage'
import { AppLayout, type PageHandle } from './layout/AppLayout'
import { currentMonthLabel } from './lib/format'
import { ChangePasswordPage } from './pages/ChangePasswordPage'
import { LoginPage } from './pages/LoginPage'
import { NotFoundPage } from './pages/NotFoundPage'

const page = (title: string, subtitle?: PageHandle['subtitle']): PageHandle => ({ title, subtitle })

export const router = createBrowserRouter([
  {
    // AuthProvider sous le routeur : les gardes et les pages peuvent naviguer.
    element: (
      <AuthProvider>
        <Outlet />
      </AuthProvider>
    ),
    children: [
      { element: <PublicOnly />, children: [{ path: LOGIN_PATH, element: <LoginPage /> }] },
      { element: <RequireSession />, children: [{ path: CHANGE_PASSWORD_PATH, element: <ChangePasswordPage /> }] },
      {
        element: <RequireAuth />,
        children: [
          {
            element: <AppLayout />,
            children: [
              { index: true, element: <HomeRedirect /> },
              {
                element: <RequireManager />,
                children: [
                  {
                    path: 'dashboard',
                    element: <DashboardPage />,
                    handle: page('Dashboard', () => `Vue d'ensemble de ${currentMonthLabel().toLowerCase()}`),
                  },
                  { path: 'clients', element: <CustomersPage />, handle: page('Clients', 'Clients reconnus à leur numéro de téléphone') },
                  { path: 'equipe', element: <TeamPage />, handle: page('Équipe', 'Vendeurs, droits et activité') },
                ],
              },
              { path: 'produits', element: <ProductsPage />, handle: page('Produits', 'Catalogue et stock') },
              {
                element: <RequirePermission perm="can_edit_products" />,
                children: [
                  {
                    path: 'produits/nouveau',
                    element: <ProductFormPage />,
                    handle: page('Nouveau produit', 'Renseignez les variantes et les prix'),
                  },
                ],
              },
              { path: 'produits/:productId', element: <ProductFormPage />, handle: page('Fiche produit') },
              {
                path: 'commandes',
                element: <OrdersPage />,
                handle: page('Commandes', 'Confirmation et suivi des commandes'),
              },
              {
                path: 'ventes',
                element: <SalesPage />,
                handle: page('Ventes', 'Historique et performance des ventes livrées'),
              },
              { path: '*', element: <NotFoundPage />, handle: page('Page introuvable') },
            ],
          },
        ],
      },
    ],
  },
])
