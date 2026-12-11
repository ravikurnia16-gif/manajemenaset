import { useState, useRef, useEffect } from 'react';
import { Download, Upload, Plus, Search, Filter, Edit, Trash2, Building2, MapPin, Printer, QrCode, CheckCircle, XCircle, AlertCircle, ArrowLeftRight, Store, Tag, Snowflake, Fan, Laptop, Monitor, Table2, User, Projector, Droplets, LayoutGrid, Sparkles, ClipboardCheck } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { LabelPrint, BatchLabelPrint } from '../components/LabelPrint';
import KIRPrint from '../components/KIRPrint';
import RoomValidationView from '../components/RoomValidationView';
import { useReactToPrint } from 'react-to-print';
import api from '../lib/axios';

const AssetList = ({ validationMode = false }) => {
    const navigate = useNavigate();
    const [units, setUnits] = useState([]);
    const [rooms, setRooms] = useState([]);
    const [settings, setSettings] = useState(null);

    // Action Modal State
    const [actionModal, setActionModal] = useState({ isOpen: false, type: null }); // type: 'export' | 'print'
    const [targetUnitId, setTargetUnitId] = useState('');
    const [printRange, setPrintRange] = useState({ start: '', end: '' });

    const [assets, setAssets] = useState([]);
    const [loading, setLoading] = useState(true);
    const [isPreparingPrint, setIsPreparingPrint] = useState(false);
    const [isPreparingKIR, setIsPreparingKIR] = useState(false);
    const [printLayout, setPrintLayout] = useState('2x4'); // Default 8 labels per page
    const [customConfig, setCustomConfig] = useState({ columns: 3, width: 60, height: 40 });
    const [paperSize, setPaperSize] = useState('A4');

    const storageKey = validationMode ? 'asset_validation_filters' : 'asset_list_filters';
    const savedFilters = (() => {
        try {
            const saved = sessionStorage.getItem(storageKey);
            return saved ? JSON.parse(saved) : null;
        } catch (e) {
            return null;
        }
    })();

    // Filter Logic
    const [searchTerm, setSearchTerm] = useState(savedFilters?.searchTerm || '');
    const [debouncedSearch, setDebouncedSearch] = useState(savedFilters?.searchTerm || '');
    const [isSemanticSearch, setIsSemanticSearch] = useState(savedFilters?.isSemanticSearch || false);
    const [selectedCondition, setSelectedCondition] = useState(savedFilters?.selectedCondition || '');
    const [selectedIds, setSelectedIds] = useState([]);
    const kirRef = useRef();
    const [assetsForKIR, setAssetsForKIR] = useState([]);
    const [summary, setSummary] = useState({ total: 0, categories: [], keywordCounts: [] });
    const [summaryLoading, setSummaryLoading] = useState(true);
    const [selectedCategory, setSelectedCategory] = useState(savedFilters?.selectedCategory || '');
    const [masterCategories, setMasterCategories] = useState([]);

    // Validation Feature State
    const [validationFilter, setValidationFilter] = useState(
        savedFilters?.validationFilter || (validationMode ? 'UNVERIFIED' : 'ALL')
    ); // ALL, UNVERIFIED, VALIDATED, NEEDS_UPDATE
    const [validationModal, setValidationModal] = useState({
        isOpen: false,
        assetIds: [],
        currentStatus: 'VALIDATED', // Default action to Validated
        note: ''
    });
    const [disposalModal, setDisposalModal] = useState({
        isOpen: false,
        asset: null,
        reason: '',
        method: 'DIMUSNAHKAN',
        notes: '',
        disposalDate: new Date().toISOString().split('T')[0]
    });

    const [currentUser] = useState(JSON.parse(localStorage.getItem('user')) || {});
    const isGlobalAdmin = ['SUPER_ADMIN', 'BIDANG_IT', 'ADMIN_ASET'].includes(currentUser.role);
    const canProposeDisposal = isGlobalAdmin || currentUser.role === 'KEPALA_BIDANG' || currentUser.role === 'ADMIN_UNIT';

    const [searchParams] = useSearchParams();
    const queryUnitId = searchParams.get('unitId');

    const [selectedUnit, setSelectedUnit] = useState(
        isGlobalAdmin 
            ? (queryUnitId || (savedFilters?.selectedUnit !== undefined ? savedFilters.selectedUnit : '')) 
            : (currentUser.unitId?.toString() || '')
    );
    const [selectedRoom, setSelectedRoom] = useState(savedFilters?.selectedRoom || '');
    const canUseAssetValidation = ['SUPER_ADMIN', 'ADMIN_ASET'].includes(currentUser.role);
    const [viewMode, setViewMode] = useState(validationMode && canUseAssetValidation ? 'ROOM_VALIDATION' : 'TABLE'); // 'TABLE' | 'ROOM_VALIDATION'
    const [roomValRoomId, setRoomValRoomId] = useState(savedFilters?.selectedRoom || '');
    const [roomValDirty, setRoomValDirty] = useState(false);
    const isReadOnlyUser = currentUser.role === 'USER';

    useEffect(() => {
        if (queryUnitId && isGlobalAdmin) {
            setSelectedUnit(queryUnitId);
        }
    }, [queryUnitId, isGlobalAdmin]);

    // Pagination State
    const [currentPage, setCurrentPage] = useState(savedFilters?.currentPage || 1);
    const [itemsPerPage, setItemsPerPage] = useState(savedFilters?.itemsPerPage || 10);

    const [totalItems, setTotalItems] = useState(0);

    // Save active filters & pagination to sessionStorage so actions & navigations don't wipe them out
    useEffect(() => {
        try {
            sessionStorage.setItem(storageKey, JSON.stringify({
                searchTerm,
                isSemanticSearch,
                selectedUnit,
                selectedRoom,
                selectedCategory,
                selectedCondition,
                validationFilter,
                currentPage,
                itemsPerPage
            }));
        } catch (e) {
            console.error('Failed to save filters to sessionStorage:', e);
        }
    }, [storageKey, searchTerm, isSemanticSearch, selectedUnit, selectedRoom, selectedCategory, selectedCondition, validationFilter, currentPage, itemsPerPage]);

    const handleResetFilters = () => {
        setSearchTerm('');
        setDebouncedSearch('');
        setIsSemanticSearch(false);
        setSelectedCondition('');
        setSelectedCategory('');
        setSelectedRoom('');
        setValidationFilter(validationMode ? 'UNVERIFIED' : 'ALL');
        if (isGlobalAdmin) {
            setSelectedUnit('');
        } else {
            setSelectedUnit(currentUser.unitId?.toString() || '');
        }
        setCurrentPage(1);
        try {
            sessionStorage.removeItem(storageKey);
        } catch (e) {
            console.error('Failed to remove filters from sessionStorage:', e);
        }
    };

    const handlePrintKIR = useReactToPrint({
        contentRef: kirRef,
        documentTitle: `KIR_${rooms.find(r => r.id.toString() === selectedRoom.toString())?.name || 'Ruangan'}_${new Date().toISOString().split('T')[0]}`,
        onAfterPrint: () => {
            setIsPreparingKIR(false);
        }
    });

    const prepareKIR = async () => {
        if (!selectedRoom) return alert("Pilih ruangan terlebih dahulu");
        try {
            setIsPreparingKIR(true);
            const resp = await api.get('/assets', {
                params: {
                    roomId: selectedRoom,
                    limit: 1000
                }
            });
            const allAssets = resp.data.data || resp.data;
            setAssetsForKIR(Array.isArray(allAssets) ? allAssets : []);
            setTimeout(() => handlePrintKIR(), 300);
        } catch (error) {
            console.error("Failed to prepare KIR:", error);
            alert("Gagal menyiapkan data KIR");
            setIsPreparingKIR(false);
        }
    };

    // Fetch Data from Backend
    const fetchSummary = async () => {
        try {
            setSummaryLoading(true);
            const params = {
                unitId: selectedUnit || undefined,
                roomId: selectedRoom || undefined
            };
            const response = await api.get('/assets/summary', { params });
            setSummary(response.data);
        } catch (error) {
            console.error('Fetch Summary Error:', error);
        } finally {
            setSummaryLoading(false);
        }
    };

    const fetchData = async (targetPage = currentPage) => {
        try {
            setLoading(true);

            // Build Query Params
            const params = {
                page: targetPage,
                limit: itemsPerPage,
                search: debouncedSearch,
                semanticSearch: isSemanticSearch,
                validationStatus: validationFilter,
                unitId: selectedUnit,
                roomId: selectedRoom === 'NO_ROOM' ? '' : selectedRoom,
                condition: selectedCondition,
                categoryId: selectedCategory
            };

            const [respAssets, respUnits, respRooms, respSettings, respCats] = await Promise.all([
                api.get('/assets', { params }).catch(err => { throw new Error(`Data Aset: ${err.message}`); }),
                api.get('/master/units').catch(err => { throw new Error(`Data Unit: ${err.message}`); }),
                api.get('/master/rooms').catch(err => { throw new Error(`Data Ruangan: ${err.message}`); }),
                api.get('/settings').catch(err => { console.warn("Failed to fetch settings"); return { data: null }; }),
                api.get('/master/categories').catch(err => { console.warn("Failed to fetch categories"); return { data: [] }; })
            ]);

            // Handle new response structure (data + pagination)
            if (respAssets.data && respAssets.data.pagination) {
                setAssets(Array.isArray(respAssets.data.data) ? respAssets.data.data : []);
                setTotalItems(respAssets.data.pagination.total || 0);
            } else {
                setAssets(Array.isArray(respAssets.data) ? respAssets.data : []);
                setTotalItems(Array.isArray(respAssets.data) ? respAssets.data.length : 0);
            }

            setUnits(respUnits.data);
            setRooms(respRooms.data);
            setMasterCategories(respCats.data || []);
            if (respSettings && respSettings.data) setSettings(respSettings.data);
            
            // Also fetch summary when basic filters change
            fetchSummary();
        } catch (error) {
            console.error('Fetch error:', error);
            if (!error.message.includes('401') && !error.message.includes('403')) {
                console.warn('Gagal mengambil data dari server. Error: ' + error.message);
            }
        } finally {
            setLoading(false);
        }
    };

    // Debounce Search input
    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(searchTerm);
        }, 500);
        return () => clearTimeout(timer);
    }, [searchTerm]);

    // Triggers for filters/pagination
    const isFirstRender = useRef(true);
    const prevFiltersRef = useRef({
        selectedUnit,
        selectedRoom,
        selectedCategory,
        selectedCondition,
        validationFilter,
        isSemanticSearch,
        debouncedSearch,
        itemsPerPage
    });

    useEffect(() => {
        if (isFirstRender.current) {
            isFirstRender.current = false;
            fetchData(currentPage);
            return;
        }

        const prev = prevFiltersRef.current;
        const filterChanged =
            prev.selectedUnit !== selectedUnit ||
            prev.selectedRoom !== selectedRoom ||
            prev.selectedCategory !== selectedCategory ||
            prev.selectedCondition !== selectedCondition ||
            prev.validationFilter !== validationFilter ||
            prev.isSemanticSearch !== isSemanticSearch ||
            prev.debouncedSearch !== debouncedSearch ||
            prev.itemsPerPage !== itemsPerPage;

        prevFiltersRef.current = {
            selectedUnit,
            selectedRoom,
            selectedCategory,
            selectedCondition,
            validationFilter,
            isSemanticSearch,
            debouncedSearch,
            itemsPerPage
        };

        if (filterChanged) {
            setCurrentPage(1);
            fetchData(1);
        } else {
            fetchData(currentPage);
        }

        if (!isGlobalAdmin && currentUser.unitId) {
            setSelectedUnit(currentUser.unitId.toString());
        }
    }, [currentPage, itemsPerPage, selectedUnit, selectedRoom, selectedCondition, validationFilter, selectedCategory, isSemanticSearch, debouncedSearch]);

    // Ref for Print
    const [printAsset, setPrintAsset] = useState(null);
    const [batchPrintAssets, setBatchPrintAssets] = useState([]);
    const printRef = useRef();
    const batchPrintRef = useRef();

    const handlePrintSingle = useReactToPrint({
        contentRef: printRef,
        onAfterPrint: () => {
            setPrintAsset(null);
            setIsPreparingPrint(false);
        },
    });

    const handleBatchPrint = useReactToPrint({
        contentRef: batchPrintRef,
        onAfterPrint: () => {
            setBatchPrintAssets([]);
            setIsPreparingPrint(false);
        },
    });

    const openPrintModal = (asset) => {
        setIsPreparingPrint(true);
        setPrintAsset(asset);
        setTimeout(() => handlePrintSingle(), 500);
    };

    // -- REMOVED CLIENT-SIDE FILTERING LOGIC --
    // The 'assets' state now holds the CURRENT PAGE data only.
    const filteredAssets = assets; // Alias for compatibility with render

    const getTargetData = async () => {
        if (targetUnitId === 'SELECTED') {
            return assets.filter(a => selectedIds.includes(a.id));
        }
        // For export/print purposes, we need to fetch ALL matching data, not just current page.
        // This is a simplified approach: fetch all with huge limit if needed, or handle specific export endpoint.
        // For now, let's just warn or try to fetch all.
        try {
            const params = {
                page: 1,
                limit: 10000, // Large limit for export
                search: searchTerm,
                validationStatus: validationFilter,
                unitId: targetUnitId === 'DATE_RANGE' ? '' : (targetUnitId || selectedUnit),
                roomId: selectedRoom,
                startDate: targetUnitId === 'DATE_RANGE' ? printRange.start : '',
                endDate: targetUnitId === 'DATE_RANGE' ? printRange.end : ''
            };
            const response = await api.get('/assets', { params });
            return response.data.data || response.data;
        } catch (e) {
            console.error("Failed to fetch target data for export", e);
            alert("Gagal mengambil data lengkap untuk export via API.");
            return [];
        }
    };

    const handleActionConfirmation = async () => {
        if (actionModal.type === 'export') {
            // Need to fetch data asynchronously now
            const data = await getTargetData();
            if (data.length === 0) { alert('Tidak ada data.'); return; }
            handleExport(data);
        } else if (actionModal.type === 'print') {
            const data = await getTargetData(); // Or just use selectedIds if available
            if (data.length === 0) { alert('Tidak ada data.'); return; }
            performBatchPrint(data);
        }
        setActionModal({ isOpen: false, type: null });
        // Reset specific unit if not needed anymore to avoid confusion
        if (targetUnitId === 'DATE_RANGE') {
            setTargetUnitId('');
            setPrintRange({ start: '', end: '' });
        }
    };

    const performBatchPrint = (data) => {
        setIsPreparingPrint(true);
        setBatchPrintAssets(data);
        setTimeout(() => {
            handleBatchPrint();
        }, 800); // Give enough time for rendering thousands of cards
    };

    const handleDelete = async (id) => {
        if (!window.confirm('Apakah Anda yakin ingin menghapus aset ini?')) return;
        try {
            await api.delete(`/assets/${id}`);
            alert('Aset berhasil dihapus');
            fetchData();
        } catch (error) {
            console.error('Delete error:', error);
            alert('Gagal menghapus aset: ' + (error.response?.data?.error || error.message));
        }
    };

    const openValidationModal = (ids = [], status = 'VALIDATED') => {
        const existingNote = ids.length === 1
            ? (assets.find((a) => a.id === ids[0])?.validationNote || '')
            : '';
        setValidationModal({
            isOpen: true,
            assetIds: ids,
            currentStatus: status,
            note: existingNote
        });
    };

    const handleValidationSubmit = async () => {
        try {
            setLoading(true);
            const { assetIds, currentStatus, note } = validationModal;

            // Check if single or bulk
            if (assetIds.length === 1) {
                await api.post(`/assets/${assetIds[0]}/validate`, { status: currentStatus, note });
            } else {
                await api.post(`/assets/validate/bulk`, { ids: assetIds, status: currentStatus, note });
            }

            alert('Validasi berhasil disimpan!');
            setValidationModal({ isOpen: false, assetIds: [], currentStatus: 'VALIDATED', note: '' });
            setSelectedIds([]); // Clear selection if any
            fetchData();
        } catch (error) {
            console.error('Validation error:', error);
            alert('Gagal menyimpan validasi: ' + (error.response?.data?.error || error.message));
        } finally {
            setLoading(false);
        }
    };

    const handleDisposalSubmit = async () => {
        try {
            setLoading(true);
            const { asset, assetIds, reason, method, notes, disposalDate } = disposalModal;

            const payload = {
                reason,
                method,
                notes,
                disposalDate
            };

            if (assetIds && assetIds.length > 0) {
                payload.assetIds = assetIds;
            } else if (asset) {
                payload.assetId = asset.id;
            }

            await api.post('/disposals', payload);

            alert(assetIds?.length > 1
                ? `${assetIds.length} Usulan penghapusan berhasil diajukan`
                : 'Usulan penghapusan berhasil diajukan dan sedang menunggu persetujuan');

            setDisposalModal({
                isOpen: false,
                asset: null,
                assetIds: [],
                reason: '',
                method: 'DIMUSNAHKAN',
                notes: '',
                disposalDate: new Date().toISOString().split('T')[0]
            });
            setSelectedIds([]); // Clear selection after bulk action
            fetchData();
        } catch (error) {
            console.error('Disposal error:', error);
            alert('Gagal memproses penghapusan: ' + (error.response?.data?.error || error.message));
        } finally {
            setLoading(false);
        }
    };

    // Pagination Logic (Server Side)
    const totalPages = Math.ceil(totalItems / itemsPerPage);
    const paginatedAssets = assets; // Assets are already paginated from server

    // Reset to page 1 logic is handled in useEffect now

    const availableRooms = selectedUnit
        ? rooms.filter(r => r.unitId === parseInt(selectedUnit))
        : rooms;

    const handleTemplateDownload = () => {
        const data = [
            [
                'Nama Aset',
                'Merek Aset',
                'Vendor Aset',
                'Kategori',
                'Unit Aset',
                'Ruangan Aset',
                'Kondisi Aset',
                'Sumber Dana Aset',
                'Status Perolehan',
                'Tanggal Transaksi Masuk (yyyy-mm-dd)',
                'Harga Perolehan',
                'Umur Ekonomis Aset(tahun)',
                'Bisa Dipinjam (ya/tidak)',
                'Biaya Pinjam',
                'PIC (Nama Manual)'
            ],
            [
                'Laptop Asus Vivobook 14',
                'Asus',
                'Toko Komputer Mandiri',
                'Elektronik',
                'KANTOR YAYASAN',
                'R. Tata Usaha',
                'Baik',
                'Yayasan',
                'Pembelian',
                '2026-01-15',
                7500000,
                5,
                'ya',
                50000,
                'Ahmad'
            ]
        ];
        const ws = XLSX.utils.aoa_to_sheet(data);
        const wscols = data[0].map(() => ({ wch: 25 }));
        ws['!cols'] = wscols;
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Template_Import");
        XLSX.writeFile(wb, "Template_Import_Aset.xlsx");
    };

    const handleImport = async (e) => {
        const file = e.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = async (event) => {
            const data = new Uint8Array(event.target.result);
            const workbook = XLSX.read(data, {
                type: 'array',
                cellDates: true
            });

            let jsonData = [];
            let sheetUsed = "";

            // Try to find the first sheet that actually has data
            for (const name of workbook.SheetNames) {
                const worksheet = workbook.Sheets[name];
                const temp = XLSX.utils.sheet_to_json(worksheet, { defval: "" });
                // Filter out empty rows / trailing blank lines from Excel
                const validRows = temp.filter(row => {
                    const hasAnyValue = Object.values(row).some(v => v !== null && v !== undefined && String(v).trim() !== '');
                    const hasAssetName = row['Nama Aset'] && String(row['Nama Aset']).trim() !== '';
                    return hasAnyValue && hasAssetName;
                });

                if (validRows.length > 0) {
                    jsonData = validRows;
                    sheetUsed = name;
                    break;
                }
            }

            if (jsonData.length === 0) {
                alert(`File Excel tidak berisi data aset yang dapat diimpor!\n\nPastikan kolom "Nama Aset" terisi dan file tidak kosong.`);
                return;
            }

            try {
                const response = await api.post('/assets/import', jsonData);
                alert(`Import Berhasil! \n${response.data.message}`);
                fetchData(); // Refresh list
            } catch (error) {
                console.error("Import error details:", error);
                const msg = error.response?.data?.error || error.message;
                alert("Gagal melakukan import data ke server:\n" + msg);
            } finally {
                // Reset file input so user can import the same/another file without refresh
                e.target.value = '';
            }
        };
        reader.readAsArrayBuffer(file);
    };

    const handleToggleSelect = (id) => {
        setSelectedIds(prev =>
            prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
        );
    };

    const handleSelectAll = (e) => {
        if (e.target.checked) {
            setSelectedIds(paginatedAssets.map(a => a.id));
        } else {
            setSelectedIds([]);
        }
    };

    const handleBulkDelete = async () => {
        if (!selectedIds.length) return;
        if (!window.confirm(`Hapus ${selectedIds.length} aset terpilih?`)) return;

        try {
            setLoading(true);
            await api.delete('/assets/bulk', { data: { ids: selectedIds } });
            alert('Aset terpilih berhasil dihapus');
            setSelectedIds([]);
            fetchData();
        } catch (error) {
            console.error('Bulk delete error:', error);
            alert('Gagal menghapus aset: ' + (error.response?.data?.error || error.message));
        } finally {
            setLoading(false);
        }
    };

    const handleExport = (dataSource = filteredAssets) => {
        const now = new Date();
        const exportData = dataSource.map((a, index) => {
            const purchaseDate = new Date(a.purchaseDate);
            const monthsElapsed = Math.max(0, (now.getFullYear() - purchaseDate.getFullYear()) * 12 + (now.getMonth() - purchaseDate.getMonth()));
            const totalMonths = (a.usefulLife || 5) * 12;
            const monthlyDepreciation = Math.round(a.price / totalMonths);
            const accumulatedDepreciation = Math.min(a.price, monthlyDepreciation * monthsElapsed);
            const bookValue = Math.max(0, a.price - accumulatedDepreciation);
            const daysElapsed = Math.max(0, Math.floor((now - purchaseDate) / (24 * 60 * 60 * 1000)));

            let nilaiKondisi = 0;
            if (a.condition === 'BAIK') nilaiKondisi = 1;
            else if (a.condition === 'RUSAK_RINGAN') nilaiKondisi = 0.5;
            else if (a.condition === 'RUSAK_BERAT') nilaiKondisi = 0.2;
            
            let persentaseKategori = 0.10;
            const kat = (a.category?.name || '').toLowerCase();
            if (kat.includes('elektronik')) persentaseKategori = 0.15;
            else if (kat.includes('kendaraan')) persentaseKategori = 0.20;
            
            const marketValue = Math.max(bookValue * nilaiKondisi, a.price * persentaseKategori);


            return {
                'No': index + 1,
                'Kode': a.code,
                'Nama': a.name,
                'Merek': a.brand || '-',
                'Vendor': a.vendorName || '-',
                'Tanggal Perolehan': a.purchaseDate ? new Date(a.purchaseDate).toLocaleDateString('id-ID') : '-',
                'Status Perolehan': 'Beli Baru',
                'Harga Perolehan': a.price,
                'PIC': a.picName || (a.pic?.name) || '-',
                'Kategori': a.category?.name || '-',
                'Sumber Dana': a.sourceOfFunds || 'Mandiri',
                'Kondisi': a.condition,
                'Nama Ruangan': a.room?.name || '-',
                'Lokasi': a.room?.building || '-',
                'Nama Unit/Bidang': a.unit?.name || '-',
                'Penjual/Penghibah': a.vendorName || '-',
                'Umur Ekonomis': a.usefulLife + ' Tahun',
                'Nilai Penyusutan per Bulan': monthlyDepreciation,
                'Jumlah Bulan Penyusutan': Math.min(monthsElapsed, totalMonths),
                'Jurnal Penyusutan (Bulanan)': `D: Beban Penyusutan / K: Akum. Penyusutan (${monthlyDepreciation})`,
                'Jumlah Nominal Penyusutan Terkini': accumulatedDepreciation,
                'Perkiraan Hari Penyusutan Terkini': daysElapsed,
                'Jumlah Hari Penyusutan Terkini': daysElapsed,
                'Nilai Buku': bookValue,
                'Nilai Pasar': Math.round(marketValue),
                'Status PHPP': '-',
                'No. Bukti PHPP': '-',
                'Nama Penerima/Pembeli': '-',
                'Unit Penerima/Pembeli': '-',
                'Harga Jual': 0,
                'Laba/Rugi Penjualan': 0
            };
        });

        const ws = XLSX.utils.json_to_sheet(exportData);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Data Aset & Penyusutan");
        XLSX.writeFile(wb, `Laporan_Aset_Unit_${targetUnitId || 'All'}_${new Date().toISOString().split('T')[0]}.xlsx`);
    };

    const iconMap = {
        'AC': Snowflake,
        'Kipas Angin': Fan,
        'Laptop': Laptop,
        'Komputer': Monitor,
        'Meja': Table2,
        'Kursi': User, 
        'Proyektor': Projector,
        'Dispenser': Droplets,
    };

    const SummaryCard = ({ icon: Icon, label, count, onClick, isActive }) => (
        <button
            onClick={onClick}
            className={`flex-shrink-0 flex items-center gap-3 px-4 py-3 rounded-2xl border transition-all ${
                isActive 
                ? 'bg-blue-600 border-blue-600 text-white shadow-lg shadow-blue-200' 
                : 'bg-white border-slate-100 text-slate-600 hover:border-blue-200 hover:bg-blue-50/30'
            }`}
        >
            <div className={`p-2 rounded-xl ${isActive ? 'bg-white/20' : 'bg-blue-50 text-blue-600'}`}>
                {Icon ? <Icon size={18} /> : <LayoutGrid size={18} />}
            </div>
            <div className="text-left">
                <p className={`text-[10px] font-bold uppercase tracking-wider ${isActive ? 'text-blue-100' : 'text-slate-400'}`}>
                    {label}
                </p>
                <p className="text-lg font-black leading-none">{count}</p>
            </div>
        </button>
    );

    return (
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            {/* Print Preparation Overlay */}
            {isPreparingPrint && (
                <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-white/80 backdrop-blur-md animate-in fade-in duration-300">
                    <div className="bg-white p-8 rounded-2xl shadow-2xl flex flex-col items-center text-center max-w-xs ring-1 ring-slate-100">
                        <div className="w-16 h-16 border-4 border-blue-100 border-t-blue-600 rounded-full animate-spin mb-6"></div>
                        <h3 className="text-xl font-bold text-slate-800 mb-2">Menyiapkan Dokumen</h3>
                        <p className="text-slate-500 text-sm leading-relaxed">
                            Sedang merender label QR...<br />
                            Mohon tunggu sebentar sampai dialog cetak muncul.
                        </p>
                    </div>
                </div>
            )}

            {/* KIR Print Preparation Overlay */}
            {isPreparingKIR && (
                <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-white/80 backdrop-blur-md animate-in fade-in duration-300">
                    <div className="bg-white p-8 rounded-2xl shadow-2xl flex flex-col items-center text-center max-w-xs ring-1 ring-amber-100">
                        <div className="w-16 h-16 border-4 border-amber-100 border-t-amber-500 rounded-full animate-spin mb-6"></div>
                        <h3 className="text-xl font-bold text-slate-800 mb-2">Menyiapkan KIR</h3>
                        <p className="text-slate-500 text-sm leading-relaxed">
                            Sedang merender Kartu Inventaris Ruangan...<br />
                            Mohon tunggu sebentar sampai dialog cetak muncul.
                        </p>
                    </div>
                </div>
            )}

            {/* Header */}
            <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 bg-white p-4 sm:p-6 rounded-2xl shadow-sm border border-slate-100">
                <div className="w-full lg:w-auto">
                    <div className="flex flex-wrap items-center gap-3">
                        <h1 className="text-xl sm:text-2xl font-bold bg-gradient-to-r from-slate-800 to-slate-600 bg-clip-text text-transparent">
                            {canUseAssetValidation && viewMode === 'ROOM_VALIDATION' ? 'Validasi Aset Per Ruangan' : (validationMode ? 'Validasi Aset' : 'Daftar Aset')}
                        </h1>
                        {canUseAssetValidation && (
                            <div className="inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setViewMode('TABLE');
                                        if (roomValDirty) {
                                            setRoomValDirty(false);
                                            fetchData();
                                        }
                                    }}
                                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                                        viewMode === 'TABLE'
                                            ? 'bg-white text-slate-800 shadow-sm'
                                            : 'text-slate-500 hover:text-slate-800'
                                    }`}
                                >
                                    <Table2 size={14} /> Tabel Aset
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (selectedRoom) setRoomValRoomId(selectedRoom);
                                        setViewMode('ROOM_VALIDATION');
                                    }}
                                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                                        viewMode === 'ROOM_VALIDATION'
                                            ? 'bg-emerald-600 text-white shadow-sm'
                                            : 'text-emerald-700 hover:bg-emerald-50'
                                    }`}
                                >
                                    <ClipboardCheck size={14} /> Validasi Per Ruangan
                                </button>
                            </div>
                        )}
                    </div>
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2 mt-1">
                        <p className="text-slate-500 text-xs sm:text-sm">
                            {canUseAssetValidation && viewMode === 'ROOM_VALIDATION'
                                ? 'Pilih ruangan untuk melihat rekap nama aset + jumlah unit dan validasi cepat'
                                : (validationMode ? 'Verifikasi dan validasi data aset' : 'Monitor aset per unit dan ruangan')}
                        </p>
                        {viewMode === 'TABLE' && selectedIds.length > 0 && (
                            <div className="flex flex-wrap gap-2 animate-in zoom-in-95 duration-200">
                                {canUseAssetValidation && (
                                    <button
                                        onClick={() => openValidationModal(selectedIds, 'VALIDATED')}
                                        className="flex items-center gap-1.5 px-3 py-1 bg-green-50 text-green-600 rounded-full text-[10px] sm:text-xs font-semibold hover:bg-green-100 transition-colors border border-green-100"
                                    >
                                        <CheckCircle size={10} /> Validasi {selectedIds.length}
                                    </button>
                                )}
                                {canProposeDisposal && (
                                    <button
                                        onClick={() => setDisposalModal({
                                            isOpen: true,
                                            assetIds: selectedIds,
                                            reason: '',
                                            method: 'DIMUSNAHKAN',
                                            notes: '',
                                            disposalDate: new Date().toISOString().split('T')[0]
                                        })}
                                        className="flex items-center gap-1.5 px-3 py-1 bg-red-50 text-red-600 rounded-full text-[10px] sm:text-xs font-semibold hover:bg-red-100 transition-colors border border-red-100"
                                    >
                                        <Trash2 size={10} /> Hapus {selectedIds.length}
                                    </button>
                                )}
                                <button
                                    onClick={() => navigate(`/mutasi/request?ids=${selectedIds.join(',')}`)}
                                    className="flex items-center gap-1 px-3 py-1 bg-blue-600 text-white rounded-full hover:bg-blue-700 transition-colors text-[10px] sm:text-xs font-bold shadow-sm shadow-blue-200"
                                >
                                    <ArrowLeftRight size={10} /> Mutasi
                                </button>
                                <button
                                    onClick={() => {
                                        setTargetUnitId('SELECTED');
                                        setActionModal({ isOpen: true, type: 'print' });
                                    }}
                                    className="flex items-center gap-1.5 px-3 py-1 bg-indigo-50 text-indigo-600 rounded-full text-[10px] sm:text-xs font-bold hover:bg-indigo-100 transition-colors border border-indigo-200"
                                >
                                    <QrCode size={10} /> Cetak QR {selectedIds.length}
                                </button>
                                {isGlobalAdmin && (
                                    <button
                                        onClick={handleBulkDelete}
                                        className="flex items-center gap-1.5 px-3 py-1 bg-red-600 text-white rounded-full text-[10px] sm:text-xs font-bold hover:bg-red-700 transition-colors shadow-sm shadow-red-200"
                                    >
                                        <Trash2 size={10} /> Hapus Permanen
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                </div>
                {!isReadOnlyUser && (
                    <div className="flex flex-wrap w-full lg:w-auto gap-2 sm:gap-3">
                        {!validationMode && (
                            <div className="flex flex-wrap gap-2 w-full sm:w-auto">
                                <button onClick={() => navigate('/aset/input')} className="flex-1 sm:flex-none bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-xl flex items-center justify-center gap-2 text-xs sm:text-sm font-bold shadow-lg shadow-blue-200 transition-all hover:scale-105 active:scale-95 whitespace-nowrap">
                                    <Plus size={18} /> Tambah Aset
                                </button>
                                <label className="flex-1 sm:flex-none bg-white hover:bg-slate-50 text-slate-600 border border-slate-200 px-3 py-2 rounded-xl flex items-center justify-center gap-2 text-xs sm:text-sm font-bold transition-all cursor-pointer">
                                    <Download size={18} /> Import
                                    <input type="file" className="hidden" accept=".xlsx,.xls" onChange={handleImport} disabled={loading} />
                                </label>
                                <button onClick={handleTemplateDownload} className="w-10 sm:w-auto sm:px-3 bg-white hover:bg-slate-50 text-slate-400 border border-slate-200 rounded-xl flex items-center justify-center gap-2 transition-all" title="Download Template">
                                    <Download size={18} /> <span className="hidden sm:inline text-xs font-bold text-slate-600">Template</span>
                                </button>
                            </div>
                        )}
                        <div className="grid grid-cols-2 sm:flex gap-2 w-full sm:w-auto lg:border-l lg:border-slate-200 lg:pl-3">
                            {selectedRoom && (
                                <button
                                    onClick={prepareKIR}
                                    className="bg-amber-500 hover:bg-amber-600 text-white px-3 py-2 rounded-xl flex items-center justify-center gap-2 text-xs sm:text-sm font-bold shadow-lg shadow-amber-200 transition-all hover:scale-105 active:scale-95"
                                    title="Cetak Kartu Inventaris Ruangan"
                                >
                                    <Printer size={18} /> Cetak KIR
                                </button>
                            )}
                            <button onClick={() => setActionModal({ isOpen: true, type: 'export' })} className="bg-green-600 hover:bg-green-700 text-white px-3 py-2 rounded-xl flex items-center justify-center gap-2 text-xs sm:text-sm font-bold shadow-lg shadow-green-200 transition-all hover:scale-105 active:scale-95" title="Export Excel"><Upload size={18} /> Export</button>
                            <button onClick={() => setActionModal({ isOpen: true, type: 'print' })} className="bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-2 rounded-xl flex items-center justify-center gap-2 text-xs sm:text-sm font-bold shadow-lg shadow-indigo-200 transition-all hover:scale-105 active:scale-95" title="Cetak Label QR"><QrCode size={18} /> Cetak QR</button>
                        </div>
                    </div>
                )}
            </div>

            {/* Action Modal */}
            {actionModal.isOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 text-slate-800 text-left">
                    <div className="bg-white rounded-xl shadow-2xl w-full max-w-md p-6 animate-in zoom-in-95 duration-200">
                        <h3 className="text-lg font-bold text-slate-800 mb-4">
                            {actionModal.type === 'export' ? 'Export Data Aset' : 'Cetak QR Code Batch'}
                        </h3>

                        <div className="space-y-4">
                            <div>
                                <label className="block text-sm font-medium text-slate-700 mb-2">Pilih Lingkup Data</label>
                                <div className="space-y-2">
                                    {/* Option 0: Selected Items */}
                                    {selectedIds.length > 0 && (
                                        <label className="flex items-center gap-2 p-3 border rounded-lg cursor-pointer hover:bg-slate-50">
                                            <input
                                                type="radio"
                                                name="scope"
                                                checked={targetUnitId === 'SELECTED'}
                                                onChange={() => setTargetUnitId('SELECTED')}
                                                className="text-blue-600 focus:ring-blue-500"
                                            />
                                            <div>
                                                <div className="font-medium text-slate-800 text-sm">Aset yang Diceklis</div>
                                                <div className="text-[10px] text-slate-500 italic">Hanya {selectedIds.length} aset terpilih dari tabel</div>
                                            </div>
                                        </label>
                                    )}

                                    {/* Option 1: Current filter */}
                                    <label className="flex items-center gap-2 p-3 border rounded-lg cursor-pointer hover:bg-slate-50">
                                        <input
                                            type="radio"
                                            name="scope"
                                            checked={targetUnitId === ''}
                                            onChange={() => setTargetUnitId('')}
                                            className="text-blue-600 focus:ring-blue-500"
                                        />
                                        <div>
                                            <div className="font-medium text-slate-800 text-sm">Sesuai Filter Tampilan</div>
                                            <div className="text-[10px] text-slate-500 italic">Data yang tampil di tabel saat ini ({filteredAssets.length} item)</div>
                                        </div>
                                    </label>

                                    {/* Option 2: Date Range */}
                                    <label className="flex items-center gap-2 p-3 border rounded-lg cursor-pointer hover:bg-slate-50">
                                        <input
                                            type="radio"
                                            name="scope"
                                            checked={targetUnitId === 'DATE_RANGE'}
                                            onChange={() => setTargetUnitId('DATE_RANGE')}
                                            className="text-blue-600 focus:ring-blue-500"
                                        />
                                        <div className="flex-1">
                                            <div className="font-medium text-slate-800 text-sm">Berdasarkan Rentang Tanggal</div>
                                            <div className="text-[10px] text-slate-500 mb-2 italic leading-tight">Aset berdasarkan tanggal perolehan/input</div>
                                            {targetUnitId === 'DATE_RANGE' && (
                                                <div className="grid grid-cols-2 gap-2 mt-2" onClick={(e) => e.stopPropagation()}>
                                                    <div>
                                                        <label className="text-[10px] font-bold text-slate-400 uppercase">Awal</label>
                                                        <input
                                                            type="date"
                                                            value={printRange.start}
                                                            onChange={(e) => setPrintRange(prev => ({ ...prev, start: e.target.value }))}
                                                            className="w-full p-2 text-sm border border-slate-300 rounded-md focus:ring-2 focus:ring-blue-500 outline-none"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="text-[10px] font-bold text-slate-400 uppercase">Akhir</label>
                                                        <input
                                                            type="date"
                                                            value={printRange.end}
                                                            onChange={(e) => setPrintRange(prev => ({ ...prev, end: e.target.value }))}
                                                            className="w-full p-2 text-sm border border-slate-300 rounded-md focus:ring-2 focus:ring-blue-500 outline-none"
                                                        />
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    </label>

                                    {/* Option 3: Specific Unit */}
                                    <label className="flex items-center gap-2 p-3 border rounded-lg cursor-pointer hover:bg-slate-50">
                                        <input
                                            type="radio"
                                            name="scope"
                                            checked={targetUnitId !== '' && targetUnitId !== 'DATE_RANGE'}
                                            onChange={() => {
                                                if (units.length > 0) setTargetUnitId(units[0].id.toString());
                                            }}
                                            className="text-blue-600 focus:ring-blue-500"
                                        />
                                        <div className="flex-1">
                                            <div className="font-medium text-slate-800 text-sm">Pilih Unit Tertentu</div>
                                            {targetUnitId !== '' && targetUnitId !== 'DATE_RANGE' && (
                                                <select
                                                    value={targetUnitId}
                                                    onChange={(e) => setTargetUnitId(e.target.value)}
                                                    onClick={(e) => e.stopPropagation()}
                                                    className="mt-2 w-full p-2 text-sm border border-slate-300 rounded-md focus:ring-2 focus:ring-blue-500 outline-none"
                                                >
                                                    {units.map(u => (
                                                        <option key={u.id} value={u.id}>{u.name}</option>
                                                    ))}
                                                </select>
                                            )}
                                        </div>
                                    </label>
                                </div>
                            </div>
                        </div>

                        {/* Paper Size Selection */}
                        {actionModal.type === 'print' && (
                            <>
                                <div className="bg-slate-50 p-4 border-b border-slate-100 flex flex-col gap-3">
                            <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">Ukuran Kertas</label>
                            <div className="flex flex-wrap gap-2">
                                {[
                                    { id: 'A3', label: 'A3' },
                                    { id: 'A4', label: 'A4' },
                                    { id: 'A5', label: 'A5' },
                                    { id: 'F4', label: 'F4 / Folio' },
                                    { id: 'B4', label: 'B4' },
                                    { id: 'B5', label: 'B5' },
                                    { id: 'letter', label: 'Letter' },
                                    { id: 'legal', label: 'Legal' },
                                ].map((size) => (
                                    <button
                                        key={size.id}
                                        onClick={() => setPaperSize(size.id)}
                                        className={`px-3 py-1.5 rounded-lg border-2 text-xs font-bold transition-all ${paperSize === size.id
                                            ? 'border-blue-500 bg-blue-50 text-blue-700 shadow-sm'
                                            : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                                            }`}
                                    >
                                        {size.label}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Layout Selection */}
                        <div className="bg-slate-50 p-4 border-y border-slate-100 flex flex-col gap-3">
                            <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">Layout Cetak (per halaman A4)</label>
                            <div className="grid grid-cols-2 gap-2">
                                {[
                                    { id: '2x2', label: '4 Label (Besar)', desc: '2 x 2' },
                                    { id: '2x4', label: '8 Label (Standar)', desc: '2 x 4' },
                                    { id: '3x4', label: '12 Label (Sedang)', desc: '3 x 4' },
                                    { id: '3x7', label: '21 Label (Stiker)', desc: '3 x 7' },
                                    { id: '3x10', label: '30 Label (Kecil)', desc: '3 x 10' },
                                    { id: '4x14', label: '56 Label (Super Kecil)', desc: '4 x 14' },
                                    { id: 'custom', label: 'Kustom', desc: 'Ukuran Bebas' },
                                ].map((layout) => (
                                    <button
                                        key={layout.id}
                                        onClick={() => setPrintLayout(layout.id)}
                                        className={`flex flex-col items-start p-3 rounded-xl border-2 transition-all ${printLayout === layout.id
                                            ? 'border-blue-500 bg-blue-50/50 shadow-sm'
                                            : 'border-slate-200 bg-white hover:border-slate-300'
                                            }`}
                                    >
                                        <span className={`text-sm font-bold ${printLayout === layout.id ? 'text-blue-700' : 'text-slate-700'}`}>
                                            {layout.label}
                                        </span>
                                        <span className="text-[10px] text-slate-500 font-medium">{layout.id === 'custom' ? 'Sesuaikan ukuran' : `Layout: ${layout.desc}`}</span>
                                    </button>
                                ))}
                            </div>

                            {/* Custom Config Inputs */}
                            {printLayout === 'custom' && (
                                <div className="mt-3 p-3 bg-white border border-blue-100 rounded-xl grid grid-cols-3 gap-3 animate-in fade-in slide-in-from-top-2 duration-200">
                                    <div className="flex flex-col gap-1">
                                        <label className="text-[10px] font-bold text-slate-400 uppercase">Kolom</label>
                                        <input
                                            type="number"
                                            value={customConfig.columns}
                                            onChange={(e) => setCustomConfig(prev => ({ ...prev, columns: e.target.value }))}
                                            className="w-full p-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                                            min="1" max="10"
                                        />
                                    </div>
                                    <div className="flex flex-col gap-1">
                                        <label className="text-[10px] font-bold text-slate-400 uppercase">Lebar (mm)</label>
                                        <input
                                            type="number"
                                            value={customConfig.width}
                                            onChange={(e) => setCustomConfig(prev => ({ ...prev, width: e.target.value }))}
                                            className="w-full p-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                                            min="10"
                                        />
                                    </div>
                                    <div className="flex flex-col gap-1">
                                        <label className="text-[10px] font-bold text-slate-400 uppercase">Tinggi (mm)</label>
                                        <input
                                            type="number"
                                            value={customConfig.height}
                                            onChange={(e) => setCustomConfig(prev => ({ ...prev, height: e.target.value }))}
                                            className="w-full p-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                                            min="10"
                                        />
                                    </div>
                                </div>
                            )}
                        </div>
                            </>
                        )}

                        <div className="p-6 pt-2 flex justify-end gap-3">
                            <button
                                onClick={() => setActionModal({ isOpen: false, type: null })}
                                className="px-6 py-2.5 text-slate-600 hover:bg-slate-100 rounded-xl font-semibold transition-colors"
                            >
                                Batal
                            </button>
                            <button
                                onClick={handleActionConfirmation}
                                className="px-4 py-2 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 shadow-lg shadow-blue-200 transition-all active:scale-95"
                            >
                                {actionModal.type === 'export' ? 'Download Excel' : 'Cetak QR'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Validation Modal */}
            {
                validationModal.isOpen && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
                        <div className="bg-white rounded-xl shadow-2xl w-full max-w-md p-6 animate-in zoom-in-95 duration-200">
                            <h3 className="text-lg font-bold text-slate-800 mb-1">
                                Validasi Aset
                            </h3>
                            <p className="text-slate-500 text-sm mb-4">
                                Memproses validasi untuk <span className="font-bold text-blue-600">{validationModal.assetIds.length} aset</span> terpilih.
                            </p>

                            <div className="space-y-4">
                                <div>
                                    <p className="text-[10px] font-bold text-slate-400 uppercase">Ruangan / Lokasi</p>
                                    <p className="text-sm font-bold text-slate-700">{assets.find(a => a.id === validationModal.assetIds[0])?.room?.name || '-'}</p>
                                    <p className="text-[10px] text-slate-400 font-medium italic">
                                        {assets.find(a => a.id === validationModal.assetIds[0])?.room?.unit?.name || '-'} | {assets.find(a => a.id === validationModal.assetIds[0])?.room?.building || '-'}
                                    </p>
                                </div>
                                <div>
                                    <label className="block text-sm font-medium text-slate-700 mb-2">Status Validasi</label>
                                    <div className="grid grid-cols-3 gap-2">
                                        <button
                                            type="button"
                                            onClick={() => setValidationModal(prev => ({ ...prev, currentStatus: 'VALIDATED' }))}
                                            className={`p-2 rounded-lg border text-sm font-medium transition-all flex flex-col items-center gap-1 ${validationModal.currentStatus === 'VALIDATED' ? 'bg-green-50 border-green-200 text-green-700 ring-2 ring-green-500 ring-offset-1' : 'bg-white border-slate-200 hover:bg-slate-50'}`}
                                        >
                                            <CheckCircle size={20} className={validationModal.currentStatus === 'VALIDATED' ? 'text-green-600' : 'text-slate-400'} />
                                            Valid / Sah
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setValidationModal(prev => ({ ...prev, currentStatus: 'NEEDS_UPDATE' }))}
                                            className={`p-2 rounded-lg border text-sm font-medium transition-all flex flex-col items-center gap-1 ${validationModal.currentStatus === 'NEEDS_UPDATE' ? 'bg-orange-50 border-orange-200 text-orange-700 ring-2 ring-orange-500 ring-offset-1' : 'bg-white border-slate-200 hover:bg-slate-50'}`}
                                        >
                                            <AlertCircle size={20} className={validationModal.currentStatus === 'NEEDS_UPDATE' ? 'text-orange-600' : 'text-slate-400'} />
                                            Perlu Update
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setValidationModal(prev => ({ ...prev, currentStatus: 'REJECTED' }))}
                                            className={`p-2 rounded-lg border text-sm font-medium transition-all flex flex-col items-center gap-1 ${validationModal.currentStatus === 'REJECTED' ? 'bg-red-50 border-red-200 text-red-700 ring-2 ring-red-500 ring-offset-1' : 'bg-white border-slate-200 hover:bg-slate-50'}`}
                                        >
                                            <XCircle size={20} className={validationModal.currentStatus === 'REJECTED' ? 'text-red-600' : 'text-slate-400'} />
                                            Ditolak
                                        </button>
                                    </div>
                                </div>

                                <div>
                                    <label className="block text-sm font-medium text-slate-700 mb-1">Catatan Temuan Validator</label>
                                    <textarea
                                        className="w-full border border-slate-300 rounded-lg p-3 text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                                        rows={3}
                                        placeholder="Tuliskan temuan lapangan, kondisi fisik, atau catatan revisi..."
                                        value={validationModal.note}
                                        onChange={(e) => setValidationModal(prev => ({ ...prev, note: e.target.value }))}
                                    ></textarea>
                                </div>
                            </div>

                            <div className="flex justify-end gap-3 mt-6">
                                <button
                                    onClick={() => setValidationModal({ isOpen: false, assetIds: [], currentStatus: 'VALIDATED', note: '' })}
                                    className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg font-medium"
                                >
                                    Batal
                                </button>
                                <button
                                    onClick={handleValidationSubmit}
                                    className="px-4 py-2 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 shadow-lg shadow-blue-200 flex items-center gap-2"
                                >
                                    <CheckCircle size={16} /> Simpan Validasi
                                </button>
                            </div>
                        </div>
                    </div>
                )
            }

            {/* MODE VALIDASI PER RUANGAN (REKAP GRUP NAMA ASET + JUMLAH) */}
            {canUseAssetValidation && viewMode === 'ROOM_VALIDATION' ? (
                <RoomValidationView
                    units={units}
                    allRooms={rooms}
                    selectedUnit={selectedUnit}
                    onUnitChange={(u) => setSelectedUnit(u)}
                    selectedRoom={roomValRoomId}
                    onRoomChange={(rmId) => {
                        setRoomValRoomId(rmId);
                        if (rmId && rmId !== 'NO_ROOM') {
                            setSelectedRoom(rmId);
                        }
                    }}
                    isGlobalAdmin={canUseAssetValidation}
                    isReadOnlyUser={isReadOnlyUser}
                    onPrintKIR={roomValRoomId && roomValRoomId !== 'NO_ROOM' ? prepareKIR : null}
                    onValidationMutated={() => setRoomValDirty(true)}
                />
            ) : (
                <>
            {/* Summary Dashboard */}
            {!summaryLoading && (summary.keywordCounts.length > 0 || summary.categories.length > 0) && (
                <div className="bg-white p-4 rounded-2xl shadow-sm border border-slate-100">
                    <div className="flex items-center gap-2 mb-3">
                        <LayoutGrid size={16} className="text-slate-400" />
                        <h3 className="text-sm font-bold text-slate-700">Ringkasan Aset Populer</h3>
                    </div>
                    <div className="flex overflow-x-auto pb-2 gap-3 snap-x hide-scrollbar">
                        {summary.keywordCounts
                            .filter(k => !['Meja', 'Kursi', 'Proyektor', 'Dispenser'].includes(k.label)) // Ditutup sementara sesuai request
                            .map((k, i) => {
                            const IconComponent = iconMap[k.icon] || LayoutGrid;
                            return (
                                <div key={`kw-${i}`} className="snap-start">
                                    <SummaryCard 
                                        icon={IconComponent} 
                                        label={k.label} 
                                        count={k.count} 
                                        isActive={searchTerm === k.label}
                                        onClick={() => {
                                            if (searchTerm === k.label) setSearchTerm('');
                                            else {
                                                setSearchTerm(k.label);
                                                setSelectedCategory('');
                                            }
                                        }}
                                    />
                                </div>
                            )
                        })}
                    </div>
                </div>
            )}

            <div className="bg-white rounded-xl shadow-sm border border-slate-100 overflow-hidden">
                {/* Advanced Filter Bar */}
                <div className="p-4 border-b border-slate-100 bg-slate-50/50 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 sm:gap-4">
                    <div className="lg:col-span-4 flex gap-2">
                        <div className="relative flex-1">
                            <Search className="absolute left-3 top-2.5 text-slate-400" size={18} />
                            <input
                                type="text"
                                placeholder={isSemanticSearch ? "Cari pintar dg AI: 'AC warna putih rusak'..." : "Cari nama / kode aset..."}
                                value={searchTerm}
                                onChange={e => setSearchTerm(e.target.value)}
                                className={`w-full bg-white border ${isSemanticSearch ? 'border-purple-400 focus:ring-purple-500' : 'border-slate-200 focus:ring-blue-500'} rounded-xl pl-10 pr-4 py-2 text-sm focus:outline-none focus:ring-2 shadow-sm transition-all`}
                            />
                        </div>
                        <button
                            onClick={() => setIsSemanticSearch(!isSemanticSearch)}
                            className={`flex items-center justify-center w-[42px] h-[38px] rounded-xl border transition-all ${isSemanticSearch ? 'bg-purple-600 border-purple-600 text-white shadow-lg shadow-purple-200' : 'bg-white border-slate-200 text-slate-400 hover:text-purple-500 hover:bg-purple-50 hover:border-purple-200'}`}
                            title="Pencarian Pintar AI (Semantic Search)"
                        >
                            <Sparkles size={18} className={isSemanticSearch ? 'animate-pulse' : ''} />
                        </button>
                    </div>

                    <div className="lg:col-span-2 relative">
                        <div className="absolute left-3 top-2.5 text-slate-400 pointer-events-none"><Building2 size={16} /></div>
                        <select
                            className="w-full bg-white border border-slate-200 rounded-xl pl-10 pr-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 appearance-none cursor-pointer disabled:bg-slate-100 disabled:text-slate-500 shadow-sm"
                            value={selectedUnit}
                            disabled={!isGlobalAdmin}
                            onChange={e => { setSelectedUnit(e.target.value); setSelectedRoom(''); }}
                        >
                            <option value="">Semua Unit</option>
                            {units.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                        </select>
                    </div>

                    <div className="lg:col-span-2 relative">
                        <div className="absolute left-3 top-2.5 text-slate-400 pointer-events-none"><MapPin size={16} /></div>
                        <select
                            className="w-full bg-white border border-slate-200 rounded-xl pl-10 pr-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 appearance-none cursor-pointer disabled:bg-slate-100 disabled:text-slate-400 shadow-sm"
                            value={selectedRoom}
                            onChange={e => setSelectedRoom(e.target.value)}
                            disabled={!selectedUnit && availableRooms.length === rooms.length}
                        >
                            <option value="">Semua Ruangan</option>
                            {availableRooms.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                        </select>
                    </div>

                    <div className="lg:col-span-2 relative">
                        {/* Validation Filter */}
                        <div className="absolute left-3 top-2.5 text-slate-400 pointer-events-none"><CheckCircle size={16} /></div>
                        <select
                            className="w-full bg-white border border-slate-200 rounded-xl pl-10 pr-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 appearance-none cursor-pointer shadow-sm"
                            value={validationFilter}
                            onChange={e => setValidationFilter(e.target.value)}
                        >
                            <option value="ALL">Status Validasi</option>
                            <option value="UNVERIFIED">Belum Valid (Unverified)</option>
                            <option value="VALIDATED">Sudah Valid (Validated)</option>
                            <option value="NEEDS_UPDATE">Perlu Perbaikan</option>
                        </select>
                    </div>

                    <div className="lg:col-span-2 relative">
                        <div className="absolute left-3 top-2.5 text-slate-400 pointer-events-none"><Tag size={16} /></div>
                        <select
                            className="w-full bg-white border border-slate-200 rounded-xl pl-10 pr-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 appearance-none cursor-pointer shadow-sm"
                            value={selectedCategory}
                            onChange={e => setSelectedCategory(e.target.value)}
                        >
                            <option value="">Semua Kategori</option>
                            {masterCategories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                    </div>

                    <div className="lg:col-span-2 flex gap-2">
                        <select
                            className="flex-1 bg-white border border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 appearance-none cursor-pointer shadow-sm"
                            value={selectedCondition}
                            onChange={e => setSelectedCondition(e.target.value)}
                        >
                            <option value="">Kondisi</option>
                            <option value="BAIK">Baik</option>
                            <option value="RUSAK_RINGAN">Rusak Ringan</option>
                            <option value="RUSAK_BERAT">Rusak Berat</option>
                            <option value="DISPOSED">Disposed</option>
                        </select>
                        <button onClick={handleResetFilters} className="w-10 h-10 flex items-center justify-center border border-slate-200 bg-white rounded-xl text-slate-400 hover:text-red-500 hover:bg-red-50 transition-all shadow-sm" title="Reset Filter">
                            <XCircle size={18} />
                        </button>
                    </div>
                </div>

                <div className="space-y-4">
                    {/* DESKTOP TABLE */}
                    <div className="hidden xl:block overflow-x-auto">
                        <table className="w-full text-sm text-left border-collapse">
                            <thead className="bg-slate-50 text-slate-500 font-bold border-b border-slate-100 uppercase text-[10px] tracking-wider">
                                <tr>
                                    {!isReadOnlyUser && (
                                        <th className="px-6 py-4 w-10">
                                            <input
                                                type="checkbox"
                                                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                                                checked={paginatedAssets.length > 0 && selectedIds.length === paginatedAssets.length}
                                                onChange={handleSelectAll}
                                            />
                                        </th>
                                    )}
                                    <th className="px-6 py-4">Aset</th>
                                    <th className="px-6 py-4">Unit / Ruang</th>
                                    <th className="px-6 py-4">Kondisi</th>
                                    <th className="px-6 py-4">PIC / Pengguna</th>
                                    <th className="px-6 py-4">Harga / Tanggal</th>
                                    <th className="px-6 py-4">Nilai Buku & Pasar</th>
                                    {!isReadOnlyUser && <th className="px-6 py-4 text-center">Aksi</th>}
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {loading ? (
                                    <tr>
                                        <td colSpan="7" className="px-6 py-12 text-center">
                                            <div className="flex flex-col items-center gap-2 text-slate-400">
                                                <div className="w-8 h-8 border-2 border-slate-200 border-t-blue-600 rounded-full animate-spin"></div>
                                                <span className="text-xs font-medium italic">Memuat data aset...</span>
                                            </div>
                                        </td>
                                    </tr>
                                ) : (Array.isArray(paginatedAssets) && paginatedAssets.length > 0) ? paginatedAssets.map((asset) => (
                                    <tr key={asset.id} className={`hover:bg-slate-50/80 transition-colors group ${selectedIds.includes(asset.id) ? 'bg-blue-50/30' : ''}`}>
                                        {!isReadOnlyUser && (
                                            <td className="px-6 py-4 text-center">
                                                <input
                                                    type="checkbox"
                                                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                                                    checked={selectedIds.includes(asset.id)}
                                                    onChange={() => handleToggleSelect(asset.id)}
                                                />
                                            </td>
                                        )}
                                        <td className="px-6 py-4">
                                            <div className="flex flex-col">
                                                <Link to={`/aset/view/${asset.id}`} className="font-bold text-slate-800 hover:text-blue-600 transition-colors">{asset.name}</Link>
                                                <div className="flex flex-wrap items-center gap-2 mt-1">
                                                    <span className="text-[10px] font-mono text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded leading-none">{asset.code}</span>
                                                    {asset.validationStatus === 'VALIDATED' ? (
                                                        <span className="text-[9px] bg-green-100 text-green-700 px-1.5 py-0.5 rounded-full font-bold">VALID</span>
                                                    ) : asset.validationStatus === 'NEEDS_UPDATE' ? (
                                                        <span className="text-[9px] bg-orange-100 text-orange-700 px-1.5 py-0.5 rounded-full font-bold">REVISI</span>
                                                    ) : (
                                                        <span className="text-[9px] bg-slate-100 text-slate-500 px-1.5 py-0.5 rounded-full font-bold italic">BELUM CEK</span>
                                                    )}
                                                </div>
                                                {(asset.vendorName || asset.brand) && (
                                                    <div className="flex items-center gap-2 mt-1.5 text-[9px] font-medium text-slate-500">
                                                        {asset.vendorName && <span className="flex items-center gap-0.5"><Store size={10} className="text-slate-400"/> <span className="truncate max-w-[80px]" title={asset.vendorName}>{asset.vendorName}</span></span>}
                                                        {asset.brand && <span className="flex items-center gap-0.5"><Tag size={10} className="text-slate-400"/> <span className="truncate max-w-[80px]" title={asset.brand}>{asset.brand}</span></span>}
                                                    </div>
                                                )}
                                                {asset.validationNote && (
                                                    <div className="mt-1.5 text-[10px] text-amber-900 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md max-w-[260px]" title={asset.validationNote}>
                                                        <span className="font-bold">Temuan: </span>{asset.validationNote}
                                                        {(asset.validatedBy?.name || asset.validatedBy?.username) && (
                                                            <span className="text-amber-700 font-semibold"> ({asset.validatedBy.name || asset.validatedBy.username})</span>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        </td>
                                        <td className="px-6 py-4">
                                            <div className="flex flex-col gap-0.5 max-w-[150px]">
                                                <span className="text-[11px] font-bold text-slate-700 truncate" title={asset.unit?.name}>{asset.unit?.name || '-'}</span>
                                                <span className="text-[10px] text-slate-400 italic truncate" title={asset.room?.name}>
                                                    {asset.room?.name || '-'} {asset.room?.unitId !== asset.unitId ? `(${asset.room?.unit?.name || 'Unit Lain'})` : ''}
                                                </span>
                                            </div>
                                        </td>
                                        <td className="px-6 py-4">
                                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${asset.condition === 'BAIK' ? 'bg-emerald-100 text-emerald-700' :
                                                asset.condition === 'RUSAK_RINGAN' ? 'bg-orange-100 text-orange-700' : 'bg-red-100 text-red-700'}`}>
                                                {(asset.condition || 'BAIK').replace('_', ' ')}
                                            </span>
                                        </td>
                                        <td className="px-6 py-4">
                                            <div className="flex flex-col">
                                                <span className="text-xs font-bold text-slate-700">{asset.picName || (asset.pic?.name) || '-'}</span>
                                                <span className="text-[10px] text-slate-400 truncate">{asset.category?.name}</span>
                                            </div>
                                        </td>
                                        <td className="px-6 py-4">
                                            <div className="flex flex-col">
                                                <span className="text-xs font-bold text-slate-800">Rp {(asset.price || 0).toLocaleString()}</span>
                                                <span className="text-[10px] text-slate-400">{asset.purchaseDate ? new Date(asset.purchaseDate).toLocaleDateString('id-ID') : '-'}</span>
                                            </div>
                                        </td>
                                        <td className="px-6 py-4">
                                            {(() => {
                                                const now = new Date();
                                                const purchaseDate = new Date(asset.purchaseDate);
                                                const monthsElapsed = Math.max(0, (now.getFullYear() - purchaseDate.getFullYear()) * 12 + (now.getMonth() - purchaseDate.getMonth()));
                                                const totalMonths = (asset.usefulLife || 5) * 12;
                                                const monthlyDepreciation = Math.round(asset.price / totalMonths);
                                                const accumulatedDepreciation = Math.min(asset.price, monthlyDepreciation * monthsElapsed);
                                                const bookValue = Math.max(0, asset.price - accumulatedDepreciation);
                                                
                                                let nilaiKondisi = 0;
                                                if (asset.condition === 'BAIK') nilaiKondisi = 1;
                                                else if (asset.condition === 'RUSAK_RINGAN') nilaiKondisi = 0.5;
                                                else if (asset.condition === 'RUSAK_BERAT') nilaiKondisi = 0.2;
                                                
                                                let persentaseKategori = 0.10;
                                                const kat = (asset.category?.name || '').toLowerCase();
                                                if (kat.includes('elektronik')) persentaseKategori = 0.15;
                                                else if (kat.includes('kendaraan')) persentaseKategori = 0.20;
                                                
                                                const marketValue = Math.max(bookValue * nilaiKondisi, asset.price * persentaseKategori);

                                                return (
                                                    <div className="flex flex-col gap-0.5">
                                                        <div className="flex justify-between items-center gap-2">
                                                            <span className="text-[9px] font-bold text-slate-400 uppercase">Buku</span>
                                                            <span className="text-xs font-bold text-blue-700">Rp {bookValue.toLocaleString()}</span>
                                                        </div>
                                                        <div className="flex justify-between items-center gap-2">
                                                            <span className="text-[9px] font-bold text-slate-400 uppercase">Pasar</span>
                                                            <span className="text-xs font-bold text-emerald-600">Rp {Math.round(marketValue).toLocaleString()}</span>
                                                        </div>
                                                        <span className="text-[9px] text-slate-400 italic text-right mt-0.5 border-t border-slate-100 pt-0.5">Susut: Rp {accumulatedDepreciation.toLocaleString()}</span>
                                                    </div>
                                                );
                                            })()}
                                        </td>
                                        {!isReadOnlyUser && (
                                            <td className="px-6 py-4 text-center">
                                                <div className="flex justify-center gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                                                    {canUseAssetValidation && (
                                                        <button onClick={() => openValidationModal([asset.id], asset.validationStatus || 'VALIDATED')} className="p-1.5 bg-green-50 text-green-600 rounded-lg hover:bg-green-100 transition-colors" title="Validasi"><CheckCircle size={14} /></button>
                                                    )}
                                                    <button onClick={() => openPrintModal(asset)} className="p-1.5 bg-slate-50 text-slate-600 rounded-lg hover:bg-slate-200 transition-colors" title="Cetak QR"><QrCode size={14} /></button>
                                                    <button onClick={() => navigate(`/mutasi/request?assetId=${asset.id}`)} className="p-1.5 bg-blue-50 text-blue-600 rounded-lg hover:bg-blue-100 transition-colors" title="Mutasi"><ArrowLeftRight size={14} /></button>
                                                    <button onClick={() => navigate(`/aset/edit/${asset.id}`)} className="p-1.5 bg-slate-50 text-slate-600 rounded-lg hover:bg-slate-200 transition-colors" title="Edit"><Edit size={14} /></button>
                                                    {isGlobalAdmin && (
                                                        <button onClick={() => handleDelete(asset.id)} className="p-1.5 bg-red-50 text-red-400 rounded-lg hover:bg-red-100 hover:text-red-700 transition-colors" title="Hapus">
                                                            <Trash2 size={14} />
                                                        </button>
                                                    )}
                                                </div>
                                            </td>
                                        )}
                                    </tr>
                                )) : (
                                    <tr>
                                        <td colSpan="7" className="px-6 py-12 text-center text-slate-500 italic">
                                            Data tidak ditemukan untuk filter ini
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>

                    {/* MOBILE CARD LIST */}
                    <div className="xl:hidden grid grid-cols-1 md:grid-cols-2 gap-4">
                        {loading ? (
                            <div className="col-span-full py-10 text-center text-slate-400 animate-pulse font-medium italic text-xs">Sedang memuat aset...</div>
                        ) : (Array.isArray(paginatedAssets) && paginatedAssets.length > 0) ? paginatedAssets.map((asset) => (
                            <div key={asset.id} className={`bg-white p-4 rounded-2xl shadow-sm border ${selectedIds.includes(asset.id) ? 'border-blue-500 ring-2 ring-blue-50' : 'border-slate-100'} transition-all`}>
                                <div className="flex justify-between items-start mb-3">
                                    <div className="flex items-center gap-3">
                                        {!isReadOnlyUser && (
                                            <input
                                                type="checkbox"
                                                className="w-5 h-5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                                                checked={selectedIds.includes(asset.id)}
                                                onChange={() => handleToggleSelect(asset.id)}
                                            />
                                        )}
                                        <div className="flex flex-col">
                                            <Link to={`/aset/view/${asset.id}`} className="font-bold text-slate-800 leading-tight mb-0.5 line-clamp-1">{asset.name}</Link>
                                            <span className="text-[10px] font-mono text-slate-400 tracking-wider bg-slate-50 w-fit px-1.5 rounded uppercase leading-relaxed">{asset.code}</span>
                                            {(asset.vendorName || asset.brand) && (
                                                <div className="flex flex-wrap items-center gap-2 mt-1 text-[9px] font-medium text-slate-500">
                                                    {asset.vendorName && <span className="flex items-center gap-0.5"><Store size={10} className="text-slate-400"/> <span className="truncate max-w-[80px]">{asset.vendorName}</span></span>}
                                                    {asset.brand && <span className="flex items-center gap-0.5"><Tag size={10} className="text-slate-400"/> <span className="truncate max-w-[80px]">{asset.brand}</span></span>}
                                                </div>
                                            )}
                                            {asset.validationNote && (
                                                <div className="mt-1 text-[10px] text-amber-900 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                                                    <span className="font-bold">Temuan Validator: </span>{asset.validationNote}
                                                    {(asset.validatedBy?.name || asset.validatedBy?.username) && (
                                                        <span className="text-amber-700 font-semibold"> — {asset.validatedBy.name || asset.validatedBy.username}</span>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                    <div className="flex flex-col items-end gap-1.5">
                                        <span className={`px-2 py-0.5 rounded-lg text-[9px] font-black tracking-tight ${asset.condition === 'BAIK' ? 'bg-green-100 text-green-700' : asset.condition === 'RUSAK_RINGAN' ? 'bg-orange-100 text-orange-700' : 'bg-red-100 text-red-700'}`}>
                                            {(asset.condition || 'BAIK').replace('_', ' ')}
                                        </span>
                                        {asset.validationStatus === 'VALIDATED' ? <span className="text-[8px] font-bold text-green-600 flex items-center gap-0.5 leading-none"><CheckCircle size={10} /> TERVALIDASI</span> : <span className="text-[8px] font-bold text-slate-400 italic flex items-center gap-0.5 leading-none"><AlertCircle size={10} /> BELUM CEK</span>}
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 gap-3 py-3 border-y border-slate-50 mb-3">
                                    <div>
                                        <span className="text-[9px] font-bold text-slate-400 uppercase block mb-0.5 tracking-tight">Unit & Lokasi</span>
                                        <p className="text-[11px] font-bold text-slate-700 line-clamp-1">{asset.unit?.name || '-'}</p>
                                        <p className="text-[10px] text-slate-500 italic line-clamp-1">
                                            {asset.room?.name || '-'} {asset.room?.unitId !== asset.unitId ? `(${asset.room?.unit?.name || 'Unit Lain'})` : ''}
                                        </p>
                                    </div>
                                    <div className="text-right">
                                        <span className="text-[9px] font-bold text-slate-400 uppercase block mb-0.5 tracking-tight">Kategori & PIC</span>
                                        <p className="text-[11px] font-bold text-slate-700 line-clamp-1">{asset.category?.name || '-'}</p>
                                        <p className="text-[10px] text-slate-500 line-clamp-1">{asset.picName || (asset.pic?.name) || '-'}</p>
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 gap-3 py-3 border-y border-slate-50 mb-3">
                                    <div className="flex flex-col">
                                        <span className="text-[8px] font-bold text-slate-400 uppercase leading-none mb-0.5">Harga Perolehan</span>
                                        <span className="text-xs font-black text-slate-800">Rp {(asset.price || 0).toLocaleString()}</span>
                                        <span className="text-[9px] text-slate-500">{asset.purchaseDate ? new Date(asset.purchaseDate).toLocaleDateString('id-ID') : '-'}</span>
                                    </div>
                                    <div className="flex flex-col text-right">
                                        {(() => {
                                            const now = new Date();
                                            const purchaseDate = new Date(asset.purchaseDate);
                                            const monthsElapsed = Math.max(0, (now.getFullYear() - purchaseDate.getFullYear()) * 12 + (now.getMonth() - purchaseDate.getMonth()));
                                            const totalMonths = (asset.usefulLife || 5) * 12;
                                            const monthlyDepreciation = Math.round(asset.price / totalMonths);
                                            const accumulatedDepreciation = Math.min(asset.price, monthlyDepreciation * monthsElapsed);
                                            const bookValue = Math.max(0, asset.price - accumulatedDepreciation);

                                            let nilaiKondisi = 0;
                                            if (asset.condition === 'BAIK') nilaiKondisi = 1;
                                            else if (asset.condition === 'RUSAK_RINGAN') nilaiKondisi = 0.5;
                                            else if (asset.condition === 'RUSAK_BERAT') nilaiKondisi = 0.2;
                                            
                                            let persentaseKategori = 0.10;
                                            const kat = (asset.category?.name || '').toLowerCase();
                                            if (kat.includes('elektronik')) persentaseKategori = 0.15;
                                            else if (kat.includes('kendaraan')) persentaseKategori = 0.20;
                                            
                                            const marketValue = Math.max(bookValue * nilaiKondisi, asset.price * persentaseKategori);

                                            return (
                                                <div className="flex flex-col gap-1 w-full max-w-[150px] ml-auto">
                                                    <div className="flex justify-between items-center gap-2 bg-slate-50 p-1.5 rounded-lg border border-slate-100">
                                                        <span className="text-[8px] font-bold text-slate-500 uppercase tracking-wider">Buku</span>
                                                        <span className="text-xs font-black text-blue-700">Rp {bookValue.toLocaleString()}</span>
                                                    </div>
                                                    <div className="flex justify-between items-center gap-2 bg-emerald-50/50 p-1.5 rounded-lg border border-emerald-100/50">
                                                        <span className="text-[8px] font-bold text-emerald-600 uppercase tracking-wider">Pasar</span>
                                                        <span className="text-xs font-black text-emerald-600">Rp {Math.round(marketValue).toLocaleString()}</span>
                                                    </div>
                                                    <span className="text-[9px] text-slate-400 italic mt-0.5">Susut: Rp {accumulatedDepreciation.toLocaleString()}</span>
                                                </div>
                                            );
                                        })()}
                                    </div>
                                </div>

                                {!isReadOnlyUser && (
                                    <div className={`grid ${canUseAssetValidation ? 'grid-cols-4' : 'grid-cols-3'} gap-2`}>
                                        {canUseAssetValidation && (
                                            <button onClick={() => openValidationModal([asset.id], asset.validationStatus || 'VALIDATED')} className="flex items-center justify-center py-2 bg-green-50 text-green-600 border border-green-100 rounded-xl hover:bg-green-100 transition-all"><CheckCircle size={18} /></button>
                                        )}
                                        <button onClick={() => openPrintModal(asset)} className="flex items-center justify-center py-2 bg-slate-50 text-slate-600 border border-slate-200 rounded-xl hover:bg-slate-200 transition-all"><QrCode size={18} /></button>
                                        <button onClick={() => navigate(`/aset/edit/${asset.id}`)} className="flex items-center justify-center py-2 bg-blue-50 text-blue-600 border border-blue-100 rounded-xl hover:bg-blue-100 transition-all"><Edit size={18} /></button>
                                        <button onClick={() => navigate(`/mutasi/request?assetId=${asset.id}`)} className="flex items-center justify-center py-2 bg-orange-50 text-orange-600 border border-orange-100 rounded-xl hover:bg-orange-100 transition-all"><ArrowLeftRight size={18} /></button>
                                    </div>
                                )}
                            </div>
                        )) : (
                            <div className="col-span-full py-20 text-center bg-white rounded-2xl border border-dashed border-slate-200">
                                <p className="text-slate-400 italic font-medium">Data tidak ditemukan</p>
                            </div>
                        )}
                    </div>
                </div>

                <div className="p-4 border-t border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row justify-between items-center gap-4 text-[10px] sm:text-xs text-slate-500">
                    <div className="flex flex-col sm:flex-row items-center gap-3 sm:gap-4 w-full sm:w-auto text-center sm:text-left">
                        <div className="flex items-center gap-2 bg-white px-2 py-1 rounded-lg border border-slate-200">
                            <span>Tampilkan:</span>
                            <select
                                value={itemsPerPage}
                                onChange={e => { setItemsPerPage(parseInt(e.target.value)); setCurrentPage(1); }}
                                className="bg-transparent font-bold text-slate-800 outline-none"
                            >
                                {[10, 25, 50, 100, 500, 1000].map(limit => (
                                    <option key={limit} value={limit}>{limit}</option>
                                ))}
                            </select>
                        </div>
                        <span className="font-medium">Menampilkan {(currentPage - 1) * itemsPerPage + 1} - {Math.min(currentPage * itemsPerPage, totalItems)} dari <span className="text-slate-800 font-bold">{totalItems}</span> aset</span>
                    </div>

                    <div className="flex items-center gap-2 w-full sm:w-auto justify-center">
                        <button
                            onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                            disabled={currentPage === 1}
                            className="h-8 px-3 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 disabled:opacity-30 disabled:grayscale transition-all font-bold text-slate-600 shadow-sm"
                        >
                            Prev
                        </button>
                        <div className="h-8 px-4 flex items-center bg-blue-600 text-white rounded-xl font-black shadow-lg shadow-blue-200">
                            {currentPage} / {totalPages || 1}
                        </div>
                        <button
                            onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                            disabled={currentPage === totalPages || totalPages === 0}
                            className="h-8 px-3 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 disabled:opacity-30 disabled:grayscale transition-all font-bold text-slate-600 shadow-sm"
                        >
                            Next
                        </button>
                    </div>
                </div>
            </div>
                </>
            )}

            {/* Disposal Modal */}
            {
                disposalModal.isOpen && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 text-slate-800">
                        <div className="bg-white rounded-xl shadow-2xl w-full max-w-md p-6 animate-in zoom-in-95 duration-200">
                            <div className="flex items-center gap-3 mb-4 text-red-600">
                                <Trash2 size={24} />
                                <h3 className="text-xl font-bold">Usulan Penghapusan</h3>
                            </div>

                            <div className="p-3 bg-red-50 border border-red-100 rounded-lg mb-6">
                                <p className="text-xs text-red-700 leading-relaxed font-medium">
                                    {disposalModal.assetIds && disposalModal.assetIds.length > 0 ? (
                                        <>Anda mengajukan <span className="font-bold underline">usulan penghapusan masal</span> untuk <span className="font-bold underline text-sm">{disposalModal.assetIds.length} aset</span> terpilih.</>
                                    ) : (
                                        <>Anda mengajukan <span className="font-bold underline">usulan</span> untuk menghapus <span className="font-bold underline">{disposalModal.asset?.name}</span> ({disposalModal.asset?.code}) dari inventaris aktif.</>
                                    )}
                                </p>
                            </div>

                            <div className="space-y-4">
                                <div className="grid grid-cols-2 gap-3">
                                    <div className="col-span-1">
                                        <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">Tanggal</label>
                                        <input
                                            type="date"
                                            className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                                            value={disposalModal.disposalDate}
                                            onChange={e => setDisposalModal(prev => ({ ...prev, disposalDate: e.target.value }))}
                                        />
                                    </div>
                                    <div className="col-span-1">
                                        <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">Metode</label>
                                        <select
                                            className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                                            value={disposalModal.method}
                                            onChange={e => setDisposalModal(prev => ({ ...prev, method: e.target.value }))}
                                        >
                                            <option value="DIMUSNAHKAN">DIMUSNAHKAN</option>
                                            <option value="DIJUAL">DIJUAL / LELANG</option>
                                            <option value="HIBAH">HIBAH / DONASI</option>
                                            <option value="HILANG">HILANG / DICURI</option>
                                            <option value="TUKAR_TAMBAH">TUKAR TAMBAH</option>
                                        </select>
                                    </div>
                                </div>

                                <div>
                                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">Alasan Penghapusan</label>
                                    <textarea
                                        className="w-full bg-slate-50 border border-slate-200 rounded-lg p-3 text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                                        rows={2}
                                        placeholder="Contoh: Rusak parah, tidak bisa diperbaiki lagi..."
                                        value={disposalModal.reason}
                                        onChange={e => setDisposalModal(prev => ({ ...prev, reason: e.target.value }))}
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">Catatan Tambahan (Opsional)</label>
                                    <textarea
                                        className="w-full bg-slate-50 border border-slate-200 rounded-lg p-3 text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                                        rows={2}
                                        placeholder="..."
                                        value={disposalModal.notes}
                                        onChange={e => setDisposalModal(prev => ({ ...prev, notes: e.target.value }))}
                                    />
                                </div>
                            </div>

                            <div className="flex justify-end gap-3 mt-8">
                                <button
                                    onClick={() => setDisposalModal({ isOpen: false, asset: null, assetIds: [], reason: '', method: 'DIMUSNAHKAN', notes: '', disposalDate: '' })}
                                    className="px-5 py-2.5 text-slate-600 hover:bg-slate-100 rounded-xl font-semibold transition-colors"
                                >
                                    Batal
                                </button>
                                <button
                                    onClick={handleDisposalSubmit}
                                    disabled={!disposalModal.reason || loading}
                                    className="px-5 py-2.5 bg-red-600 text-white rounded-xl font-bold hover:bg-red-700 shadow-lg shadow-red-200 transition-all active:scale-95 disabled:opacity-50 disabled:shadow-none"
                                >
                                    {loading ? 'Memproses...' : 'Kirim Usulan'}
                                </button>
                            </div>
                        </div>
                    </div>
                )
            }

            {/* Hidden Print Components - Render only when needed to save memory */}
            {isPreparingPrint && (
                <div className="hidden">
                    {printAsset && <LabelPrint ref={printRef} asset={printAsset} institute={settings} />}
                    <BatchLabelPrint
                        ref={batchPrintRef}
                        assets={Array.isArray(batchPrintAssets) && batchPrintAssets.length > 0 ? batchPrintAssets : []}
                        institute={settings}
                        layout={printLayout}
                        customConfig={customConfig}
                        paperSize={paperSize}
                    />
                </div>
            )}
            {/* KIR Print - Always mounted so ref is always available */}
            <div style={{ position: 'absolute', left: '-9999px', top: 0 }}>
                <KIRPrint
                    ref={kirRef}
                    room={rooms.find(r => r.id.toString() === selectedRoom.toString())}
                    unit={units.find(u => u.id.toString() === selectedUnit.toString())}
                    assets={assetsForKIR}
                    settings={settings}
                />
            </div>
        </div >
    );
};

export default AssetList;
