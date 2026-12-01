import { useEffect } from 'react';
import { HashRouter, Routes, Route } from 'react-router-dom';
import Layout from './components/Layout';
import Home from './pages/Home';
import Products from './pages/Products';
import StockManage from './pages/StockManage';
import ScannerPage from './pages/ScannerPage';
import SetupGuide from './pages/SetupGuide';
import AddProduct from './pages/AddProduct';
import Vendors from './pages/Vendors';
import Transactions from './pages/Transactions';
import Reports from './pages/Reports';
import Purchases from './pages/Purchases';
import OnlineOrders from './pages/OnlineOrders';
import { useStore } from './store/useStore';

export default function App() {
  const { loadInitialData, fetchRemoteData, toastMessage } = useStore();

  useEffect(() => {
    const init = async () => {
      await loadInitialData();
      // Try fetching latest data automatically if online
      if (navigator.onLine) {
        fetchRemoteData();
      }
    };
    init();

    // Listen for online event to trigger sync
    const handleOnline = () => {
      useStore.getState().syncData();
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [loadInitialData, fetchRemoteData]);

  return (
    <>
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[200] max-w-[calc(100vw-2rem)] sm:max-w-xl ds-panel px-4 py-2.5 md:px-5 md:py-2.5 rounded-xl border border-sky-500/35 text-sm md:text-xs font-semibold text-[var(--text-primary)] shadow-xl flex items-center gap-2 break-words"
        >
          {toastMessage}
        </div>
      )}
      <HashRouter>
      <Routes>
        <Route path="/" element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="orders" element={<OnlineOrders />} />
          <Route path="products" element={<Products />} />
          <Route path="manage" element={<StockManage />} />
          <Route path="setup" element={<SetupGuide />} />
          <Route path="add-product" element={<AddProduct />} />
          <Route path="edit-product" element={<AddProduct />} />
          <Route path="edit-product/:id" element={<AddProduct />} />
          <Route path="vendors" element={<Vendors />} />
          <Route path="purchases" element={<Purchases />} />
          <Route path="transactions" element={<Transactions />} />
          <Route path="reports" element={<Reports />} />
        </Route>
        <Route path="/scan" element={<ScannerPage />} />
      </Routes>
    </HashRouter>
    </>
  );
}
