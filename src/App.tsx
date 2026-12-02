import Layout from "./pages/layout";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider } from "./contexts/AuthContext";
import { ThemeProvider } from "./contexts/ThemeContext";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { LoginRoute } from "./components/LoginRoute";
function App() {
  return (
    <AuthProvider>
      <ThemeProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<Navigate to="/login" replace />} />
            <Route path="/login" element={<LoginRoute />} />
            <Route path="/home" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            } />

            <Route path="/users" element={
              <ProtectedRoute requiredRole="superuser">
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/masters/item/new" element={
              <ProtectedRoute requiredRole="admin">
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/masters/item" element={
              <ProtectedRoute requiredRole="admin" allowStockDepartment>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/masters/party" element={
              <ProtectedRoute requiredRole="admin" allowStockDepartment>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/masters/party/supplier" element={
              <ProtectedRoute requiredRole="admin" allowStockDepartment>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/masters/party/customer" element={
              <ProtectedRoute requiredRole="admin" allowStockDepartment>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/masters/template" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/masters/machine" element={
              <ProtectedRoute requiredRole="admin">
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/masters/operator" element={
              <ProtectedRoute requiredRole="admin">
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/masters/enum" element={
              <ProtectedRoute requiredRole="admin">
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/masters/warehouse" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/masters/operation" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/manufacturing/order-book/:id" element={
              <ProtectedRoute requiredRole="admin">
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/manufacturing/order-book" element={
              <ProtectedRoute requiredRole="admin">
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/manufacturing/work-order/:id" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/manufacturing/work-order" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/manufacturing/job-card" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/manufacturing/stock-entry" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/manufacturing/stock-entry/party/:partyId" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/manufacturing/stock-entry/:voucherId/chem" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/manufacturing/stock-entry/:voucherId" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/manufacturing/reports" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/manufacturing/reports/stock" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/manufacturing/reports/rm-balance" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/manufacturing/reports/roll-issues" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/manufacturing/reports/ink-stock" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/manufacturing/reports/ink-issues" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/manufacturing/reports/adhesive-stock" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/manufacturing/reports/adhesive-issues" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/manufacturing/reports/chemical-stock" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/manufacturing/reports/chemical-issues" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/manufacturing/reports/wip-all" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/manufacturing/reports/wip-printing" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/manufacturing/reports/wip-inspection" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/manufacturing/reports/wip-ecl" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/manufacturing/reports/wip-lamination" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/manufacturing/reports/wip-stock" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/manufacturing/reports/production-printing" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/manufacturing/reports/production-inspection" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/manufacturing/reports/production-ecl" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/manufacturing/reports/production-lamination" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            } />
            <Route path="/manufacturing/reports/production-slitting" element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            } />
          </Routes>
        </BrowserRouter>
      </ThemeProvider>
    </AuthProvider>
  );
}

export default App;
