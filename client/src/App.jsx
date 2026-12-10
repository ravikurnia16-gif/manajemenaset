import { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useParams } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import api from './lib/axios';
import Layout from './components/Layout';
import Dashboard from './pages/Dashboard';
import AssetList from './pages/AssetList';
import AssetForm from './pages/AssetForm';
import AssetDetail from './pages/AssetDetail';
import MasterData from './pages/MasterData';
import RKBList from './pages/RKBList';
import RKBDetail from './pages/RKBDetail';
import ProcurementList from './pages/Procurement/ProcurementList';
import ProcurementForm from './pages/Procurement/ProcurementForm';
import ProcurementDetail from './pages/Procurement/ProcurementDetail';
import ProcurementHeadUnitApproval from './pages/Procurement/ProcurementHeadUnitApproval';
import ProcurementAssignmentOrderSign from './pages/Procurement/ProcurementAssignmentOrderSign';
import SikadProcurementPage from './pages/SikadProcurement';
import SpmbProcurementPage from './pages/SpmbProcurement';
import MaintenanceList from './pages/MaintenanceList';
import MaintenanceForm from './pages/MaintenanceForm';
import MaintenanceDetail from './pages/MaintenanceDetail';
import WarehouseDashboard from './pages/WarehouseDashboard';
import WarehouseStock from './pages/WarehouseStock';
import WarehouseStockForm from './pages/WarehouseStockForm';
import WarehouseTransactions from './pages/WarehouseTransactions';
import WarehouseTransactionForm from './pages/WarehouseTransactionForm';
import Settings from './pages/Settings';

import UniformOrderPage from './pages/UniformOrderPage';
import UniformOrderAdmin from './pages/UniformOrderAdmin';
import ManajemenSeragamDashboard from './pages/ManajemenSeragam/pages/DashboardPage';
import ManajemenSeragamMaster from './pages/ManajemenSeragam/pages/MasterDataPage';
import ManajemenSeragamStock from './pages/ManajemenSeragam/pages/StockPage';
import ManajemenSeragamSales from './pages/ManajemenSeragam/pages/SalesPage';
import ManajemenSeragamVendor from './pages/ManajemenSeragam/pages/VendorPage';
import UniformFinancePage from './pages/ManajemenSeragam/pages/UniformFinancePage';
import UnitOrderForm from './pages/UnitOrderForm';
import VehicleDashboard from './pages/Vehicle/VehicleDashboard';
import PersonnelDashboard from './pages/PersonnelDashboard';
import VehicleList from './pages/Vehicle/VehicleList';
import VehicleForm from './pages/Vehicle/VehicleForm';
import VehicleBooking from './pages/Vehicle/VehicleBooking';
import BusBooking from './pages/Vehicle/BusBooking';
import BusBookingPublic from './pages/Vehicle/BusBookingPublic';
import BusInvoicePublic from './pages/Vehicle/BusInvoicePublic';
import UniformInvoicePublic from './pages/UniformInvoicePublic';
import UniformInvoiceBatchPrint from './pages/UniformInvoiceBatchPrint';
import UniformOrderPublic from './pages/UniformOrderPublic';
import UniformTrackOrderPublic from './pages/UniformTrackOrderPublic';
import UniformConfirmIndentPublic from './pages/UniformConfirmIndentPublic';
import BusInvoiceBatchPrint from './pages/Vehicle/BusInvoiceBatchPrint';
import BusConfirmationPublic from './pages/Vehicle/BusConfirmationPublic';
import BusInvoiceVerify from './pages/Vehicle/BusInvoiceVerify';

// Modul Baru: Manajemen Workshop Baru (Unit 21)
import WorkshopBaruDashboard from './pages/WorkshopBaru/WorkshopBaruDashboard';
import WorkshopBaruBoard from './pages/WorkshopBaru/WorkshopBaruBoard';
import WorkshopBaruDetail from './pages/WorkshopBaru/WorkshopBaruDetail';
import WorkshopBaruOrderForm from './pages/WorkshopBaru/WorkshopBaruOrderForm';
import WorkshopBaruCatalog from './pages/WorkshopBaru/WorkshopBaruCatalog';
import WorkshopBaruExport from './pages/WorkshopBaru/WorkshopBaruExport';
import WorkshopBaruSettings from './pages/WorkshopBaru/WorkshopBaruSettings';

import VehicleMaintenanceList from './pages/Vehicle/VehicleMaintenanceList';
import VehicleMaintenanceForm from './pages/Vehicle/VehicleMaintenanceForm';
import VehicleMaintenanceDetail from './pages/Vehicle/VehicleMaintenanceDetail';
import VehicleWeeklyReport from './pages/Vehicle/VehicleWeeklyReport';
import VehicleInspectionForm from './pages/Vehicle/VehicleInspectionForm';
import VehicleInspectionList from './pages/Vehicle/VehicleInspectionList';
import VehicleReminderDashboard from './pages/Vehicle/VehicleReminderDashboard';
import LoginPage from './pages/LoginPage';
import DevRoleSwitcher from './components/DevRoleSwitcher';
import PublicAssetView from './pages/PublicAssetView';
import MutationList from './pages/MutationList';
import MutationForm from './pages/MutationForm';
import StaffPerformance from './pages/StaffPerformance';
import PersonnelRoutine from './pages/PersonnelRoutine';
import DisposalList from './pages/DisposalList';
import LoanList from './pages/LoanList';
import SarprasRules from './pages/SarprasRules';
import SarprasCalendar from './pages/SarprasCalendar';
import VendorManagement from './pages/VendorManagement';
import ReportPage from './pages/ReportPage';
import LaporanStaff from './pages/LaporanStaff';
import LaporanKabid from './pages/LaporanKabid';
import KinerjaManajemen from './pages/KinerjaManajemen';
import ModulePlaceholder from './components/ModulePlaceholder';
import OfficialResidence from './pages/OfficialResidence';
import QuickComplete from './pages/QuickComplete';
import EOffice from './pages/EOffice';
import AiOfficePage from './pages/AiOffice/AiOfficePage';
import PublicVerify from './pages/PublicVerify';
import AssetStandardCatalog from './pages/AssetStandardCatalog';
import AssetStandardForm from './pages/AssetStandardForm';
import AuditList from './pages/AuditList';
import AuditSessionDetail from './pages/AuditSessionDetail';
import ConstructionDashboard from './pages/ConstructionDashboard';
import ContractorList from './pages/ContractorList';

// import SecurityDashboard from './pages/Security/SecurityDashboard';
// import SecurityPosts from './pages/Security/SecurityPosts';
// import SecurityGuards from './pages/Security/SecurityGuards';
import ProtectedRoute from './components/ProtectedRoute';

// Guard akses Laporan & Kinerja Staf: hanya untuk posisi Kepala Bidang Sarana dan role Admin Aset
const LaporanRoute = ({ children }) => {
  let currentUser = {};
  try {
    const stored = localStorage.getItem('user');
    if (stored && stored !== 'undefined') {
      currentUser = JSON.parse(stored);
    }
  } catch (e) {
    console.error('Error parsing user in LaporanRoute', e);
  }

  const uRole = currentUser?.role || '';
  const uPos = (currentUser?.position || '').toLowerCase();
  const isAllowed = ['KABID_SARPRAS', 'ADMIN_ASET'].includes(uRole) ||
                    uPos.includes('kepala bidang sarana') ||
                    uPos.includes('kabid sarpras') ||
                    uPos.includes('admin aset');

  if (!isAllowed) {
    return <Navigate to="/dashboard" replace />;
  }

  return children;
};

// Guard khusus Kinerja & Laporan Strategis: Kepala Bidang Sarana, Admin Aset, & Super Admin
const KabidSaranaOnlyRoute = ({ children }) => {
  let currentUser = {};
  try {
    const stored = localStorage.getItem('user');
    if (stored && stored !== 'undefined') {
      currentUser = JSON.parse(stored);
    }
  } catch (e) {
    console.error('Error parsing user in KabidSaranaOnlyRoute', e);
  }

  const uPos = (currentUser?.position || '').toLowerCase();
  const uRole = currentUser?.role || '';
  const isAllowed = uPos.includes('kepala bidang sarana') || 
                    uPos.includes('admin aset') || 
                    uPos.includes('manajemen aset') ||
                    uRole === 'ADMIN_ASET' || 
                    uRole === 'KABID_SARPRAS' || 
                    uRole === 'SUPER_ADMIN';

  if (!isAllowed) {
    return <Navigate to="/dashboard" replace />;
  }

  return children;
};

// Guard akses Kantor AI: khusus posisi Kepala Bidang Sarana
const AiOfficeRoute = ({ children }) => {
  let currentUser = {};
  try {
    const stored = localStorage.getItem('user');
    if (stored && stored !== 'undefined') {
      currentUser = JSON.parse(stored);
    }
  } catch (e) {
    console.error('Error parsing user in AiOfficeRoute', e);
  }

  const uPos = (currentUser?.position || '').toLowerCase();
  const isAllowed = uPos.includes('kepala bidang sarana');

  if (!isAllowed) {
    return <Navigate to="/dashboard" replace />;
  }

  return children;
};

// Guard akses Management CCTV: Awalnya khusus position Kepala Bidang Sarana, atau user lain yang sudah diberi akses
const getInitialCctvAllowState = () => {
  try {
    const stored = localStorage.getItem('user');
    if (stored && stored !== 'undefined') {
      const currentUser = JSON.parse(stored);
      const uPos = (currentUser?.position || '').toLowerCase();
      if (uPos.includes('kepala bidang sarana')) {
        return true;
      }
    }
  } catch (e) {
    console.error('Error parsing user in CctvRoute', e);
  }
  return null;
};

const CctvRoute = ({ children }) => {
  const [allowed, setAllowed] = useState(getInitialCctvAllowState);

  useEffect(() => {
    if (allowed === true) return;

    let isMounted = true;
    api.get('/cctv/my-access')
      .then((res) => {
        if (isMounted) setAllowed(Boolean(res.data?.hasAccess));
      })
      .catch(() => {
        if (isMounted) setAllowed(false);
      });

    return () => { isMounted = false; };
  }, [allowed]);

  if (allowed === null) {
    return (
      <div className="py-16 text-center text-sm text-slate-500">
        Memeriksa hak akses Management CCTV...
      </div>
    );
  }

  if (!allowed) {
    return <Navigate to="/dashboard" replace />;
  }

  return children;
};

import CctvManagement from './pages/Cctv/CctvManagement';
import PublicSurvey from './pages/PublicSurvey';
import SurveyManager from './pages/SurveyManager';
import SurveyDashboard from './pages/SurveyDashboard';

// Inventory (Gudang Baru)
import InventoryDashboard from './pages/Inventory/InventoryDashboard';
import InventoryMaster from './pages/Inventory/InventoryMaster';
import InventoryStock from './pages/Inventory/InventoryStock';
import InventoryTransactions from './pages/Inventory/InventoryTransactions';
import InventoryVendorPage from './pages/Inventory/Vendor/InventoryVendorPage';
import InventoryOrders from './pages/Inventory/InventoryOrders';
import InventoryInvoicePublic from './pages/Inventory/InventoryInvoicePublic';



// Meneruskan tautan Workshop lama (bookmark / WhatsApp / state navigasi) ke Modul Workshop Baru
const LegacyWorkshopRedirect = ({ to }) => {
  const { id } = useParams();
  const location = useLocation();
  const targetPath = id ? `${to}/${id}` : to;
  return <Navigate to={`${targetPath}${location.search || ''}`} state={location.state} replace />;
};

function App() {
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.target.tagName === 'INPUT' && e.target.type === 'number') {
        if (['e', 'E', '+', '-'].includes(e.key)) {
          e.preventDefault();
        }
      }
    };

    const handleWheel = (e) => {
      if (e.target.tagName === 'INPUT' && e.target.type === 'number') {
        e.target.blur();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('wheel', handleWheel, { passive: false });

    // Fetch and apply global app settings (title, favicon)
    const fetchAppSettings = async () => {
      try {
        const res = await api.get('/settings');
        if (res.data) {
          const { orgName, orgLogo } = res.data;

          if (orgName) {
            document.title = orgName;
          }

          if (orgLogo) {
            // Find or create favicon link
            let link = document.querySelector("link[rel~='icon']");
            if (!link) {
              link = document.createElement('link');
              link.rel = 'icon';
              document.head.appendChild(link);
            }
            link.href = orgLogo;
          }
        }
      } catch (error) {
        console.error("Failed to load app settings for title/logo:", error);
      }
    };
    fetchAppSettings();

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('wheel', handleWheel);
    };
  }, []);

  let user = {};
  try {
    const storedUser = localStorage.getItem('user');
    if (storedUser && storedUser !== 'undefined') {
      user = JSON.parse(storedUser);
    }
  } catch (e) {
    console.error('Error parsing user data', e);
  }
  const isGlobalAdmin = ['SUPER_ADMIN', 'BIDANG_IT', 'ADMIN_ASET', 'KABID_SARPRAS'].includes(user?.role);
  const sarprasKeywords = [
    'sarana dan prasarana',
    'manajemen aset',
    'gudang dan logistik',
    'gudang',
    'teknisi',
    'keuangan dan administrasi',
    'kendaraan',
    'infrastruktur it',
    'desainer',
    'staff it'
  ];
  const role = user?.role || '';
  const pos = (user?.position || '').toLowerCase();
  const isStaffSarpras = isGlobalAdmin || sarprasKeywords.some(kw => pos.includes(kw));

  const isKabidSarpras = ['KABID_SARPRAS', 'SUPER_ADMIN'].includes(role) || pos.includes('kepala bidang sarana') || pos.includes('kabid sarpras');
  const isWorkshopUnit21 = user?.unitId === 21 || (user?.unit?.name || '').toLowerCase().includes('workshop');
  const isAdminAset = ['ADMIN_ASET', 'BIDANG_IT', 'SUPER_ADMIN'].includes(role) || pos.includes('admin aset') || isStaffSarpras;
  const canAccessWorkshopBaru = isKabidSarpras || isAdminAset || isWorkshopUnit21;
  const isKabidSarprasPosition = role === 'KABID_SARPRAS' || pos.includes('kepala bidang sarana') || pos.includes('kabid sarpras');
  const isAdminAsetRole = role === 'ADMIN_ASET' || pos.includes('admin aset');
  const canViewLaporan = isKabidSarprasPosition || isAdminAsetRole;
  const canViewEOffice = isAdminAset || pos.includes('kepala bidang sarana');

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/pesan-seragam" element={<UniformOrderPublic />} />
        <Route path="/public/asset/:id" element={<PublicAssetView />} />
        <Route path="/public/booking-bus" element={<BusBookingPublic />} />
        <Route path="/public/invoice-bus/batch" element={<BusInvoiceBatchPrint />} />
        <Route path="/public/invoice-bus/:id" element={<BusInvoicePublic />} />
        <Route path="/public/invoice-seragam/batch" element={<UniformInvoiceBatchPrint />} />
        <Route path="/gudang/seragam/invoice/batch" element={<UniformInvoiceBatchPrint />} />
        <Route path="/public/invoice-seragam/:id" element={<UniformInvoicePublic />} />
        <Route path="/public/invoice-gudang/:id" element={<InventoryInvoicePublic />} />
        <Route path="/verify/invoice-gudang/:id" element={<InventoryInvoicePublic />} />
        <Route path="/public/pesan-seragam" element={<UniformOrderPublic />} />
        <Route path="/public/lacak-pesanan" element={<UniformTrackOrderPublic />} />
        <Route path="/public/konfirmasi-indent/:id" element={<UniformConfirmIndentPublic />} />
        <Route path="/public/confirm-bus/:id/:token" element={<BusConfirmationPublic />} />
        <Route path="/q/:token" element={<QuickComplete />} />
        <Route path="/verify/:uuid" element={<PublicVerify />} />
        <Route path="/verify/bus-invoice/:id" element={<BusInvoiceVerify />} />
        <Route path="/public/survey" element={<PublicSurvey />} />
        <Route path="/public/approval-pengadaan/:batchId" element={<ProcurementHeadUnitApproval />} />
        <Route path="/public/perintah-pengadaan/:orderId" element={<ProcurementAssignmentOrderSign />} />

        {/* Semua route di dalam sini diproteksi */}
        <Route path="/" element={
          <ProtectedRoute>
            <Layout />
          </ProtectedRoute>
        }>
          <Route index element={<Navigate to={Capacitor.isNativePlatform() ? "/kendaraan/peminjaman" : "/dashboard"} />} />
          <Route path="dashboard" element={<Dashboard />} />
          <Route path="aset" element={<AssetList />} />
          <Route path="aset/view/:id" element={<AssetDetail />} />
          <Route path="aset/input" element={<AssetForm />} />
          <Route path="aset/edit/:id" element={<AssetForm />} />
          <Route path="aset/katalog-standar" element={<AssetStandardCatalog />} />
          <Route path="aset/katalog-standar/new" element={<AssetStandardForm />} />
          <Route path="aset/katalog-standar/edit/:id" element={<AssetStandardForm />} />
          <Route path="aset/audit" element={<AuditList />} />
          <Route path="aset/audit/:id" element={<AuditSessionDetail />} />
          <Route path="master" element={<MasterData />} />
          <Route path="rkb" element={<RKBList />} />
          <Route path="rkb/:id" element={<RKBDetail />} />
          <Route path="prasarana/proyek" element={<ConstructionDashboard />} />
          <Route path="prasarana/tukang" element={<ContractorList />} />
          <Route path="pemeliharaan" element={<MaintenanceList />} />
          <Route path="pemeliharaan/input" element={<MaintenanceForm />} />
          <Route path="pemeliharaan/:id" element={<MaintenanceDetail />} />
          <Route path="procurements" element={<ProcurementList />} />
          <Route path="procurements/new" element={<ProcurementForm />} />
          <Route path="procurements/:id" element={<ProcurementDetail />} />
          <Route path="sikad-procurements" element={<SikadProcurementPage />} />
          <Route path="spmb-procurements" element={<SpmbProcurementPage />} />
          <Route path="vendors" element={<VendorManagement />} />

          {/* Redirect Modul Workshop lama ke Modul Workshop Baru (Unit 21) */}
          <Route path="workshop/dashboard" element={<LegacyWorkshopRedirect to="/workshop-baru/dashboard" />} />
          <Route path="workshop/orders" element={<LegacyWorkshopRedirect to="/workshop-baru/board" />} />
          <Route path="workshop/orders/new" element={<LegacyWorkshopRedirect to="/workshop-baru/orders/new" />} />
          <Route path="workshop/orders/:id" element={<LegacyWorkshopRedirect to="/workshop-baru/orders" />} />

          {/* Modul Baru: Manajemen Workshop Baru (Unit 21) */}
          <Route path="workshop-baru/dashboard" element={canAccessWorkshopBaru ? <WorkshopBaruDashboard /> : <Navigate to="/dashboard" replace />} />
          <Route path="workshop-baru/board" element={<WorkshopBaruBoard />} />
          <Route path="workshop-baru/orders/new" element={canAccessWorkshopBaru ? <WorkshopBaruOrderForm /> : <Navigate to="/dashboard" replace />} />
          <Route path="workshop-baru/orders/:id" element={<WorkshopBaruDetail />} />
          <Route path="workshop-baru/catalog" element={canAccessWorkshopBaru ? <WorkshopBaruCatalog /> : <Navigate to="/dashboard" replace />} />
          <Route path="workshop-baru/export" element={canAccessWorkshopBaru ? <WorkshopBaruExport /> : <Navigate to="/dashboard" replace />} />
          <Route path="workshop-baru/settings" element={canAccessWorkshopBaru ? <WorkshopBaruSettings /> : <Navigate to="/dashboard" replace />} />

          <Route path="settings" element={<Settings />} />

          <Route path="mutasi" element={<MutationList />} />

          {/* Module: Survey Kepuasan */}
          <Route path="survey/manage" element={
            ['SUPER_ADMIN', 'ADMIN_ASET', 'KABID_SARPRAS'].includes(user?.role) ? <SurveyManager /> : <Navigate to="/dashboard" />
          } />
          <Route path="survey/results" element={
            ['SUPER_ADMIN', 'ADMIN_ASET', 'KABID_SARPRAS'].includes(user?.role) ? <SurveyDashboard /> : <Navigate to="/dashboard" />
          } />
          <Route path="mutasi/request" element={<MutationForm />} />
          <Route path="penghapusan" element={<DisposalList />} />
          <Route path="peminjaman" element={<LoanList />} />

          <Route path="rumah-dinas" element={<OfficialResidence />} />

          {/* Module: Manajemen Kendaraan */}
          <Route path="kendaraan/dashboard" element={<VehicleDashboard />} />
          <Route path="kendaraan/data" element={<VehicleList />} />
          <Route path="kendaraan/data/new" element={<VehicleForm />} />
          <Route path="kendaraan/data/edit/:id" element={<VehicleForm />} />
          <Route path="kendaraan/peminjaman" element={<VehicleBooking />} />
          <Route path="kendaraan/booking-bus" element={<BusBooking />} />
          <Route path="kendaraan/pemeliharaan" element={<VehicleMaintenanceList />} />
          <Route path="kendaraan/pemeliharaan/new" element={<VehicleMaintenanceForm />} />
          <Route path="kendaraan/pemeliharaan/edit/:id" element={<VehicleMaintenanceForm />} />
          <Route path="kendaraan/pemeliharaan/view/:id" element={<VehicleMaintenanceDetail />} />
          <Route path="kendaraan/pemeliharaan/reminder" element={<VehicleReminderDashboard />} />
          <Route path="kendaraan/laporan-mingguan/:id" element={<VehicleWeeklyReport />} />
          <Route path="kendaraan/inspeksi/:id" element={<VehicleInspectionForm />} />
          <Route path="kendaraan/inspeksi/riwayat/:id" element={<VehicleInspectionList />} />

          {/* Module: Manajemen Gudang Baru (Inventory) */}
          <Route path="inventory/dashboard" element={<InventoryDashboard />} />
          <Route path="inventory/master" element={<InventoryMaster />} />
          <Route path="inventory/stok" element={<InventoryStock defaultTab="stock" />} />
          <Route path="inventory/stock" element={<Navigate to="/inventory/stok" replace />} />
          <Route path="inventory/transaksi" element={<InventoryStock defaultTab="transactions" />} />
          <Route path="inventory/transactions" element={<Navigate to="/inventory/transaksi" replace />} />
          <Route path="inventory/pesanan" element={<InventoryOrders />} />
          <Route path="inventory/invoice/:id" element={<InventoryInvoicePublic />} />
          <Route path="inventory/vendor" element={<InventoryVendorPage />} />

          {/* Module: Manajemen Gudang (Lama) */}
          <Route path="gudang/dashboard" element={<WarehouseDashboard />} />
          <Route path="gudang/stok" element={<WarehouseStock />} />
          <Route path="gudang/stok/input" element={<WarehouseStockForm />} />
          <Route path="gudang/stok/edit/:id" element={<WarehouseStockForm />} />
          <Route path="gudang/transaksi" element={<WarehouseTransactions />} />
          <Route path="gudang/transaksi/input" element={<WarehouseTransactionForm />} />
          <Route path="gudang/pesanan" element={<UniformOrderAdmin />} />
          {/* Module: Manajemen Seragam */}
          <Route path="gudang/seragam" element={<Navigate to={['SUPER_ADMIN', 'ADMIN_ASET', 'KABID_SARPRAS'].includes(role) ? "/gudang/seragam/dashboard" : "/gudang/seragam/penjualan"} replace />} />
          <Route path="gudang/seragam/dashboard" element={['SUPER_ADMIN', 'ADMIN_ASET', 'KABID_SARPRAS'].includes(role) ? <ManajemenSeragamDashboard /> : <Navigate to="/gudang/seragam/penjualan" replace />} />
          <Route path="gudang/seragam/master" element={['SUPER_ADMIN', 'ADMIN_ASET', 'KABID_SARPRAS'].includes(role) ? <ManajemenSeragamMaster /> : <Navigate to="/gudang/seragam/penjualan" replace />} />
          <Route path="gudang/seragam/stok" element={['SUPER_ADMIN', 'ADMIN_ASET', 'KABID_SARPRAS'].includes(role) ? <ManajemenSeragamStock /> : <Navigate to="/gudang/seragam/penjualan" replace />} />
          <Route path="gudang/seragam/penjualan" element={<ManajemenSeragamSales />} />
          <Route path="gudang/seragam/vendor" element={['SUPER_ADMIN', 'ADMIN_ASET', 'KABID_SARPRAS'].includes(role) ? <ManajemenSeragamVendor /> : <Navigate to="/gudang/seragam/penjualan" replace />} />
          <Route path="gudang/seragam/keuangan" element={['SUPER_ADMIN', 'ADMIN_ASET', 'KABID_SARPRAS'].includes(role) ? <UniformFinancePage /> : <Navigate to="/gudang/seragam/penjualan" replace />} />

          {/* Module: Manajemen Personalia */}
          <Route path="personalia/dashboard" element={
            ['SUPER_ADMIN', 'ADMIN_ASET', 'KABID_SARPRAS'].includes(user?.role)
              ? <PersonnelDashboard />
              : <Navigate to="/dashboard" />
          } />
          <Route path="personalia/kinerja" element={<StaffPerformance />} />
          <Route path="personalia/kalender" element={<SarprasCalendar />} />
          <Route path="personalia/rutin" element={<PersonnelRoutine />} />
          <Route path="personalia/kpi" element={<Navigate to="/personalia/kinerja?tab=KPI" replace />} />

          {/* <Route path="security/dashboard" element={<SecurityDashboard />} />
          <Route path="security/pos" element={<SecurityPosts />} />
          <Route path="security/anggota" element={<SecurityGuards />} />
          <Route path="security/jadwal" element={<SecuritySchedule />} /> */}

          <Route path="laporan" element={
            <LaporanRoute>
              <LaporanStaff />
            </LaporanRoute>
          } />
          <Route path="laporan/:tab" element={
            <LaporanRoute>
              <LaporanStaff />
            </LaporanRoute>
          } />
          <Route path="laporan-aset-keuangan" element={
            <KabidSaranaOnlyRoute>
              <ReportPage />
            </KabidSaranaOnlyRoute>
          } />
          {/* Redirect /kinerja-manajemen ke menu terpadu /laporan */}
          <Route path="kinerja-manajemen" element={<Navigate to="/laporan" replace />} />
          <Route path="kinerja-manajemen/:tab" element={<Navigate to="/laporan" replace />} />

          {/* Module: E-Office */}
          <Route path="e-office" element={
            canViewEOffice ? <EOffice /> : <Navigate to="/dashboard" />
          } />
          <Route path="e-office/:tab" element={
            canViewEOffice ? <EOffice /> : <Navigate to="/dashboard" />
          } />

          {/* Module: Kantor AI */}
          <Route path="kantor-ai" element={
            <AiOfficeRoute>
              <AiOfficePage />
            </AiOfficeRoute>
          } />

          {/* Module: Management CCTV */}
          <Route path="cctv" element={
            <CctvRoute>
              <CctvManagement />
            </CctvRoute>
          } />


          <Route path="*" element={<div className="p-8 text-center text-slate-500">Feature Under Development</div>} />
        </Route>
      </Routes>
      <DevRoleSwitcher />
    </BrowserRouter>
  );
}
export default App;

