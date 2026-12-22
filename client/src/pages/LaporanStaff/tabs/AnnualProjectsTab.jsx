import { useState, useEffect, useCallback, useRef } from 'react';
import {
    FolderKanban, Plus, Edit3, Trash2, CheckCircle2, User,
    Calendar, Loader2, Save, X, ChevronDown, ChevronUp, TrendingUp, CornerDownRight,
    Camera, History, BarChart3, List, GripVertical, FileSpreadsheet, Download, Printer
} from 'lucide-react';
import dayjs from 'dayjs';
import api from '../../../lib/axios';
import { getMediaUrl } from '../../../lib/media';
import ProjectTimelineCalendar from './ProjectTimelineCalendar';
import ProjectImportTemplateModal from './ProjectImportTemplateModal';
import { exportProjectsToExcel, exportProjectsToPdf } from './projectExportUtils';

const STEP_STATUS_BADGE = {
    BELUM_MULAI: { label: 'Belum Mulai', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
    ON_PROGRESS: { label: 'On Progress', cls: 'bg-blue-100 text-blue-700 border-blue-200' },
    SELESAI: { label: 'Selesai', cls: 'bg-emerald-100 text-emerald-700 border-emerald-200' },
    DITUNDA: { label: 'Ditunda', cls: 'bg-amber-100 text-amber-800 border-amber-200' }
};

const PROJECT_FRAME_THEMES = [
    {
        card: 'border-2 border-blue-200 border-l-[6px] border-l-blue-600',
        headerBg: 'bg-gradient-to-r from-blue-50/60 via-white to-white hover:from-blue-50/90',
        divider: 'border-t-2 border-blue-200/80',
        numBadge: 'bg-blue-600 text-white shadow-2xs',
        progressBar: 'bg-blue-600',
        dot: 'bg-blue-600',
        barTrack: 'bg-blue-50 border-blue-300 text-blue-900',
        barFill: 'bg-blue-600/25',
        barAccent: 'bg-blue-600 text-white'
    },
    {
        card: 'border-2 border-emerald-200 border-l-[6px] border-l-emerald-600',
        headerBg: 'bg-gradient-to-r from-emerald-50/60 via-white to-white hover:from-emerald-50/90',
        divider: 'border-t-2 border-emerald-200/80',
        numBadge: 'bg-emerald-600 text-white shadow-2xs',
        progressBar: 'bg-emerald-600',
        dot: 'bg-emerald-600',
        barTrack: 'bg-emerald-50 border-emerald-300 text-emerald-900',
        barFill: 'bg-emerald-600/25',
        barAccent: 'bg-emerald-600 text-white'
    },
    {
        card: 'border-2 border-violet-200 border-l-[6px] border-l-violet-600',
        headerBg: 'bg-gradient-to-r from-violet-50/60 via-white to-white hover:from-violet-50/90',
        divider: 'border-t-2 border-violet-200/80',
        numBadge: 'bg-violet-600 text-white shadow-2xs',
        progressBar: 'bg-violet-600',
        dot: 'bg-violet-600',
        barTrack: 'bg-violet-50 border-violet-300 text-violet-900',
        barFill: 'bg-violet-600/25',
        barAccent: 'bg-violet-600 text-white'
    },
    {
        card: 'border-2 border-amber-200 border-l-[6px] border-l-amber-500',
        headerBg: 'bg-gradient-to-r from-amber-50/60 via-white to-white hover:from-amber-50/90',
        divider: 'border-t-2 border-amber-200/80',
        numBadge: 'bg-amber-600 text-white shadow-2xs',
        progressBar: 'bg-amber-500',
        dot: 'bg-amber-500',
        barTrack: 'bg-amber-50 border-amber-300 text-amber-900',
        barFill: 'bg-amber-500/25',
        barAccent: 'bg-amber-600 text-white'
    },
    {
        card: 'border-2 border-teal-200 border-l-[6px] border-l-teal-600',
        headerBg: 'bg-gradient-to-r from-teal-50/60 via-white to-white hover:from-teal-50/90',
        divider: 'border-t-2 border-teal-200/80',
        numBadge: 'bg-teal-600 text-white shadow-2xs',
        progressBar: 'bg-teal-600',
        dot: 'bg-teal-600',
        barTrack: 'bg-teal-50 border-teal-300 text-teal-900',
        barFill: 'bg-teal-600/25',
        barAccent: 'bg-teal-600 text-white'
    },
    {
        card: 'border-2 border-rose-200 border-l-[6px] border-l-rose-500',
        headerBg: 'bg-gradient-to-r from-rose-50/60 via-white to-white hover:from-rose-50/90',
        divider: 'border-t-2 border-rose-200/80',
        numBadge: 'bg-rose-600 text-white shadow-2xs',
        progressBar: 'bg-rose-500',
        dot: 'bg-rose-500',
        barTrack: 'bg-rose-50 border-rose-300 text-rose-900',
        barFill: 'bg-rose-500/25',
        barAccent: 'bg-rose-600 text-white'
    }
];

export default function AnnualProjectsTab({ user = {}, staffList = [], setLightboxPhoto }) {
    const posLower = (user?.position || '').toLowerCase();
    const fallbackCanManage = ['SUPER_ADMIN', 'KABID_SARPRAS'].includes(user?.role) ||
        posLower.includes('kepala bidang sarana') ||
        posLower.includes('kabid sarpras');
    const fallbackCanCreate = fallbackCanManage ||
        user?.role === 'ADMIN_ASET' ||
        posLower.includes('admin aset') ||
        posLower.includes('manajemen aset');
    const [projects, setProjects] = useState([]);
    const [canCreate, setCanCreate] = useState(fallbackCanCreate);
    const [loading, setLoading] = useState(true);
    const [viewMode, setViewMode] = useState('list'); // 'list' | 'timeline'
    const [showImportModal, setShowImportModal] = useState(false);
    const [exportingKey, setExportingKey] = useState('');
    const [expandedIds, setExpandedIds] = useState(new Set());
    const [expandedStepIds, setExpandedStepIds] = useState(new Set());
    const [expandedLogs, setExpandedLogs] = useState({});

    // Project Create/Edit Modal
    const [showProjectModal, setShowProjectModal] = useState(false);
    const [editingProject, setEditingProject] = useState(null);
    const [projectForm, setProjectForm] = useState({
        name: '',
        target: '',
        targetFinishDate: '',
        status: 'ON_PROGRESS',
        steps: []
    });
    const [savingProject, setSavingProject] = useState(false);
    const [projectFormError, setProjectFormError] = useState('');

    // Step / Sub-Step Progress Update Modal
    const [updatingTarget, setUpdatingTarget] = useState(null); // { type: 'step'|'subStep', item }
    const [progressForm, setProgressForm] = useState({
        progressPercent: 0,
        status: 'ON_PROGRESS',
        activityNote: '',
        photos: []
    });
    const [savingProgress, setSavingProgress] = useState(false);

    // Quick Estimasi Mulai Modal per Langkah / Sub-Langkah
    const [startDateTarget, setStartDateTarget] = useState(null); // { type: 'step'|'subStep', item }
    const [startDateValue, setStartDateValue] = useState('');
    const [savingStartDate, setSavingStartDate] = useState(false);

    // Drag & Drop state for reordering Steps & Sub-Steps in modal
    const [dragState, setDragState] = useState(null);
    const [dropTarget, setDropTarget] = useState(null);
    const dragStateRef = useRef(null);
    const dndSeqRef = useRef(1);
    const nextDndKey = () => `dnd-${dndSeqRef.current++}`;

    const fetchProjects = useCallback(async () => {
        setLoading(true);
        try {
            const res = await api.get('/weekly-sarana/projects');
            const list = res.data?.projects || [];
            setProjects(list);
            setCanCreate(res.data?.canCreate !== undefined ? Boolean(res.data.canCreate) : Boolean(res.data?.canManage));
            const validProjectIds = new Set(list.map((p) => p.id));
            setExpandedIds((prev) => {
                const next = new Set();
                prev.forEach((id) => {
                    if (validProjectIds.has(id)) next.add(id);
                });
                return next;
            });
            const validStepIds = new Set(list.flatMap((p) => (p.steps || []).map((s) => s.id)));
            setExpandedStepIds((prev) => {
                const next = new Set();
                prev.forEach((id) => {
                    if (validStepIds.has(id)) next.add(id);
                });
                return next;
            });
        } catch (err) {
            console.error('Failed to fetch annual projects:', err);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchProjects();
    }, [fetchProjects]);

    const toggleExpand = (id) => {
        setExpandedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const handleExportProjects = async (format, singleProject = null) => {
        const key = `${singleProject ? `proj-${singleProject.id}` : 'all'}-${format}`;
        if (exportingKey) return;
        setExportingKey(key);
        try {
            if (format === 'excel') {
                await exportProjectsToExcel({ projects, singleProject });
            } else {
                await exportProjectsToPdf({ projects, singleProject });
            }
        } catch (err) {
            alert(err?.message || 'Gagal mengekspor data proyek.');
        } finally {
            setExportingKey('');
        }
    };

    const toggleStepExpand = (stepId) => {
        setExpandedStepIds((prev) => {
            const next = new Set(prev);
            if (next.has(stepId)) next.delete(stepId);
            else next.add(stepId);
            return next;
        });
    };

    const openCreateProject = () => {
        setEditingProject(null);
        setProjectFormError('');
        setProjectForm({
            name: '',
            target: '',
            targetFinishDate: '',
            status: 'ON_PROGRESS',
            steps: [{ _key: nextDndKey(), title: '', picUserId: '', picName: '', estimatedStartDate: '', estimatedFinishDate: '', weightPercent: 0, subSteps: [] }]
        });
        setShowProjectModal(true);
    };

    const openEditProject = (proj) => {
        setEditingProject(proj);
        setProjectFormError('');
        setProjectForm({
            name: proj.name || '',
            target: proj.target || '',
            targetFinishDate: proj.targetFinishDate ? dayjs(proj.targetFinishDate).format('YYYY-MM-DD') : '',
            status: proj.status || 'ON_PROGRESS',
            steps: (proj.steps || []).map((s) => ({
                _key: `step-${s.id}`,
                id: s.id,
                title: s.title || '',
                picUserId: s.picUserId ? String(s.picUserId) : '',
                picName: s.picName || '',
                estimatedStartDate: s.estimatedStartDate ? dayjs(s.estimatedStartDate).format('YYYY-MM-DD') : '',
                estimatedFinishDate: s.estimatedFinishDate ? dayjs(s.estimatedFinishDate).format('YYYY-MM-DD') : '',
                weightPercent: s.weightPercent || 0,
                subSteps: (s.subSteps || []).map((sub) => ({
                    _key: `sub-${sub.id}`,
                    id: sub.id,
                    title: sub.title || '',
                    picUserId: sub.picUserId ? String(sub.picUserId) : '',
                    picName: sub.picName || '',
                    estimatedStartDate: sub.estimatedStartDate ? dayjs(sub.estimatedStartDate).format('YYYY-MM-DD') : '',
                    estimatedFinishDate: sub.estimatedFinishDate ? dayjs(sub.estimatedFinishDate).format('YYYY-MM-DD') : '',
                    weightPercent: sub.weightPercent || 0
                }))
            }))
        });
        setShowProjectModal(true);
    };

    const handleAddStepRow = () => {
        setProjectForm((prev) => ({
            ...prev,
            steps: [
                ...prev.steps,
                { _key: nextDndKey(), title: '', picUserId: '', picName: '', estimatedStartDate: '', estimatedFinishDate: '', weightPercent: 0, subSteps: [] }
            ]
        }));
    };

    const handleStepFieldChange = (idx, field, val) => {
        setProjectForm((prev) => {
            const nextSteps = [...prev.steps];
            nextSteps[idx] = { ...nextSteps[idx], [field]: val };
            if (field === 'picUserId') {
                const matched = staffList.find((u) => String(u.id) === String(val));
                nextSteps[idx].picName = matched ? (matched.name || matched.username) : '';
            }
            return { ...prev, steps: nextSteps };
        });
    };

    const handleRemoveStepRow = (idx) => {
        setProjectForm((prev) => ({
            ...prev,
            steps: prev.steps.filter((_, i) => i !== idx)
        }));
    };

    const handleAddSubStepRow = (stepIdx) => {
        setProjectForm((prev) => {
            const nextSteps = [...prev.steps];
            const currentSubs = nextSteps[stepIdx].subSteps || [];
            // Jika mulai ada sub-langkah, kosongkan PIC di level langkah utama
            nextSteps[stepIdx] = {
                ...nextSteps[stepIdx],
                picUserId: '',
                picName: '',
                subSteps: [
                    ...currentSubs,
                    { _key: nextDndKey(), title: '', picUserId: '', picName: '', estimatedStartDate: '', estimatedFinishDate: '', weightPercent: 0 }
                ]
            };
            return { ...prev, steps: nextSteps };
        });
    };

    const handleSubStepFieldChange = (stepIdx, subIdx, field, val) => {
        setProjectForm((prev) => {
            const nextSteps = [...prev.steps];
            const nextSubs = [...(nextSteps[stepIdx].subSteps || [])];
            nextSubs[subIdx] = { ...nextSubs[subIdx], [field]: val };
            if (field === 'picUserId') {
                const matched = staffList.find((u) => String(u.id) === String(val));
                nextSubs[subIdx].picName = matched ? (matched.name || matched.username) : '';
            }
            nextSteps[stepIdx] = { ...nextSteps[stepIdx], subSteps: nextSubs };
            return { ...prev, steps: nextSteps };
        });
    };

    const handleRemoveSubStepRow = (stepIdx, subIdx) => {
        setProjectForm((prev) => {
            const nextSteps = [...prev.steps];
            const nextSubs = (nextSteps[stepIdx].subSteps || []).filter((_, i) => i !== subIdx);
            nextSteps[stepIdx] = { ...nextSteps[stepIdx], subSteps: nextSubs };
            return { ...prev, steps: nextSteps };
        });
    };

    const handleMoveStep = (fromIdx, toIdx) => {
        if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0) return;
        setProjectForm((prev) => {
            const nextSteps = [...(prev.steps || [])];
            if (fromIdx >= nextSteps.length || toIdx >= nextSteps.length) return prev;
            const [moved] = nextSteps.splice(fromIdx, 1);
            nextSteps.splice(toIdx, 0, moved);
            return { ...prev, steps: nextSteps };
        });
    };

    const handleMoveSubStep = (fromStepIdx, fromSubIdx, toStepIdx, toSubIdx = null) => {
        if (fromStepIdx === toStepIdx && fromSubIdx === toSubIdx) return;
        setProjectForm((prev) => {
            const nextSteps = [...(prev.steps || [])];
            if (!nextSteps[fromStepIdx] || !nextSteps[toStepIdx]) return prev;
            const srcSubs = [...(nextSteps[fromStepIdx].subSteps || [])];
            if (fromSubIdx < 0 || fromSubIdx >= srcSubs.length) return prev;
            const [moved] = srcSubs.splice(fromSubIdx, 1);

            if (fromStepIdx === toStepIdx) {
                const destIdx = toSubIdx !== null && toSubIdx !== undefined
                    ? Math.max(0, Math.min(toSubIdx, srcSubs.length))
                    : srcSubs.length;
                srcSubs.splice(destIdx, 0, moved);
                nextSteps[fromStepIdx] = { ...nextSteps[fromStepIdx], subSteps: srcSubs };
            } else {
                const destSubs = [...(nextSteps[toStepIdx].subSteps || [])];
                const destIdx = toSubIdx !== null && toSubIdx !== undefined
                    ? Math.max(0, Math.min(toSubIdx, destSubs.length))
                    : destSubs.length;
                destSubs.splice(destIdx, 0, moved);
                nextSteps[fromStepIdx] = { ...nextSteps[fromStepIdx], subSteps: srcSubs };
                nextSteps[toStepIdx] = {
                    ...nextSteps[toStepIdx],
                    picUserId: '',
                    picName: '',
                    subSteps: destSubs
                };
            }
            return { ...prev, steps: nextSteps };
        });
    };

    const clearDndState = () => {
        dragStateRef.current = null;
        setDragState(null);
        setDropTarget(null);
    };

    const handleSaveProject = async (e, forceDraft = false) => {
        if (e && e.preventDefault) e.preventDefault();
        if (savingProject) return;
        setProjectFormError('');

        const isDraft = forceDraft === true;
        const effectiveStatus = isDraft
            ? 'DRAFT'
            : (projectForm.status === 'DRAFT' ? 'ON_PROGRESS' : (projectForm.status || 'ON_PROGRESS'));

        if (!String(projectForm.name || '').trim()) {
            setProjectFormError('Nama proyek wajib diisi.');
            return;
        }
        if (!isDraft && !String(projectForm.target || '').trim()) {
            setProjectFormError('Target proyek wajib diisi.');
            return;
        }

        const projDate = projectForm.targetFinishDate;
        if (!isDraft && !projDate) {
            setProjectFormError('Target tanggal selesai proyek wajib diisi.');
            return;
        }

        const validSteps = (projectForm.steps || []).filter((s) => s && String(s.title || '').trim());
        if (!isDraft && validSteps.length === 0) {
            setProjectFormError('Minimal harus ada 1 langkah pekerjaan.');
            return;
        }

        let totalStepWeight = 0;
        for (const st of validSteps) {
            const stName = String(st.title).trim();
            totalStepWeight += parseInt(st.weightPercent || 0, 10) || 0;
            if (!isDraft && !st.estimatedFinishDate) {
                setProjectFormError(`Tanggal target langkah "${stName}" wajib diisi.`);
                return;
            }
            if (st.estimatedStartDate && st.estimatedStartDate > st.estimatedFinishDate) {
                setProjectFormError(`Estimasi mulai langkah "${stName}" (${st.estimatedStartDate}) tidak boleh melewati target selesai (${st.estimatedFinishDate}).`);
                return;
            }
            if (projDate && st.estimatedFinishDate && st.estimatedFinishDate > projDate) {
                setProjectFormError(`Tanggal langkah "${stName}" (${st.estimatedFinishDate}) tidak boleh melebihi target selesai proyek (${projDate}).`);
                return;
            }
            const validSubs = (st.subSteps || []).filter((sub) => sub && String(sub.title || '').trim());
            if (validSubs.length > 0) {
                let totalSubWeight = 0;
                for (const sub of validSubs) {
                    const subName = String(sub.title).trim();
                    totalSubWeight += parseInt(sub.weightPercent || 0, 10) || 0;
                    if (!isDraft && !sub.estimatedFinishDate) {
                        setProjectFormError(`Tanggal target sub-langkah "${subName}" wajib diisi.`);
                        return;
                    }
                    if (sub.estimatedStartDate && sub.estimatedStartDate > sub.estimatedFinishDate) {
                        setProjectFormError(`Estimasi mulai sub-langkah "${subName}" (${sub.estimatedStartDate}) tidak boleh melewati target selesai (${sub.estimatedFinishDate}).`);
                        return;
                    }
                    if (st.estimatedFinishDate && sub.estimatedFinishDate && sub.estimatedFinishDate > st.estimatedFinishDate) {
                        setProjectFormError(`Tanggal sub-langkah "${subName}" (${sub.estimatedFinishDate}) tidak boleh melebihi target langkah induk "${stName}" (${st.estimatedFinishDate}).`);
                        return;
                    }
                }
                if (!isDraft && totalSubWeight !== 100) {
                    setProjectFormError(`Total bobot sub-langkah pada "${stName}" harus tepat 100% (saat ini ${totalSubWeight}%).`);
                    return;
                }
            }
        }
        if (!isDraft && totalStepWeight !== 100) {
            setProjectFormError(`Total bobot seluruh langkah proyek harus tepat 100% (saat ini ${totalStepWeight}%).`);
            return;
        }

        const payload = {
            ...projectForm,
            status: effectiveStatus
        };

        setSavingProject(true);
        try {
            if (editingProject) {
                await api.put(`/weekly-sarana/projects/${editingProject.id}`, payload);
            } else {
                await api.post('/weekly-sarana/projects', payload);
            }
            setShowProjectModal(false);
            await fetchProjects();
        } catch (err) {
            setProjectFormError(err.response?.data?.error || 'Gagal menyimpan proyek tahunan.');
        } finally {
            setSavingProject(false);
        }
    };

    const handleDeleteProject = async (id) => {
        if (!window.confirm('Hapus proyek tahunan ini beserta seluruh langkah pekerjaannya?')) return;
        try {
            await api.delete(`/weekly-sarana/projects/${id}`);
            await fetchProjects();
        } catch (err) {
            alert(err.response?.data?.error || 'Gagal menghapus proyek.');
        }
    };

    const openProgressModal = (type, item) => {
        setUpdatingTarget({ type, item });
        setProgressForm({
            progressPercent: item.progressPercent || 0,
            status: item.status || 'ON_PROGRESS',
            activityNote: item.lastActivityNote || '',
            photos: []
        });
    };

    const handleProgressPercentChange = (rawVal) => {
        if (rawVal === '' || rawVal === null || rawVal === undefined) {
            setProgressForm((prev) => ({ ...prev, progressPercent: '' }));
            return;
        }
        const num = parseInt(String(rawVal).replace(/[^\d-]/g, ''), 10);
        if (Number.isNaN(num)) return;
        const clamped = Math.min(100, Math.max(0, num));
        setProgressForm((prev) => ({
            ...prev,
            progressPercent: clamped,
            status: clamped >= 100 ? 'SELESAI' : clamped > 0 ? 'ON_PROGRESS' : 'BELUM_MULAI'
        }));
    };

    const adjustProgressBy = (delta) => {
        const cur = parseInt(progressForm.progressPercent, 10) || 0;
        handleProgressPercentChange(cur + delta);
    };

    const handleProgressStatusChange = (nextStatus) => {
        setProgressForm((prev) => {
            let nextPct = prev.progressPercent;
            if (nextStatus === 'SELESAI') nextPct = 100;
            else if (nextStatus === 'BELUM_MULAI') nextPct = 0;
            return {
                ...prev,
                status: nextStatus,
                progressPercent: nextPct
            };
        });
    };

    const handleAddProgressPhotos = (fileList) => {
        const files = Array.from(fileList || []);
        if (files.length === 0) return;
        setProgressForm((prev) => {
            const existing = Array.isArray(prev.photos) ? prev.photos : [];
            const mapped = files.map((file) => ({
                file,
                previewUrl: URL.createObjectURL(file),
                name: file.name
            }));
            return {
                ...prev,
                photos: [...existing, ...mapped].slice(0, 10)
            };
        });
    };

    const handleRemoveProgressPhoto = (idx) => {
        setProgressForm((prev) => {
            const list = Array.isArray(prev.photos) ? prev.photos : [];
            const removed = list[idx];
            if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl);
            return {
                ...prev,
                photos: list.filter((_, i) => i !== idx)
            };
        });
    };

    const handleSaveProgress = async (e) => {
        e.preventDefault();
        if (!updatingTarget || savingProgress) return;
        setSavingProgress(true);
        try {
            const endpoint = updatingTarget.type === 'subStep'
                ? `/weekly-sarana/sub-steps/${updatingTarget.item.id}/progress`
                : `/weekly-sarana/steps/${updatingTarget.item.id}/progress`;
            const pct = Math.min(100, Math.max(0, parseInt(progressForm.progressPercent, 10) || 0));
            const resolvedStatus = progressForm.status === 'DITUNDA'
                ? 'DITUNDA'
                : (pct >= 100
                    ? 'SELESAI'
                    : (pct > 0
                        ? 'ON_PROGRESS'
                        : (progressForm.status === 'ON_PROGRESS' ? 'ON_PROGRESS' : 'BELUM_MULAI')));
            const fd = new FormData();
            fd.append('progressPercent', String(pct));
            fd.append('status', resolvedStatus);
            fd.append('activityNote', progressForm.activityNote || '');
            for (const ph of (progressForm.photos || [])) {
                if (ph?.file) fd.append('photos', ph.file);
            }
            await api.put(endpoint, fd, {
                headers: { 'Content-Type': 'multipart/form-data' }
            });
            setUpdatingTarget(null);
            await fetchProjects();
        } catch (err) {
            alert(err.response?.data?.error || 'Gagal menyimpan progress.');
        } finally {
            setSavingProgress(false);
        }
    };

    const openStartDateModal = (type, item) => {
        setStartDateTarget({ type, item });
        setStartDateValue(item.estimatedStartDate ? dayjs(item.estimatedStartDate).format('YYYY-MM-DD') : '');
    };

    const handleSaveStartDate = async (e) => {
        e.preventDefault();
        if (!startDateTarget || savingStartDate) return;
        setSavingStartDate(true);
        try {
            const endpoint = startDateTarget.type === 'subStep'
                ? `/weekly-sarana/sub-steps/${startDateTarget.item.id}/start-date`
                : `/weekly-sarana/steps/${startDateTarget.item.id}/start-date`;
            await api.put(endpoint, { estimatedStartDate: startDateValue || null });
            setStartDateTarget(null);
            await fetchProjects();
        } catch (err) {
            alert(err.response?.data?.error || 'Gagal menyimpan estimasi mulai kegiatan.');
        } finally {
            setSavingStartDate(false);
        }
    };

    const openPhotoLightbox = (photoPath) => {
        const fullUrl = getMediaUrl(photoPath);
        if (!fullUrl) return;
        if (setLightboxPhoto) setLightboxPhoto(fullUrl);
        else window.open(fullUrl, '_blank', 'noopener,noreferrer');
    };

    const renderLogHistory = (logs = [], logKey, compact = false) => {
        if (!Array.isArray(logs) || logs.length === 0) return null;
        const isAllShown = Boolean(expandedLogs[logKey]);
        const visibleLogs = isAllShown ? logs : logs.slice(0, 2);
        return (
            <div className={`mt-2 space-y-1.5 ${compact ? 'pl-5' : ''}`}>
                <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-slate-500 uppercase flex items-center gap-1">
                        <History size={11} className="text-blue-500" />
                        Riwayat Update Harian ({logs.length})
                    </span>
                    {logs.length > 2 && (
                        <button
                            type="button"
                            onClick={() => setExpandedLogs((prev) => ({ ...prev, [logKey]: !prev[logKey] }))}
                            className="text-[10px] font-bold text-blue-600 hover:underline cursor-pointer"
                        >
                            {isAllShown ? 'Tutup Sebagian' : `Lihat Semua (${logs.length})`}
                        </button>
                    )}
                </div>
                <div className="space-y-1">
                    {visibleLogs.map((lg) => {
                        const logPhotos = (Array.isArray(lg.photoUrls) && lg.photoUrls.length > 0)
                            ? lg.photoUrls.filter(Boolean)
                            : (lg.photoUrl ? [lg.photoUrl] : []);
                        return (
                            <div key={lg.id} className="bg-slate-50/90 border border-slate-200/70 rounded-lg px-2.5 py-1.5 text-[11px] space-y-1.5">
                                <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
                                    <span className="font-bold text-blue-700 bg-blue-50 border border-blue-200 px-1.5 py-0.2 rounded-full">
                                        {lg.progressPercent}%
                                    </span>
                                    <span className="font-semibold text-slate-700">{lg.userName || 'Staff'}</span>
                                    <span>• {lg.createdAt ? dayjs(lg.createdAt).format('DD MMM YYYY HH:mm') : '-'}</span>
                                </div>
                                {lg.activityNote && (
                                    <p className="text-slate-700 leading-snug break-words">{lg.activityNote}</p>
                                )}
                                {logPhotos.length > 0 && (
                                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                                        {logPhotos.map((pUrl, pIdx) => (
                                            <button
                                                key={`${lg.id}-ph-${pIdx}`}
                                                type="button"
                                                onClick={() => openPhotoLightbox(pUrl)}
                                                className="shrink-0 group relative rounded-md overflow-hidden border border-slate-200 hover:border-blue-400 cursor-pointer"
                                                title={`Lihat foto bukti ${pIdx + 1}`}
                                            >
                                                <img
                                                    src={getMediaUrl(pUrl)}
                                                    alt={`Foto progress ${pIdx + 1}`}
                                                    className="w-12 h-12 object-cover group-hover:scale-105 transition-transform"
                                                />
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            </div>
        );
    };

    const totalStepWeight = (projectForm.steps || []).reduce((acc, s) => acc + (parseInt(s.weightPercent, 10) || 0), 0);
    const totalStepWeightBadge = (
        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
            totalStepWeight === 100
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-rose-50 text-rose-700 border-rose-200'
        }`}>
            Total Bobot Langkah: {totalStepWeight}% / 100%
        </span>
    );

    return (
        <div className="space-y-4">
            {/* Header Banner */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                    <h2 className="text-base sm:text-lg font-black text-slate-800 flex items-center gap-2">
                        <FolderKanban size={20} className="text-blue-600" />
                        Proyek Tahunan Bidang Sarana
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                        Kepala Bidang &amp; Admin Aset dapat menambahkan proyek, langkah, dan sub-langkah. Gunakan mode <b>Timeline Kalender PIC</b> untuk melihat grafik batang jadwal kerja masing-masing penanggung jawab.
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200">
                        <button
                            type="button"
                            onClick={() => setViewMode('list')}
                            className={`px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                                viewMode === 'list'
                                    ? 'bg-white text-blue-700 shadow-sm'
                                    : 'text-slate-600 hover:text-slate-800'
                            }`}
                        >
                            <List size={14} /> Daftar Proyek
                        </button>
                        <button
                            type="button"
                            onClick={() => setViewMode('timeline')}
                            className={`px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                                viewMode === 'timeline'
                                    ? 'bg-blue-600 text-white shadow-sm'
                                    : 'text-slate-600 hover:text-slate-800'
                            }`}
                        >
                            <BarChart3 size={14} /> Timeline Kalender PIC
                        </button>
                    </div>
                    {projects.length > 0 && (
                        <div className="inline-flex items-center gap-1.5 p-1 bg-slate-50 rounded-xl border border-slate-200">
                            <span className="text-[10px] font-bold uppercase text-slate-400 pl-2 pr-0.5 hidden sm:inline">
                                Ekspor:
                            </span>
                            <button
                                type="button"
                                disabled={Boolean(exportingKey)}
                                onClick={() => handleExportProjects('excel')}
                                className="px-2.5 py-2 bg-white hover:bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                title="Ekspor semua proyek yang tampil ke file Excel (.xlsx)"
                            >
                                {exportingKey === 'all-excel' ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
                                <span>Excel</span>
                            </button>
                            <button
                                type="button"
                                disabled={Boolean(exportingKey)}
                                onClick={() => handleExportProjects('pdf')}
                                className="px-2.5 py-2 bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                title="Ekspor semua proyek yang tampil ke file PDF (dengan Kop Bidang Sarana)"
                            >
                                {exportingKey === 'all-pdf' ? <Loader2 size={13} className="animate-spin" /> : <Printer size={13} />}
                                <span>PDF</span>
                            </button>
                        </div>
                    )}
                    {canCreate && (
                        <>
                            <button
                                type="button"
                                onClick={() => setShowImportModal(true)}
                                className="px-3.5 py-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm cursor-pointer shrink-0"
                                title="Unduh template Excel (dengan panduan & dropdown PIC) serta import proyek"
                            >
                                <FileSpreadsheet size={15} /> Template &amp; Import Excel
                            </button>
                            <button
                                type="button"
                                onClick={openCreateProject}
                                className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm cursor-pointer shrink-0"
                            >
                                <Plus size={15} /> Tambah Proyek Tahunan
                            </button>
                        </>
                    )}
                </div>
            </div>

            {loading ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-12 flex flex-col items-center justify-center gap-2 text-slate-400">
                    <Loader2 className="animate-spin text-blue-600" size={28} />
                    <span className="text-xs font-semibold">Memuat proyek tahunan...</span>
                </div>
            ) : projects.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-2">
                    <FolderKanban size={34} className="mx-auto text-slate-300" />
                    <p className="text-sm font-bold text-slate-600">
                        {canCreate
                            ? 'Belum ada Proyek Tahunan yang terdaftar.'
                            : 'Belum ada tugas Proyek Tahunan yang ditugaskan kepada Anda sebagai PIC.'}
                    </p>
                    {canCreate && (
                        <p className="text-xs text-slate-400">Klik tombol <b>Tambah Proyek Tahunan</b> di atas untuk mulai membuat proyek &amp; langkah kerja.</p>
                    )}
                </div>
            ) : viewMode === 'timeline' ? (
                <ProjectTimelineCalendar
                    projects={projects}
                    user={user}
                    staffList={staffList}
                    projectThemes={PROJECT_FRAME_THEMES}
                    onOpenProgress={openProgressModal}
                    onOpenStartDate={openStartDateModal}
                />
            ) : (
                <div className="space-y-4">
                    {projects.map((proj, pIdx) => {
                        const isExpanded = expandedIds.has(proj.id);
                        const acc = proj.accumulatedProgress || 0;
                        const canManageProject = Boolean(proj.canManage);
                        const canEditProject = Boolean(proj.canEditProject ?? proj.canManage);
                        const frameTheme = PROJECT_FRAME_THEMES[pIdx % PROJECT_FRAME_THEMES.length];
                        return (
                            <div key={proj.id} className={`bg-white rounded-2xl shadow-sm overflow-hidden transition-shadow hover:shadow-md ${frameTheme.card}`}>
                                <div className={`p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition-colors ${frameTheme.headerBg}`}>
                                    <div
                                        onClick={() => toggleExpand(proj.id)}
                                        className="space-y-1.5 flex-1 cursor-pointer"
                                        title={isExpanded ? 'Tutup daftar langkah' : 'Lihat daftar langkah proyek'}
                                    >
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className={`px-2.5 py-0.5 rounded-lg text-[11px] font-black font-mono ${frameTheme.numBadge}`}>
                                                #{pIdx + 1}
                                            </span>
                                            <h3 className="text-sm sm:text-base font-extrabold text-slate-800">{proj.name}</h3>
                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                                proj.status === 'DRAFT'
                                                    ? 'bg-slate-100 text-slate-700 border-slate-300'
                                                    : proj.status === 'SELESAI' || acc >= 100
                                                        ? 'bg-emerald-100 text-emerald-700 border-emerald-200'
                                                        : proj.status === 'DITUNDA'
                                                            ? 'bg-amber-100 text-amber-800 border-amber-200'
                                                            : 'bg-blue-100 text-blue-700 border-blue-200'
                                            }`}>
                                                {proj.status === 'DRAFT'
                                                    ? 'Draft'
                                                    : proj.status === 'SELESAI' || acc >= 100
                                                        ? 'Selesai'
                                                        : proj.status === 'DITUNDA'
                                                            ? 'Ditunda'
                                                            : 'On Progress'}
                                            </span>
                                            {proj.status === 'DRAFT' && (
                                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                                    Tanggal/PIC belum difinalkan
                                                </span>
                                            )}
                                            {proj.isAssignedPic && (
                                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-700 border border-indigo-200">
                                                    PIC Anda
                                                </span>
                                            )}
                                        </div>

                                        <p className="text-xs text-slate-600 leading-relaxed">
                                            <span className="font-bold text-slate-700">Target:</span> {proj.target || <span className="italic text-slate-400">Belum ditentukan (Draft)</span>}
                                        </p>

                                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                                            {proj.targetFinishDate && (
                                                <span className="flex items-center gap-1 font-medium">
                                                    <Calendar size={12} className="text-slate-400" />
                                                    Target Selesai: <b>{dayjs(proj.targetFinishDate).format('DD MMM YYYY')}</b>
                                                </span>
                                            )}
                                            <span className="flex items-center gap-1 font-medium">
                                                <TrendingUp size={12} className="text-blue-500" />
                                                {(proj.steps || []).length} Langkah Pekerjaan
                                            </span>
                                            {proj.createdByName && (
                                                <span className="flex items-center gap-1 font-medium">
                                                    <User size={12} className="text-slate-400" />
                                                    Dibuat oleh: <b>{proj.createdByName}</b>
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    {/* Accumulated Progress & Actions */}
                                    <div className="flex flex-col sm:flex-row sm:items-center gap-3 lg:min-w-[300px] justify-end">
                                        <div className="flex-1 sm:w-44">
                                            <div className="flex justify-between text-[11px] font-bold mb-1">
                                                <span className="text-slate-500">Akumulasi Progress</span>
                                                <span className={acc >= 100 ? 'text-emerald-600' : 'text-blue-600'}>{acc}%</span>
                                            </div>
                                            <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden border border-slate-200/70">
                                                <div
                                                    className={`h-full transition-all duration-300 ${acc >= 100 ? 'bg-emerald-500' : frameTheme.progressBar}`}
                                                    style={{ width: `${acc}%` }}
                                                />
                                            </div>
                                        </div>

                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <button
                                                type="button"
                                                disabled={Boolean(exportingKey)}
                                                onClick={() => handleExportProjects('excel', proj)}
                                                className="px-2.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-[11px] font-bold flex items-center gap-1 transition cursor-pointer disabled:opacity-50"
                                                title="Ekspor proyek ini ke Excel (.xlsx)"
                                            >
                                                {exportingKey === `proj-${proj.id}-excel` ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
                                                <span>Excel</span>
                                            </button>
                                            <button
                                                type="button"
                                                disabled={Boolean(exportingKey)}
                                                onClick={() => handleExportProjects('pdf', proj)}
                                                className="px-2.5 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-[11px] font-bold flex items-center gap-1 transition cursor-pointer disabled:opacity-50"
                                                title="Ekspor proyek ini ke PDF"
                                            >
                                                {exportingKey === `proj-${proj.id}-pdf` ? <Loader2 size={13} className="animate-spin" /> : <Printer size={13} />}
                                                <span>PDF</span>
                                            </button>
                                            {canEditProject && (
                                                <>
                                                    <button
                                                        type="button"
                                                        onClick={() => openEditProject(proj)}
                                                        className="p-2 bg-slate-100 hover:bg-blue-50 text-slate-600 hover:text-blue-700 rounded-xl transition cursor-pointer"
                                                        title="Edit Proyek, Langkah & Sub-Langkah"
                                                    >
                                                        <Edit3 size={15} />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleDeleteProject(proj.id)}
                                                        className="p-2 bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-600 rounded-xl transition cursor-pointer"
                                                        title="Hapus Proyek"
                                                    >
                                                        <Trash2 size={15} />
                                                    </button>
                                                </>
                                            )}
                                            <button
                                                type="button"
                                                onClick={() => toggleExpand(proj.id)}
                                                className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition ${
                                                    isExpanded
                                                        ? 'bg-indigo-600 text-white shadow-xs'
                                                        : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200'
                                                }`}
                                            >
                                                {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                                                <span>Langkah ({(proj.steps || []).length})</span>
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                {/* Steps List */}
                                {isExpanded && (
                                    <div className={`${frameTheme.divider} bg-slate-50/80 p-4 sm:p-5 space-y-3`}>
                                        {(proj.steps || []).length === 0 ? (
                                            <p className="text-xs text-slate-400 italic">Belum ada langkah pekerjaan yang ditambahkan.</p>
                                        ) : (
                                            proj.steps.map((step, sIdx) => {
                                                const stMeta = STEP_STATUS_BADGE[step.status] || STEP_STATUS_BADGE.ON_PROGRESS;
                                                const subSteps = Array.isArray(step.subSteps) ? step.subSteps : [];
                                                const hasSubSteps = subSteps.length > 0;
                                                const isStepExpanded = expandedStepIds.has(step.id);
                                                const canUpdateThisStep = !hasSubSteps && (canManageProject || Number(step.picUserId) === Number(user?.id));
                                                return (
                                                    <div key={step.id} className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-3">
                                                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                                                            <div
                                                                onClick={hasSubSteps ? () => toggleStepExpand(step.id) : undefined}
                                                                className={`space-y-1 flex-1 ${hasSubSteps ? 'cursor-pointer' : ''}`}
                                                            >
                                                                <div className="flex flex-wrap items-center gap-2">
                                                                    <span className="text-[11px] font-black text-slate-400 font-mono">
                                                                        {sIdx + 1}.
                                                                    </span>
                                                                    <span className="text-xs sm:text-sm font-bold text-slate-800">{step.title}</span>
                                                                    {(step.weightPercent || 0) > 0 && (
                                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                                                                            Bobot: {step.weightPercent}% (Kontribusi: {Math.round(((step.progressPercent || 0) / 100) * step.weightPercent)}%)
                                                                        </span>
                                                                    )}
                                                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${stMeta.cls}`}>
                                                                        {stMeta.label} ({step.progressPercent || 0}%)
                                                                    </span>
                                                                    {hasSubSteps && (
                                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                                                                            Otomatis dari {subSteps.length} sub-langkah
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                                                                    {!hasSubSteps ? (
                                                                        <span className="flex items-center gap-1">
                                                                            <User size={11} className="text-indigo-500" />
                                                                            PJ/PIC: <b className="text-slate-700">{step.picName || 'Belum ditentukan'}</b>
                                                                            {Number(step.picUserId) === Number(user?.id) && (
                                                                                <span className="ml-1 px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-indigo-100 text-indigo-700 border border-indigo-200">
                                                                                    PIC Anda
                                                                                </span>
                                                                            )}
                                                                        </span>
                                                                    ) : (() => {
                                                                        const subPics = [...new Set(subSteps.map((sb) => sb.picName).filter(Boolean))];
                                                                        return (
                                                                            <span className="flex items-center gap-1">
                                                                                <User size={11} className="text-indigo-500" />
                                                                                PJ Sub-Langkah: <b className="text-slate-700">{subPics.length > 0 ? subPics.join(', ') : 'Belum ditentukan'}</b>
                                                                            </span>
                                                                        );
                                                                    })()}
                                                                    <span className="flex items-center gap-1">
                                                                        <Calendar size={11} className="text-emerald-600" />
                                                                        Estimasi Mulai: <b>{step.estimatedStartDate ? dayjs(step.estimatedStartDate).format('DD MMM YYYY') : '-'}</b>
                                                                    </span>
                                                                    <span className="flex items-center gap-1">
                                                                        <Calendar size={11} className="text-amber-500" />
                                                                        Perkiraan Selesai: <b>{step.estimatedFinishDate ? dayjs(step.estimatedFinishDate).format('DD MMM YYYY') : '-'}</b>
                                                                    </span>
                                                                </div>
                                                                {!hasSubSteps && step.lastActivityNote && (
                                                                    <p className="text-xs text-slate-600 bg-slate-50 px-2.5 py-1.5 rounded-lg border border-slate-100 mt-1">
                                                                        <b>Catatan Pekan Ini:</b> {step.lastActivityNote}
                                                                    </p>
                                                                )}
                                                                {!hasSubSteps && renderLogHistory(
                                                                    (step.logs || []).filter((lg) => !lg.subStepId),
                                                                    `step-${step.id}`
                                                                )}
                                                            </div>

                                                            {(canUpdateThisStep || canManageProject || hasSubSteps) && (
                                                                <div className="flex flex-wrap items-center gap-2 shrink-0">
                                                                    {(canUpdateThisStep || canManageProject) && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => openStartDateModal('step', step)}
                                                                            className="px-3 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                                                                            title="Atur tanggal estimasi mulai kegiatan langkah ini"
                                                                        >
                                                                            <Calendar size={14} /> Estimasi Mulai
                                                                        </button>
                                                                    )}
                                                                    {canUpdateThisStep && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => openProgressModal('step', step)}
                                                                            className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs cursor-pointer shrink-0"
                                                                        >
                                                                            <CheckCircle2 size={14} /> Update Progress
                                                                        </button>
                                                                    )}
                                                                    {hasSubSteps && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => toggleStepExpand(step.id)}
                                                                            className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition ${
                                                                                isStepExpanded
                                                                                    ? 'bg-indigo-600 text-white shadow-xs'
                                                                                    : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200'
                                                                            }`}
                                                                        >
                                                                            {isStepExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                                                                            <span>Sub-Langkah ({subSteps.length})</span>
                                                                        </button>
                                                                    )}
                                                                    {!hasSubSteps && !canUpdateThisStep && (
                                                                        <span className="px-2.5 py-1.5 rounded-xl bg-slate-100 text-slate-500 text-[11px] font-semibold border border-slate-200 shrink-0">
                                                                            Hanya PJ/PIC
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            )}
                                                        </div>

                                                        {/* Sub-Steps */}
                                                        {hasSubSteps && isStepExpanded && (
                                                            <div className="pl-4 sm:pl-6 border-l-2 border-indigo-100 space-y-2">
                                                                {subSteps.map((sub, subIdx) => {
                                                                    const subMeta = STEP_STATUS_BADGE[sub.status] || STEP_STATUS_BADGE.ON_PROGRESS;
                                                                    const canUpdateSub = canManageProject || Number(sub.picUserId) === Number(user?.id);
                                                                    return (
                                                                        <div key={sub.id} className="bg-slate-50/80 rounded-xl border border-slate-200/80 p-3 flex flex-col md:flex-row md:items-center justify-between gap-2.5">
                                                                            <div className="space-y-1 flex-1">
                                                                                <div className="flex flex-wrap items-center gap-1.5">
                                                                                    <CornerDownRight size={13} className="text-indigo-400 shrink-0" />
                                                                                    <span className="text-[11px] font-bold text-slate-400 font-mono">{sIdx + 1}.{subIdx + 1}</span>
                                                                                    <span className="text-xs font-bold text-slate-800">{sub.title}</span>
                                                                                    {(sub.weightPercent || 0) > 0 && (
                                                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                                                                            Bobot: {sub.weightPercent}%
                                                                                        </span>
                                                                                    )}
                                                                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${subMeta.cls}`}>
                                                                                        {subMeta.label} ({sub.progressPercent || 0}%)
                                                                                    </span>
                                                                                    {Number(sub.picUserId) === Number(user?.id) && (
                                                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-700 border border-indigo-200">
                                                                                            PIC Anda
                                                                                        </span>
                                                                                    )}
                                                                                </div>
                                                                                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 pl-5">
                                                                                    <span className="flex items-center gap-1">
                                                                                        <User size={11} className="text-indigo-500" />
                                                                                        PJ/PIC: <b className="text-slate-700">{sub.picName || 'Belum ditentukan'}</b>
                                                                                    </span>
                                                                                    <span className="flex items-center gap-1">
                                                                                        <Calendar size={11} className="text-emerald-600" />
                                                                                        Estimasi Mulai: <b>{sub.estimatedStartDate ? dayjs(sub.estimatedStartDate).format('DD MMM YYYY') : '-'}</b>
                                                                                    </span>
                                                                                    <span className="flex items-center gap-1">
                                                                                        <Calendar size={11} className="text-amber-500" />
                                                                                        Perkiraan Selesai: <b>{sub.estimatedFinishDate ? dayjs(sub.estimatedFinishDate).format('DD MMM YYYY') : '-'}</b>
                                                                                    </span>
                                                                                </div>
                                                                                {sub.lastActivityNote && (
                                                                                    <p className="text-[11px] text-slate-600 bg-white px-2.5 py-1.5 rounded-lg border border-slate-200/70 ml-5">
                                                                                        <b>Catatan Pekan Ini:</b> {sub.lastActivityNote}
                                                                                    </p>
                                                                                )}
                                                                                {renderLogHistory(sub.logs || [], `sub-${sub.id}`, true)}
                                                                            </div>

                                                                            {canUpdateSub ? (
                                                                                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={() => openStartDateModal('subStep', sub)}
                                                                                        className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer shrink-0"
                                                                                        title="Atur tanggal estimasi mulai sub-langkah ini"
                                                                                    >
                                                                                        <Calendar size={13} /> Estimasi Mulai
                                                                                    </button>
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={() => openProgressModal('subStep', sub)}
                                                                                        className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 shadow-xs cursor-pointer shrink-0"
                                                                                    >
                                                                                        <CheckCircle2 size={13} /> Update Progress
                                                                                    </button>
                                                                                </div>
                                                                            ) : (
                                                                                <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-500 text-[11px] font-semibold border border-slate-200 shrink-0">
                                                                                    Hanya PJ/PIC
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                    );
                                                                })}
                                                            </div>
                                                        )}
                                                    </div>
                                                );
                                            })
                                        )}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}

            {/* Modal Tambah / Edit Proyek Tahunan (Kabid) */}
            {showProjectModal && (
                <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
                    <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden my-auto">
                        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                            <h3 className="text-base sm:text-lg font-extrabold text-slate-800">
                                {editingProject ? 'Edit Proyek Tahunan' : 'Tambah Proyek Tahunan Baru'}
                            </h3>
                            <button type="button" onClick={() => setShowProjectModal(false)} className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg">
                                <X size={18} />
                            </button>
                        </div>

                        <form noValidate onSubmit={(e) => handleSaveProject(e, false)} className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
                            <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 text-xs text-amber-800 leading-relaxed">
                                {projectForm.status === 'DRAFT' ? (
                                    <span>
                                        Proyek ini berstatus <strong>Draft</strong> (belum tampil ke PIC lain dan belum masuk rekap laporan pekanan). Klik <strong>Simpan Draft</strong> untuk menyimpan sementara, atau lengkapi tanggal target, PIC, serta bobot 100% lalu klik <strong>Simpan &amp; Aktifkan Proyek</strong>.
                                    </span>
                                ) : (
                                    <span>
                                        Tanggal target dan PIC belum ditentukan? Isi minimal <strong>Nama Proyek</strong> lalu klik <strong>Simpan Draft</strong> untuk melengkapinya nanti.
                                    </span>
                                )}
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Nama Proyek *</label>
                                <input
                                    type="text"
                                    value={projectForm.name}
                                    onChange={(e) => setProjectForm({ ...projectForm, name: e.target.value })}
                                    placeholder="Mis. Pengadaan Seragam / CCTV / Penataan Gudang"
                                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-blue-500"
                                />
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Target Proyek <span className="font-normal text-slate-400">(wajib saat proyek diaktifkan)</span></label>
                                <textarea
                                    rows={2}
                                    value={projectForm.target}
                                    onChange={(e) => setProjectForm({ ...projectForm, target: e.target.value })}
                                    placeholder="Uraikan target capaian proyek..."
                                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-blue-500"
                                />
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Target Selesai Proyek <span className="font-normal text-slate-400">(wajib saat proyek diaktifkan)</span></label>
                                    <input
                                        type="date"
                                        value={projectForm.targetFinishDate}
                                        onChange={(e) => setProjectForm({ ...projectForm, targetFinishDate: e.target.value })}
                                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-blue-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Status Proyek</label>
                                    <select
                                        value={projectForm.status}
                                        onChange={(e) => setProjectForm({ ...projectForm, status: e.target.value })}
                                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold outline-none focus:ring-2 focus:ring-blue-500"
                                    >
                                        <option value="DRAFT">Draft (Belum Final)</option>
                                        <option value="ON_PROGRESS">On Progress</option>
                                        <option value="SELESAI">Selesai</option>
                                        <option value="DITUNDA">Ditunda</option>
                                    </select>
                                </div>
                            </div>

                            {/* Steps & Sub-Steps */}
                            <div className="space-y-2.5 pt-2 border-t border-slate-100">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div>
                                        <label className="text-xs font-bold text-slate-700 uppercase block">Langkah Pekerjaan &amp; Sub-Langkah</label>
                                        <span className="text-[11px] text-slate-400">Tarik ikon <span className="font-mono font-bold">⋮⋮</span> untuk memindahkan urutan langkah atau memindahkan sub-langkah.</span>
                                    </div>
                                    {totalStepWeightBadge}
                                </div>

                                {projectForm.steps.map((st, idx) => {
                                    const subSteps = st.subSteps || [];
                                    const hasSubSteps = subSteps.length > 0;
                                    const isDraggingThisStep = dragState?.kind === 'step' && dragState.stepIdx === idx;
                                    const isStepDropHere = dropTarget?.kind === 'step' && dropTarget.stepIdx === idx && !isDraggingThisStep;
                                    const isSubDropOnStep = dropTarget?.kind === 'stepSubList' && dropTarget.stepIdx === idx;
                                    return (
                                        <div
                                            key={st._key || st.id || idx}
                                            data-step-card
                                            onDragOver={(e) => {
                                                const active = dragStateRef.current;
                                                if (!active) return;
                                                if (active.kind === 'step' && active.stepIdx !== idx) {
                                                    e.preventDefault();
                                                    e.dataTransfer.dropEffect = 'move';
                                                    setDropTarget({ kind: 'step', stepIdx: idx });
                                                } else if (active.kind === 'subStep' && active.stepIdx !== idx) {
                                                    e.preventDefault();
                                                    e.dataTransfer.dropEffect = 'move';
                                                    setDropTarget({ kind: 'stepSubList', stepIdx: idx });
                                                }
                                            }}
                                            onDrop={(e) => {
                                                const active = dragStateRef.current;
                                                if (!active) return;
                                                e.preventDefault();
                                                if (active.kind === 'step') {
                                                    handleMoveStep(active.stepIdx, idx);
                                                } else if (active.kind === 'subStep') {
                                                    handleMoveSubStep(active.stepIdx, active.subIdx, idx, null);
                                                }
                                                clearDndState();
                                            }}
                                            className={`p-3 rounded-xl space-y-2.5 border transition-all ${
                                                isDraggingThisStep
                                                    ? 'bg-blue-50/40 border-blue-300 opacity-55'
                                                    : isStepDropHere
                                                        ? 'bg-blue-50/70 border-blue-500 ring-2 ring-blue-300'
                                                        : isSubDropOnStep
                                                            ? 'bg-indigo-50/50 border-indigo-400 ring-2 ring-indigo-200'
                                                            : 'bg-slate-50 border-slate-200'
                                            }`}
                                        >
                                            <div className="flex items-center gap-2">
                                                <span
                                                    draggable
                                                    onDragStart={(e) => {
                                                        const cardEl = e.currentTarget.closest('[data-step-card]');
                                                        if (cardEl && e.dataTransfer.setDragImage) {
                                                            e.dataTransfer.setDragImage(cardEl, 24, 24);
                                                        }
                                                        e.dataTransfer.effectAllowed = 'move';
                                                        e.dataTransfer.setData('text/plain', `step:${idx}`);
                                                        const next = { kind: 'step', stepIdx: idx };
                                                        dragStateRef.current = next;
                                                        setDragState(next);
                                                    }}
                                                    onDragEnd={clearDndState}
                                                    title="Tarik untuk memindahkan urutan langkah ini"
                                                    className="p-1 -ml-1 text-slate-400 hover:text-blue-600 hover:bg-white rounded cursor-grab active:cursor-grabbing shrink-0"
                                                >
                                                    <GripVertical size={15} />
                                                </span>
                                                <span className="text-xs font-black text-slate-400 font-mono">{idx + 1}.</span>
                                                <input
                                                    type="text"
                                                    placeholder="Nama langkah pekerjaan..."
                                                    value={st.title}
                                                    onChange={(e) => handleStepFieldChange(idx, 'title', e.target.value)}
                                                    className="flex-1 px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold outline-none focus:ring-2 focus:ring-blue-500"
                                                />
                                                <div className="flex items-center gap-1 shrink-0" title="Bobot persentase langkah ini terhadap proyek (mis. 30)">
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        max="100"
                                                        placeholder="Bobot"
                                                        value={st.weightPercent || ''}
                                                        onChange={(e) => handleStepFieldChange(idx, 'weightPercent', e.target.value)}
                                                        className="w-16 px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold text-center outline-none focus:ring-2 focus:ring-blue-500"
                                                    />
                                                    <span className="text-[11px] font-bold text-slate-500">%</span>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => handleRemoveStepRow(idx)}
                                                    className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg cursor-pointer"
                                                >
                                                    <Trash2 size={14} />
                                                </button>
                                            </div>

                                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                                {hasSubSteps ? (
                                                    <div className="px-3 py-1.5 bg-indigo-50/70 border border-indigo-200 rounded-lg text-[11px] font-semibold text-indigo-700 flex items-center">
                                                        PIC Staff diatur di Sub-Langkah ({subSteps.length})
                                                    </div>
                                                ) : (
                                                    <select
                                                        value={st.picUserId}
                                                        onChange={(e) => handleStepFieldChange(idx, 'picUserId', e.target.value)}
                                                        className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold outline-none"
                                                    >
                                                        <option value="">-- Pilih PIC Langkah --</option>
                                                        {staffList.map((u) => (
                                                            <option key={u.id} value={u.id}>
                                                                {u.name || u.username} {u.position ? `(${u.position})` : ''}
                                                            </option>
                                                        ))}
                                                    </select>
                                                )}
                                                <div>
                                                    <label className="block text-[10px] font-bold text-emerald-700 uppercase mb-0.5">Estimasi Mulai</label>
                                                    <input
                                                        type="date"
                                                        max={st.estimatedFinishDate || projectForm.targetFinishDate || undefined}
                                                        value={st.estimatedStartDate || ''}
                                                        onChange={(e) => handleStepFieldChange(idx, 'estimatedStartDate', e.target.value)}
                                                        title="Estimasi Mulai Kegiatan Langkah"
                                                        className={`w-full px-3 py-1.5 bg-white border rounded-lg text-xs outline-none ${
                                                            st.estimatedStartDate && st.estimatedFinishDate && st.estimatedStartDate > st.estimatedFinishDate
                                                                ? 'border-rose-400 bg-rose-50 text-rose-700'
                                                                : 'border-slate-200'
                                                        }`}
                                                    />
                                                </div>
                                                <div>
                                                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Target Selesai *</label>
                                                    <input
                                                        type="date"
                                                        required
                                                        max={projectForm.targetFinishDate || undefined}
                                                        value={st.estimatedFinishDate}
                                                        onChange={(e) => handleStepFieldChange(idx, 'estimatedFinishDate', e.target.value)}
                                                        title="Target Tanggal Selesai Langkah (maksimal tanggal target proyek)"
                                                        className={`w-full px-3 py-1.5 bg-white border rounded-lg text-xs outline-none ${
                                                            projectForm.targetFinishDate && st.estimatedFinishDate && st.estimatedFinishDate > projectForm.targetFinishDate
                                                                ? 'border-rose-400 bg-rose-50 text-rose-700'
                                                                : 'border-slate-200'
                                                        }`}
                                                    />
                                                    {projectForm.targetFinishDate && st.estimatedFinishDate && st.estimatedFinishDate > projectForm.targetFinishDate && (
                                                        <p className="text-[10px] text-rose-600 font-bold mt-0.5">
                                                            Melebihi target proyek ({projectForm.targetFinishDate})
                                                        </p>
                                                    )}
                                                </div>
                                            </div>

                                            {/* Sub-Step Rows */}
                                            {hasSubSteps && (
                                                <div className="pl-4 border-l-2 border-indigo-200 space-y-2 pt-1">
                                                    <div className="flex items-center justify-between">
                                                        <span className="text-[10px] font-bold text-indigo-700 uppercase">Sub-Langkah</span>
                                                        {(() => {
                                                            const subTotal = subSteps.reduce((acc, sub) => acc + (parseInt(sub.weightPercent, 10) || 0), 0);
                                                            return (
                                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                                                    subTotal === 100
                                                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                                        : 'bg-rose-50 text-rose-700 border-rose-200'
                                                                }`}>
                                                                    Bobot Sub-Langkah: {subTotal}% / 100%
                                                                </span>
                                                            );
                                                        })()}
                                                    </div>
                                                    {subSteps.map((sub, sIdx) => {
                                                        const isDraggingSub = dragState?.kind === 'subStep' && dragState.stepIdx === idx && dragState.subIdx === sIdx;
                                                        const isSubDropHere = dropTarget?.kind === 'subStep' && dropTarget.stepIdx === idx && dropTarget.subIdx === sIdx && !isDraggingSub;
                                                        return (
                                                        <div
                                                            key={sub._key || sub.id || sIdx}
                                                            data-substep-row
                                                            onDragOver={(e) => {
                                                                const active = dragStateRef.current;
                                                                if (!active || active.kind !== 'subStep') return;
                                                                if (active.stepIdx === idx && active.subIdx === sIdx) return;
                                                                e.preventDefault();
                                                                e.stopPropagation();
                                                                e.dataTransfer.dropEffect = 'move';
                                                                setDropTarget({ kind: 'subStep', stepIdx: idx, subIdx: sIdx });
                                                            }}
                                                            onDrop={(e) => {
                                                                const active = dragStateRef.current;
                                                                if (!active || active.kind !== 'subStep') return;
                                                                e.preventDefault();
                                                                e.stopPropagation();
                                                                handleMoveSubStep(active.stepIdx, active.subIdx, idx, sIdx);
                                                                clearDndState();
                                                            }}
                                                            className={`p-2.5 rounded-lg space-y-1.5 border transition-all ${
                                                                isDraggingSub
                                                                    ? 'bg-indigo-50/40 border-indigo-300 opacity-55'
                                                                    : isSubDropHere
                                                                        ? 'bg-indigo-50 border-indigo-500 ring-2 ring-indigo-300'
                                                                        : 'bg-white border-indigo-100'
                                                            }`}
                                                        >
                                                            <div className="flex items-center gap-2">
                                                                <span
                                                                    draggable
                                                                    onDragStart={(e) => {
                                                                        e.stopPropagation();
                                                                        const rowEl = e.currentTarget.closest('[data-substep-row]');
                                                                        if (rowEl && e.dataTransfer.setDragImage) {
                                                                            e.dataTransfer.setDragImage(rowEl, 24, 18);
                                                                        }
                                                                        e.dataTransfer.effectAllowed = 'move';
                                                                        e.dataTransfer.setData('text/plain', `subStep:${idx}:${sIdx}`);
                                                                        const next = { kind: 'subStep', stepIdx: idx, subIdx: sIdx };
                                                                        dragStateRef.current = next;
                                                                        setDragState(next);
                                                                    }}
                                                                    onDragEnd={clearDndState}
                                                                    title="Tarik untuk memindahkan sub-langkah ini (bisa ke langkah lain)"
                                                                    className="p-0.5 -ml-0.5 text-indigo-300 hover:text-indigo-600 hover:bg-indigo-50 rounded cursor-grab active:cursor-grabbing shrink-0"
                                                                >
                                                                    <GripVertical size={13} />
                                                                </span>
                                                                <CornerDownRight size={12} className="text-indigo-400 shrink-0" />
                                                                <span className="text-[11px] font-bold text-slate-400 font-mono">{idx + 1}.{sIdx + 1}</span>
                                                                <input
                                                                    type="text"
                                                                    placeholder="Nama sub-langkah..."
                                                                    value={sub.title}
                                                                    onChange={(e) => handleSubStepFieldChange(idx, sIdx, 'title', e.target.value)}
                                                                    className="flex-1 px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs outline-none focus:ring-2 focus:ring-indigo-500"
                                                                />
                                                                <div className="flex items-center gap-1 shrink-0" title="Bobot persentase sub-langkah terhadap langkah ini">
                                                                    <input
                                                                        type="number"
                                                                        min="0"
                                                                        max="100"
                                                                        placeholder="Bobot"
                                                                        value={sub.weightPercent || ''}
                                                                        onChange={(e) => handleSubStepFieldChange(idx, sIdx, 'weightPercent', e.target.value)}
                                                                        className="w-14 px-2 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-center outline-none focus:ring-2 focus:ring-indigo-500"
                                                                    />
                                                                    <span className="text-[11px] font-bold text-slate-500">%</span>
                                                                </div>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleRemoveSubStepRow(idx, sIdx)}
                                                                    className="p-1 text-rose-500 hover:bg-rose-50 rounded cursor-pointer"
                                                                >
                                                                    <Trash2 size={13} />
                                                                </button>
                                                            </div>
                                                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pl-5">
                                                                <select
                                                                    value={sub.picUserId}
                                                                    onChange={(e) => handleSubStepFieldChange(idx, sIdx, 'picUserId', e.target.value)}
                                                                    className="px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold outline-none"
                                                                >
                                                                    <option value="">-- Pilih PIC Sub-Langkah --</option>
                                                                    {staffList.map((u) => (
                                                                        <option key={u.id} value={u.id}>
                                                                            {u.name || u.username} {u.position ? `(${u.position})` : ''}
                                                                        </option>
                                                                    ))}
                                                                </select>
                                                                <div>
                                                                    <label className="block text-[10px] font-bold text-emerald-700 uppercase mb-0.5">Estimasi Mulai</label>
                                                                    <input
                                                                        type="date"
                                                                        max={sub.estimatedFinishDate || st.estimatedFinishDate || projectForm.targetFinishDate || undefined}
                                                                        value={sub.estimatedStartDate || ''}
                                                                        onChange={(e) => handleSubStepFieldChange(idx, sIdx, 'estimatedStartDate', e.target.value)}
                                                                        title="Estimasi Mulai Sub-Langkah"
                                                                        className={`w-full px-2.5 py-1 bg-slate-50 border rounded-lg text-xs outline-none ${
                                                                            sub.estimatedStartDate && sub.estimatedFinishDate && sub.estimatedStartDate > sub.estimatedFinishDate
                                                                                ? 'border-rose-400 bg-rose-50 text-rose-700'
                                                                                : 'border-slate-200'
                                                                        }`}
                                                                    />
                                                                </div>
                                                                <div>
                                                                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Target Selesai *</label>
                                                                    <input
                                                                        type="date"
                                                                        required
                                                                        max={st.estimatedFinishDate || projectForm.targetFinishDate || undefined}
                                                                        value={sub.estimatedFinishDate}
                                                                        onChange={(e) => handleSubStepFieldChange(idx, sIdx, 'estimatedFinishDate', e.target.value)}
                                                                        title="Target Tanggal Selesai Sub-Langkah (maksimal tanggal langkah induk)"
                                                                        className={`w-full px-2.5 py-1 bg-slate-50 border rounded-lg text-xs outline-none ${
                                                                            st.estimatedFinishDate && sub.estimatedFinishDate && sub.estimatedFinishDate > st.estimatedFinishDate
                                                                                ? 'border-rose-400 bg-rose-50 text-rose-700'
                                                                                : 'border-slate-200'
                                                                        }`}
                                                                    />
                                                                    {st.estimatedFinishDate && sub.estimatedFinishDate && sub.estimatedFinishDate > st.estimatedFinishDate && (
                                                                        <p className="text-[10px] text-rose-600 font-bold mt-0.5">
                                                                            Melebihi langkah induk ({st.estimatedFinishDate})
                                                                        </p>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        </div>
                                                        );
                                                    })}
                                                </div>
                                            )}

                                            {/* Tombol Tambah Sub-Langkah di bagian bawah langkah */}
                                            <div className={`flex justify-start ${hasSubSteps ? 'pl-4' : ''}`}>
                                                <button
                                                    type="button"
                                                    onClick={() => handleAddSubStepRow(idx)}
                                                    className="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                                                    title="Tambah Sub-Langkah di bawah langkah ini"
                                                >
                                                    <Plus size={12} /> Tambah Sub-Langkah
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })}

                                {/* Tombol Tambah Langkah di bagian bawah daftar langkah */}
                                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                    {totalStepWeightBadge}
                                    <button
                                        type="button"
                                        onClick={handleAddStepRow}
                                        className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer"
                                    >
                                        <Plus size={13} /> Tambah Langkah
                                    </button>
                                </div>
                            </div>

                            {projectFormError && (
                                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700">
                                    {projectFormError}
                                </div>
                            )}

                            <div className="pt-3 border-t border-slate-100 flex flex-wrap justify-end gap-2">
                                <button
                                    type="button"
                                    onClick={() => setShowProjectModal(false)}
                                    className="px-4 py-2 bg-white border border-slate-200 text-slate-600 rounded-xl text-xs font-bold cursor-pointer"
                                >
                                    Batal
                                </button>
                                <button
                                    type="button"
                                    disabled={savingProject}
                                    onClick={() => handleSaveProject(null, true)}
                                    className="px-4 py-2 bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-800 rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                                    title="Simpan sementara meski tanggal target dan PIC belum ditentukan"
                                >
                                    {savingProject ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                                    <span>Simpan Draft</span>
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingProject}
                                    className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                                >
                                    {savingProject ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                                    <span>{projectForm.status === 'DRAFT' ? 'Simpan & Aktifkan Proyek' : 'Simpan Proyek'}</span>
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Modal Quick Estimasi Mulai Kegiatan Langkah / Sub-Langkah */}
            {startDateTarget && (
                <div className="fixed inset-0 z-[85] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
                    <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-sm overflow-hidden">
                        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                            <div>
                                <h3 className="text-sm sm:text-base font-extrabold text-slate-800">
                                    Atur Estimasi Mulai Kegiatan
                                </h3>
                                <p className="text-xs text-slate-500 mt-0.5">{startDateTarget.item.title}</p>
                            </div>
                            <button type="button" onClick={() => setStartDateTarget(null)} className="p-1.5 text-slate-400 hover:text-slate-700">
                                <X size={18} />
                            </button>
                        </div>

                        <form onSubmit={handleSaveStartDate} className="p-5 space-y-4">
                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1.5">
                                    Tanggal Estimasi Mulai
                                </label>
                                <input
                                    type="date"
                                    required
                                    max={startDateTarget.item.estimatedFinishDate ? dayjs(startDateTarget.item.estimatedFinishDate).format('YYYY-MM-DD') : undefined}
                                    value={startDateValue}
                                    onChange={(e) => setStartDateValue(e.target.value)}
                                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold outline-none focus:ring-2 focus:ring-emerald-500"
                                />
                                {startDateTarget.item.estimatedFinishDate && (
                                    <p className="text-[11px] text-slate-500 mt-1.5">
                                        Target selesai langkah ini: <b>{dayjs(startDateTarget.item.estimatedFinishDate).format('DD MMM YYYY')}</b>
                                    </p>
                                )}
                            </div>

                            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => setStartDateTarget(null)}
                                    className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-bold text-slate-600 cursor-pointer"
                                >
                                    Batal
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingStartDate}
                                    className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                                >
                                    {savingStartDate ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                                    <span>Simpan Tanggal</span>
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Modal Update Progress Langkah / Sub-Langkah (PIC) */}
            {updatingTarget && (
                <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
                    <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md max-h-[90vh] flex flex-col overflow-hidden my-auto">
                        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
                            <div>
                                <h3 className="text-base font-extrabold text-slate-800">
                                    {updatingTarget.type === 'subStep' ? 'Update Progress Sub-Langkah' : 'Update Progress Langkah'}
                                </h3>
                                <p className="text-xs text-slate-500 mt-0.5">{updatingTarget.item.title}</p>
                            </div>
                            <button type="button" onClick={() => setUpdatingTarget(null)} className="p-1.5 text-slate-400 hover:text-slate-700">
                                <X size={18} />
                            </button>
                        </div>

                        <form onSubmit={handleSaveProgress} className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
                            <div>
                                <div className="flex items-center justify-between gap-2 text-xs font-bold text-slate-700 mb-2">
                                    <span>Progress (%) — bisa ketik atau geser per 1%</span>
                                    <div className="flex items-center gap-1">
                                        <input
                                            type="number"
                                            min="0"
                                            max="100"
                                            step="1"
                                            value={progressForm.progressPercent}
                                            onChange={(e) => handleProgressPercentChange(e.target.value)}
                                            onBlur={() => {
                                                if (progressForm.progressPercent === '') handleProgressPercentChange(0);
                                            }}
                                            className="w-16 px-2 py-1 text-center text-xs font-black text-blue-700 bg-blue-50 border border-blue-300 rounded-lg outline-none focus:ring-2 focus:ring-blue-500"
                                        />
                                        <span className="text-blue-700 font-black">%</span>
                                    </div>
                                </div>
                                <input
                                    type="range"
                                    min="0"
                                    max="100"
                                    step="1"
                                    value={parseInt(progressForm.progressPercent, 10) || 0}
                                    onChange={(e) => handleProgressPercentChange(e.target.value)}
                                    className="w-full accent-blue-600 cursor-pointer"
                                />
                                <div className="flex items-center justify-between gap-1 mt-1.5">
                                    <div className="flex items-center gap-1 text-[10px] text-slate-400">
                                        <span>0%</span>
                                        <span>• 50% •</span>
                                        <span>100%</span>
                                    </div>
                                    <div className="flex items-center gap-1">
                                        {[-5, -1, 1, 2, 5].map((delta) => (
                                            <button
                                                key={delta}
                                                type="button"
                                                onClick={() => adjustProgressBy(delta)}
                                                className="px-1.5 py-0.5 rounded border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 text-[10px] font-bold text-slate-700 cursor-pointer"
                                            >
                                                {delta > 0 ? `+${delta}%` : `${delta}%`}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Status</label>
                                <select
                                    value={progressForm.status}
                                    onChange={(e) => handleProgressStatusChange(e.target.value)}
                                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none"
                                >
                                    <option value="BELUM_MULAI">Belum Mulai</option>
                                    <option value="ON_PROGRESS">On Progress</option>
                                    <option value="SELESAI">Selesai (100%)</option>
                                    <option value="DITUNDA">Ditunda</option>
                                </select>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Kegiatan / Progress Harian</label>
                                <textarea
                                    rows={3}
                                    required
                                    value={progressForm.activityNote}
                                    onChange={(e) => setProgressForm({ ...progressForm, activityNote: e.target.value })}
                                    placeholder="Jelaskan progress atau kegiatan yang sudah dikerjakan hari ini..."
                                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:ring-2 focus:ring-blue-500"
                                />
                            </div>

                            <div>
                                <div className="flex items-center justify-between mb-1">
                                    <label className="block text-xs font-bold text-slate-600 uppercase">
                                        Lampiran Foto Harian (Opsional, Maks. 10)
                                    </label>
                                    {(progressForm.photos || []).length > 0 && (
                                        <span className="text-[11px] font-bold text-blue-600">
                                            {progressForm.photos.length} foto dipilih
                                        </span>
                                    )}
                                </div>
                                <label className="border-2 border-dashed border-slate-300 rounded-xl p-3 flex items-center justify-center gap-2 cursor-pointer hover:bg-slate-50 text-xs font-bold text-slate-600">
                                    <Camera size={16} />
                                    <span className="truncate">
                                        {(progressForm.photos || []).length > 0
                                            ? 'Tambah Foto Lainnya (Bisa pilih beberapa sekaligus)'
                                            : 'Pilih / Ambil Beberapa Foto Progress Hari Ini'}
                                    </span>
                                    <input
                                        type="file"
                                        accept="image/*"
                                        multiple
                                        className="hidden"
                                        onChange={(e) => {
                                            handleAddProgressPhotos(e.target.files);
                                            e.target.value = '';
                                        }}
                                    />
                                </label>
                                {(progressForm.photos || []).length > 0 && (
                                    <div className="mt-2.5 grid grid-cols-3 sm:grid-cols-4 gap-2">
                                        {progressForm.photos.map((ph, idx) => (
                                            <div key={`${ph.name}-${idx}`} className="relative group">
                                                <img
                                                    src={ph.previewUrl}
                                                    alt={`Preview ${idx + 1}`}
                                                    className="w-full h-20 rounded-xl object-cover border border-slate-200"
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() => handleRemoveProgressPhoto(idx)}
                                                    className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-rose-600 text-white flex items-center justify-center shadow cursor-pointer"
                                                    title="Hapus foto ini"
                                                >
                                                    <X size={11} />
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                )}
                                <p className="text-[10px] text-slate-400 mt-1.5">
                                    Bisa melampirkan lebih dari 1 foto. Tersimpan pada riwayat harian proyek, Laporan Harian staf, dan lampiran laporan pekanan.
                                </p>
                            </div>

                            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => setUpdatingTarget(null)}
                                    className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-bold text-slate-600 cursor-pointer"
                                >
                                    Batal
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingProgress}
                                    className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                                >
                                    {savingProgress ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                                    <span>Simpan Progress</span>
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Template Excel & Import Modal */}
            {showImportModal && (
                <ProjectImportTemplateModal
                    staffList={staffList}
                    onClose={() => setShowImportModal(false)}
                    onImported={async () => {
                        setShowImportModal(false);
                        await fetchProjects();
                    }}
                />
            )}
        </div>
    );
}
