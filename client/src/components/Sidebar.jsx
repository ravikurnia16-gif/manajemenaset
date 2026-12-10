import { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LayoutDashboard, Box, Boxes, ShoppingCart, ArrowLeftRight, Trash2, FileCheck, FileText, Database, Settings, LogOut, Calendar, ChevronDown, ChevronRight, Truck, Warehouse, Users, UserCog, Plus, MapPin, Home, Zap, Trophy, TrendingUp, Target, MessageSquare, FileSignature, Inbox, ClipboardCheck, Building2, ClipboardList, HardHat, Wrench, Cog, ShieldCheck, Shirt, Kanban, FileSpreadsheet, Cctv, Bot } from 'lucide-react';
import { cn } from '../lib/utils';
import api from '../lib/axios';

const Sidebar = ({ isOpen = true }) => {
    const location = useLocation();
    const navigate = useNavigate();

    // State for collapsible menus
    const [openMenus, setOpenMenus] = useState({
        assets: location.pathname.startsWith('/sikad-procurements') || location.pathname.startsWith('/spmb-procurements') || location.pathname.startsWith('/procurements'),
        construction: false,
        vehicles: false,
        warehouse: false,
        inventory: location.pathname.startsWith('/inventory'),
        seragam: location.pathname.startsWith('/gudang/seragam'),
        gudangSeragam: location.pathname.startsWith('/inventory') || location.pathname.startsWith('/gudang/seragam') || location.pathname.startsWith('/workshop-baru/board'),
        personnel: false,
        laporan: false,
        eoffice: false,
        workshopBaru: location.pathname.startsWith('/workshop-baru'),
        survey: false,
        security: false
    });

    const [settings, setSettings] = useState(null);
    useEffect(() => {
        api.get('/settings').then(res => setSettings(res.data)).catch(() => { });
    }, []);

    const toggleMenu = (menu) => {
        setOpenMenus(prev => ({ ...prev, [menu]: !prev[menu] }));
    };

    const isActive = (path) => location.pathname.startsWith(path);

    const handleLogout = () => {
        localStorage.removeItem('user');
        localStorage.removeItem('token');
        navigate('/login');
    };

    const navItemClass = (path) => cn(
        "flex items-center gap-3 p-2.5 rounded-lg transition-colors mb-1 text-sm font-medium",
        isActive(path) ? "bg-blue-600 text-white shadow-lg" : "text-slate-300 hover:bg-slate-800 hover:text-white"
    );

    const subNavItemClass = (path) => cn(
        "flex items-center gap-3 p-2 rounded-lg transition-colors mb-1 text-sm pl-4 border-l-2 ml-3",
        isActive(path) ? "border-blue-500 text-blue-400 bg-slate-800/50" : "border-slate-700 text-slate-400 hover:text-slate-200 hover:border-slate-500"
    );

    let user = {};
    try {
        user = JSON.parse(localStorage.getItem('user')) || {};
    } catch (e) {
        console.error("Failed to parse user from localStorage", e);
    }

    const [unitWorkshopOrderCount, setUnitWorkshopOrderCount] = useState(0);
    useEffect(() => {
        if (user?.id) {
            api.get('/workshop/orders')
                .then(res => {
                    if (Array.isArray(res.data)) {
                        setUnitWorkshopOrderCount(res.data.length);
                    }
                })
                .catch(() => { });
        }
    }, [user?.id, user?.unitId]);

    const isAdmin = ['SUPER_ADMIN', 'BIDANG_IT', 'ADMIN_ASET', 'KEPALA_BIDANG', 'ADMIN_UNIT', 'KABID_SARPRAS', 'AUDITOR'].includes(user?.role);
    const isGlobalAdmin = ['SUPER_ADMIN', 'BIDANG_IT', 'ADMIN_ASET', 'KABID_SARPRAS', 'AUDITOR'].includes(user?.role);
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
    const pos = (user?.position || '').toLowerCase();
    const isOnlyKabidSaranaPosition = pos.includes('kepala bidang sarana');

    const [hasCctvAccess, setHasCctvAccess] = useState(
        () => isOnlyKabidSaranaPosition || Boolean(user?.hasCctvAccess)
    );

    useEffect(() => {
        if (isOnlyKabidSaranaPosition || !user?.id) {
            return;
        }

        let isMounted = true;
        const checkCctvAccess = async () => {
            try {
                const res = await api.get('/cctv/my-access');
                if (isMounted && res.data) {
                    setHasCctvAccess(Boolean(res.data.hasAccess));
                }
            } catch {
                // Abaikan error sementara saat pengecekan akses CCTV
            }
        };

        checkCctvAccess();
        window.addEventListener('cctvAccessChanged', checkCctvAccess);
        return () => {
            isMounted = false;
            window.removeEventListener('cctvAccessChanged', checkCctvAccess);
        };
    }, [user?.id, user?.position, isOnlyKabidSaranaPosition]);
    const role = user?.role || '';
    const canAccessKinerjaManajemen = isOnlyKabidSaranaPosition || 
                                     role === 'ADMIN_ASET' || 
                                     pos.includes('admin aset') || 
                                     pos.includes('manajemen aset') ||
                                     role === 'KABID_SARPRAS' || 
                                     role === 'SUPER_ADMIN';
    const isStaffSarpras = isGlobalAdmin || sarprasKeywords.some(kw => pos.includes(kw));
    const canAccessSikadProcurement =
        ['SUPER_ADMIN', 'KABID_SARPRAS', 'ADMIN_ASET', 'BIDANG_IT'].includes(role) ||
        pos.includes('kepala bidang sarana') ||
        pos.includes('kabid sarpras') ||
        pos.includes('admin aset') ||
        pos.includes('manajemen aset') ||
        pos.includes('sarpras');

    const isWarehouseAdmin = ['SUPER_ADMIN', 'BIDANG_IT', 'ADMIN_ASET', 'KABID_SARPRAS', 'AUDITOR'].includes(user?.role);
    const isSuperAdmin = ['SUPER_ADMIN', 'KABID_SARPRAS'].includes(user?.role);

    const isKabidSarpras = ['KABID_SARPRAS', 'SUPER_ADMIN'].includes(role) || pos.includes('kepala bidang sarana') || pos.includes('kabid sarpras');
    const isWorkshopUnit21 = user?.unitId === 21 || (user?.unit?.name || '').toLowerCase().includes('workshop');

    const isAdminAset = ['ADMIN_ASET', 'BIDANG_IT', 'SUPER_ADMIN'].includes(role) || pos.includes('admin aset') || isStaffSarpras;
    const isAdminAsetOrSuper = ['SUPER_ADMIN', 'ADMIN_ASET', 'KABID_SARPRAS', 'BIDANG_IT'].includes(role) || isWarehouseAdmin || isStaffSarpras;
    const canAccessWorkshopBaru = isKabidSarpras || isAdminAset || isWorkshopUnit21;
    const isRegularUnitUser = !['SUPER_ADMIN', 'ADMIN_ASET'].includes(role) && !isWorkshopUnit21 && !isKabidSarpras;
    const isWorkshopAdmin = isSuperAdmin || isAdminAset || isKabidSarpras || isWorkshopUnit21 || role === 'AUDITOR';
    const isVehicleAdmin = ['SUPER_ADMIN', 'ADMIN_ASET', 'KABID_SARPRAS', 'AUDITOR', 'BIDANG_IT'].includes(role) || isKabidSarpras || isStaffSarpras;
    const isKabidSarprasPosition = role === 'KABID_SARPRAS' || pos.includes('kepala bidang sarana') || pos.includes('kabid sarpras');
    const isAdminAsetRole = role === 'ADMIN_ASET' || pos.includes('admin aset');
    const canViewLaporan = isKabidSarprasPosition || isAdminAsetRole;

    const isPembangunanFull = ['SUPER_ADMIN', 'ADMIN_ASET', 'KEPALA_BIDANG', 'KABID_SARPRAS', 'ADMIN_PBG'].includes(role) || pos.includes('kepala bidang pembangunan') || pos.includes('staff pembangunan');

    // Laporan Role Checks
    const isStaffGudang = isKabidSarpras || pos.includes('gudang dan logistik');
    const isStaffAset = isKabidSarpras || pos.includes('aset');
    const canViewLaporanTeknisi = isKabidSarpras || pos.includes('teknisi');
    const isStaffKendaraan = pos.includes('kendaraan');
    const canViewLaporanKendaraan = isKabidSarpras || pos.includes('kendaraan');
    const canViewLaporanKeuangan = isKabidSarpras || pos.includes('keuangan dan administrasi');
    const canViewLaporanAset = isKabidSarpras || pos.includes('aset');

    // Security menu hidden based on user request
    const isSecurityAdmin = false; // isKabidSarpras || (user?.unit?.name || '').toLowerCase().includes('keamanan');

    const canViewEOffice = role === 'ADMIN_ASET' || pos.includes('kepala bidang sarana');
    const canAccessAiOffice = isOnlyKabidSaranaPosition;

    const [aiOfficePendingCount, setAiOfficePendingCount] = useState(0);
    useEffect(() => {
        if (!canAccessAiOffice || !user?.id) return;
        let isMounted = true;
        const loadAiCount = () => {
            api.get('/ai-office/dashboard')
                .then(res => {
                    if (isMounted && res.data?.counts) {
                        const c = res.data.counts;
                        setAiOfficePendingCount(c.draftReady || 0);
                    }
                })
                .catch(() => { });
        };
        loadAiCount();
        window.addEventListener('aiOfficeChanged', loadAiCount);
        return () => {
            isMounted = false;
            window.removeEventListener('aiOfficeChanged', loadAiCount);
        };
    }, [canAccessAiOffice, user?.id]);

    const renderCollapsible = (key, icon, label, children) => (
        <div className="mb-2">
            <button
                onClick={() => toggleMenu(key)}
                className={cn(
                    "flex items-center justify-between w-full p-2.5 rounded-lg mb-1 transition-colors",
                    openMenus[key] ? "bg-slate-800 text-white" : "text-slate-300 hover:bg-slate-800 hover:text-white",
                    !isOpen && "justify-center px-2"
                )}
                title={!isOpen ? label : ""}
            >
                <div className={cn("flex items-center gap-3 font-semibold", !isOpen && "justify-center w-full")}>
                    {icon}
                    <span className={cn("transition-all duration-300", !isOpen ? "w-0 overflow-hidden opacity-0" : "w-auto opacity-100")}>{label}</span>
                </div>
                {isOpen && (openMenus[key] ? <ChevronDown size={16} /> : <ChevronRight size={16} />)}
            </button>

            <div className={cn(
                "overflow-hidden transition-all duration-300 ease-in-out",
                (openMenus[key] && isOpen) ? "max-h-[500px] opacity-100 mt-1" : "max-h-0 opacity-0"
            )}>
                <div className="flex flex-col space-y-0.5">
                    {children}
                </div>
            </div>
        </div>
    );

    return (
        <div className={cn(
            "bg-slate-900 text-white h-screen max-h-screen flex flex-col shadow-xl z-20 flex-shrink-0 transition-all duration-300 ease-in-out border-r border-slate-800 overflow-hidden select-none",
            isOpen ? "w-64" : "w-0 overflow-hidden border-none"
        )}>
            <div className={cn(
                "border-b border-slate-800 bg-slate-900 shrink-0 z-10 flex items-center transition-all duration-300 overflow-hidden whitespace-nowrap",
                isOpen ? "p-5 justify-start h-auto opacity-100" : "p-0 h-0 opacity-0"
            )}>
                <div className="flex items-center gap-3">
                    <img src={settings?.orgLogo || "/Sarpras.jpeg"} className="w-10 h-10 rounded-lg object-cover shadow-lg shadow-blue-500/20 shrink-0" alt="Logo" />
                    <div className="flex flex-col justify-center">
                        <span className={cn(
                            "text-xl font-bold bg-gradient-to-r from-blue-400 to-cyan-400 bg-clip-text text-transparent transition-all duration-300",
                            !isOpen ? "w-0 overflow-hidden opacity-0" : "w-auto opacity-100"
                        )}>{settings?.orgName || "SARPRAS DEI"}</span>
                        <div className={cn(
                            "text-[9px] text-slate-500 tracking-[0.15em] uppercase font-bold transition-all duration-300 whitespace-nowrap overflow-hidden",
                            !isOpen ? "w-0 opacity-0" : "w-auto opacity-100"
                        )}>Sistem Manajemen SarPras</div>
                    </div>
                </div>
            </div>

            <nav className={cn(
                "flex-1 min-h-0 overflow-y-auto overscroll-contain sidebar-scrollbar space-y-4 transition-all duration-300",
                isOpen ? "p-3" : "p-0 overflow-hidden"
            )}>
                {/* 1. Manajemen Aset */}
                {renderCollapsible('assets', <Box size={18} />, 'Manajemen Aset', (
                    <>
                        <Link to="/dashboard" className={subNavItemClass('/dashboard')}>
                            <LayoutDashboard size={16} /> Dashboard
                        </Link>
                        <Link to="/aset" className={subNavItemClass('/aset')}>
                            <Box size={16} /> Data Aset
                        </Link>
                        <Link to="/aset/katalog-standar" className={subNavItemClass('/aset/katalog-standar')}>
                            <FileText size={16} /> Katalog Standar Aset
                        </Link>
                        <Link to="/aset/audit" className={subNavItemClass('/aset/audit')}>
                            <ClipboardCheck size={16} /> Audit Aset
                        </Link>
                        {isAdmin && (
                            <Link to="/procurements" className={subNavItemClass('/procurements')}>
                                <ShoppingCart size={16} /> Pengadaan
                            </Link>
                        )}
                        {canAccessSikadProcurement && (
                            <Link to="/sikad-procurements" className={subNavItemClass('/sikad-procurements')}>
                                <Inbox size={16} className="text-indigo-400" /> Pengadaan (SIKAD)
                            </Link>
                        )}
                        {['SUPER_ADMIN', 'ADMIN_ASET', 'BIDANG_IT'].includes(role) && (
                            <Link to="/spmb-procurements" className={subNavItemClass('/spmb-procurements')}>
                                <Target size={16} className="text-blue-400" /> Pengadaan SPMB (KPI)
                            </Link>
                        )}
                        {isAdmin && (
                            <Link to="/vendors" className={subNavItemClass('/vendors')}>
                                <Users size={16} /> Data Vendor
                            </Link>
                        )}

                        <Link to="/pemeliharaan" className={subNavItemClass('/pemeliharaan')}>
                            <FileCheck size={16} /> Pemeliharaan
                        </Link>

                        {isAdmin && (
                            <>
                                <Link to="/mutasi" className={subNavItemClass('/mutasi')}>
                                    <ArrowLeftRight size={16} /> Mutasi
                                </Link>
                                <Link to="/penghapusan" className={subNavItemClass('/penghapusan')}>
                                    <Trash2 size={16} /> Penghapusan
                                </Link>
                            </>
                        )}
                        <Link to="/peminjaman" className={subNavItemClass('/peminjaman')}>
                            <ArrowLeftRight size={16} /> Peminjaman Aset
                        </Link>
                        <Link to="/rumah-dinas" className={subNavItemClass('/rumah-dinas')}>
                            <Home size={16} /> Rumah Dinas
                        </Link>
                    </>
                ))}



                {/* Manajemen Workshop Baru (Unit 21) */}
                {canAccessWorkshopBaru && renderCollapsible('workshopBaru', <HardHat size={18} className="text-amber-400" />, 'Manajemen Workshop Baru (Unit 21)', (
                    <>
                        <Link to="/workshop-baru/dashboard" className={subNavItemClass('/workshop-baru/dashboard')}>
                            <LayoutDashboard size={16} /> Dashboard Unit 21
                        </Link>
                        <Link to="/workshop-baru/board" className={subNavItemClass('/workshop-baru/board')}>
                            <Kanban size={16} /> Papan & List Pekerjaan
                        </Link>
                        <Link to="/workshop-baru/catalog" className={subNavItemClass('/workshop-baru/catalog')}>
                            <Boxes size={16} /> Katalog Workshop
                        </Link>
                        <Link to="/workshop-baru/settings" className={subNavItemClass('/workshop-baru/settings')}>
                            <Settings size={16} /> Pengaturan Workshop
                        </Link>
                    </>
                ))}

                {/* 3. Manajemen Kendaraan - Category visible to all, but items filtered */}
                {renderCollapsible('vehicles', <Truck size={18} />, 'Manajemen Kendaraan', (
                    <>
                        {isVehicleAdmin && (
                            <Link to="/kendaraan/dashboard" className={subNavItemClass('/kendaraan/dashboard')}>
                                <LayoutDashboard size={16} /> Dashboard
                            </Link>
                        )}
                        {(isVehicleAdmin || user?.role === 'USER') && (
                            <Link to="/kendaraan/data" className={subNavItemClass('/kendaraan/data')}>
                                <Truck size={16} /> Data Kendaraan
                            </Link>
                        )}
                        <Link to="/kendaraan/peminjaman" className={subNavItemClass('/kendaraan/peminjaman')}>
                            <Calendar size={16} /> Peminjaman
                        </Link>
                        <Link to="/kendaraan/booking-bus" className={subNavItemClass('/kendaraan/booking-bus')}>
                            <Calendar size={16} /> Booking Jadwal Bus
                        </Link>
                        {(isVehicleAdmin || user?.role === 'USER') && (
                            <Link to="/kendaraan/pemeliharaan" className={subNavItemClass('/kendaraan/pemeliharaan')}>
                                <Settings size={16} /> Pemeliharaan
                            </Link>
                        )}
                    </>
                ))}

                {/* 3. Manajemen Pergudangan Baru (Inventory) - Khusus Admin */}
                {isAdminAsetOrSuper && renderCollapsible('inventory', <Warehouse size={18} />, 'Manajemen Gudang', (
                    <>
                        <Link to="/inventory/dashboard" className={subNavItemClass('/inventory/dashboard')}>
                            <LayoutDashboard size={16} /> Dashboard
                        </Link>
                        {isWarehouseAdmin && (
                            <>
                                <Link to="/inventory/master" className={subNavItemClass('/inventory/master')}>
                                    <Database size={16} /> Master Data
                                </Link>
                                <Link to="/inventory/stok" className={isActive('/inventory/stok') || isActive('/inventory/transaksi') ? subNavItemClass('/inventory/stok') : subNavItemClass('/inventory/stok')}>
                                    <Box size={16} /> Stok & Transaksi
                                </Link>
                                <Link to="/inventory/vendor" className={subNavItemClass('/inventory/vendor')}>
                                    <Users size={16} /> Vendor & Produksi
                                </Link>
                            </>
                        )}
                        {(isAdmin || user?.role === 'USER') && (
                            <Link to="/inventory/pesanan" className={subNavItemClass('/inventory/pesanan')}>
                                <ShoppingCart size={16} /> Pesanan Barang
                            </Link>
                        )}
                    </>
                ))}

                {/* 4. Manajemen Seragam - Khusus Admin */}
                {isAdminAsetOrSuper && renderCollapsible('seragam', <Shirt size={18} />, 'Manajemen Seragam', (
                    <>
                        <Link to="/gudang/seragam/dashboard" className={subNavItemClass('/gudang/seragam/dashboard')}>
                            <LayoutDashboard size={16} /> Dashboard
                        </Link>
                        <Link to="/gudang/seragam/master" className={subNavItemClass('/gudang/seragam/master')}>
                            <Database size={16} /> Data Induk
                        </Link>
                        <Link to="/gudang/seragam/stok" className={subNavItemClass('/gudang/seragam/stok')}>
                            <Boxes size={16} /> Stok & Inventori
                        </Link>
                        <Link to="/gudang/seragam/penjualan" className={subNavItemClass('/gudang/seragam/penjualan')}>
                            <ShoppingCart size={16} /> Pesanan Seragam
                        </Link>
                        <Link to="/gudang/seragam/vendor" className={subNavItemClass('/gudang/seragam/vendor')}>
                            <Users size={16} /> Vendor & Produksi
                        </Link>
                        <Link to="/gudang/seragam/keuangan" className={subNavItemClass('/gudang/seragam/keuangan')}>
                            <FileSignature size={16} /> Laporan Keuangan
                        </Link>
                    </>
                ))}

                {/* Menu Terpadu untuk User Non-Admin (Unit Kerja): Layanan Pesanan Unit */}
                {!isAdminAsetOrSuper && renderCollapsible('gudangSeragam', <ShoppingCart size={18} />, 'Layanan Pesanan Unit', (
                    <>
                        <Link to="/inventory/pesanan" className={subNavItemClass('/inventory/pesanan')}>
                            <Box size={16} /> Pesanan Logistik
                        </Link>
                        <Link to="/gudang/seragam/penjualan" className={subNavItemClass('/gudang/seragam/penjualan')}>
                            <Shirt size={16} /> Pesanan Seragam
                        </Link>
                        {isRegularUnitUser && (
                            <Link to="/workshop-baru/board" className={subNavItemClass('/workshop-baru/board')}>
                                <HardHat size={16} className="text-amber-400" />
                                <span className="flex-1">Pesanan Workshop</span>
                                {unitWorkshopOrderCount > 0 && (
                                    <span className="px-1.5 py-0.2 text-[10px] font-bold bg-amber-500/20 text-amber-300 rounded-full border border-amber-500/30">
                                        {unitWorkshopOrderCount}
                                    </span>
                                )}
                            </Link>
                        )}
                    </>
                ))}





                {/* 4. Menu Terpadu: Laporan & Kinerja Sarpras */}
                {canViewLaporan && (
                    <Link to="/laporan" className={navItemClass('/laporan')}>
                        <Target size={18} />
                        <span className={cn("transition-all duration-300", !isOpen ? "w-0 overflow-hidden opacity-0" : "w-auto opacity-100")}>
                            {isKabidSarprasPosition ? 'Laporan & Kinerja Terpadu' : 'Laporan & Kinerja Staf'}
                        </span>
                    </Link>
                )}



                {/* 5. E-Office (Document Management) */}
                {canViewEOffice && (
                    <Link to="/e-office" className={navItemClass('/e-office')}>
                        <FileSignature size={18} /> E-Office
                    </Link>
                )}

                {/* 5b. Kantor AI (Staf Virtual Bidang Sarana) */}
                {canAccessAiOffice && (
                    <Link to="/kantor-ai" className={navItemClass('/kantor-ai')}>
                        <Bot size={18} className="shrink-0 text-cyan-400" />
                        <span className={cn("flex-1 transition-all duration-300", !isOpen ? "w-0 overflow-hidden opacity-0" : "w-auto opacity-100")}>
                            Kantor AI
                        </span>
                        {isOpen && aiOfficePendingCount > 0 && (
                            <span className="px-1.5 py-0.5 text-[10px] font-bold bg-cyan-500/20 text-cyan-300 rounded-full border border-cyan-500/30">
                                {aiOfficePendingCount}
                            </span>
                        )}
                    </Link>
                )}

                {/* 6. Management CCTV - Awalnya khusus position Kepala Bidang Sarana, baru muncul ke user lain setelah diberi akses */}
                {(isOnlyKabidSaranaPosition || hasCctvAccess) && (
                    <Link to="/cctv" className={navItemClass('/cctv')}>
                        <Cctv size={18} className="shrink-0" />
                        <span className={cn("transition-all duration-300", !isOpen ? "w-0 overflow-hidden opacity-0" : "w-auto opacity-100")}>
                            Management CCTV
                        </span>
                    </Link>
                )}

                {/* 6. Manajemen Security */}
                {isSecurityAdmin && renderCollapsible('security', <ShieldCheck size={18} />, 'Manajemen Security', (
                    <>
                        <Link to="/security/dashboard" className={subNavItemClass('/security/dashboard')}>
                            <LayoutDashboard size={16} /> Dashboard
                        </Link>
                        <Link to="/security/jadwal" className={subNavItemClass('/security/jadwal')}>
                            <Calendar size={16} /> Jadwal Piket
                        </Link>
                        <Link to="/security/pos" className={subNavItemClass('/security/pos')}>
                            <MapPin size={16} /> Data Pos
                        </Link>
                        <Link to="/security/anggota" className={subNavItemClass('/security/anggota')}>
                            <Users size={16} /> Data Anggota
                        </Link>
                    </>
                ))}

                {/* System & Settings */}
                <div className="pt-4 mt-2 border-t border-slate-800">
                    <div className="px-3 text-[10px] uppercase text-slate-500 mb-2 font-bold tracking-wider">System</div>
                    {isOnlyKabidSaranaPosition && (
                        <Link to="/laporan-aset-keuangan" className={navItemClass('/laporan-aset-keuangan')}>
                            <FileSpreadsheet size={18} /> Laporan Mingguan Kepala Bidang Sarana
                        </Link>
                    )}
                    {isAdmin && (
                        <Link to="/master" className={navItemClass('/master')}><Database size={18} /> Master Data</Link>
                    )}
                    <Link to="/settings" className={navItemClass('/settings')}><Settings size={18} /> Pengaturan</Link>

                    {settings?.surveyEnabled && (
                        renderCollapsible('survey', <MessageSquare size={18} />, 'Survey Kepuasan', (
                            <>
                                <Link to="/public/survey" target="_blank" className={subNavItemClass('/public/survey')}>
                                    <MessageSquare size={16} /> Isi Survey (Public)
                                </Link>
                                {isGlobalAdmin && (
                                    <>
                                        <Link to="/survey/results" className={subNavItemClass('/survey/results')}>
                                            <TrendingUp size={16} /> Hasil Survey
                                        </Link>
                                        <Link to="/survey/manage" className={subNavItemClass('/survey/manage')}>
                                            <FileText size={16} /> Rancang Survey
                                        </Link>
                                    </>
                                )}
                            </>
                        ))
                    )}
                </div>
            </nav>

            <div className={cn(
                "border-t border-slate-800 bg-slate-900/95 shrink-0 transition-all duration-300 overflow-hidden whitespace-nowrap pb-24 sm:pb-3",
                isOpen ? "px-4 pt-3 pb-24 sm:pb-3 sm:px-4 opacity-100" : "p-0 h-0 opacity-0"
            )}>
                <button
                    onClick={handleLogout}
                    className={cn(
                        "flex items-center gap-3 p-2.5 w-full rounded-lg text-red-400 hover:bg-slate-800 hover:text-red-300 transition-colors text-sm font-medium cursor-pointer",
                        !isOpen && "justify-center"
                    )}
                    title={!isOpen ? "Logout" : ""}
                >
                    <LogOut size={18} />
                    <span className={cn("transition-all duration-300", !isOpen ? "w-0 overflow-hidden opacity-0" : "w-auto opacity-100")}>Logout</span>
                </button>
                <div className="mt-2 pt-2 border-t border-slate-800/80 text-center text-[10px] text-slate-500 font-medium leading-relaxed whitespace-normal">
                    &copy; Kepala Bidang Sarana 2025/2027
                </div>
            </div>
        </div>
    );
};

export default Sidebar;
