import { useState, useEffect, useCallback } from 'react';
import {
    FolderKanban, Plus, Edit3, Trash2, CheckCircle2, User,
    Calendar, Loader2, Save, X, ChevronDown, ChevronUp, TrendingUp, CornerDownRight
} from 'lucide-react';
import dayjs from 'dayjs';
import api from '../../../lib/axios';

const STEP_STATUS_BADGE = {
    BELUM_MULAI: { label: 'Belum Mulai', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
    ON_PROGRESS: { label: 'On Progress', cls: 'bg-blue-100 text-blue-700 border-blue-200' },
    SELESAI: { label: 'Selesai', cls: 'bg-emerald-100 text-emerald-700 border-emerald-200' },
    DITUNDA: { label: 'Ditunda', cls: 'bg-amber-100 text-amber-800 border-amber-200' }
};

export default function AnnualProjectsTab({ user = {}, staffList = [] }) {
    const posLower = (user?.position || '').toLowerCase();
    const fallbackCanManage = ['SUPER_ADMIN', 'KABID_SARPRAS'].includes(user?.role) ||
        posLower.includes('kepala bidang sarana') ||
        posLower.includes('kabid sarpras');
    const [projects, setProjects] = useState([]);
    const [canManage, setCanManage] = useState(fallbackCanManage);
    const [loading, setLoading] = useState(true);
    const [expandedIds, setExpandedIds] = useState(new Set());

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
        activityNote: ''
    });
    const [savingProgress, setSavingProgress] = useState(false);

    const fetchProjects = useCallback(async () => {
        setLoading(true);
        try {
            const res = await api.get('/weekly-sarana/projects');
            const list = res.data?.projects || [];
            setProjects(list);
            setCanManage(Boolean(res.data?.canManage));
            const autoExp = new Set();
            list.forEach((p) => {
                if (p.isAssignedPic || list.length <= 3) autoExp.add(p.id);
            });
            setExpandedIds(autoExp);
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

    const openCreateProject = () => {
        setEditingProject(null);
        setProjectFormError('');
        setProjectForm({
            name: '',
            target: '',
            targetFinishDate: '',
            status: 'ON_PROGRESS',
            steps: [{ title: '', picUserId: '', picName: '', estimatedFinishDate: '', weightPercent: 0, progressPercent: 0, status: 'BELUM_MULAI', subSteps: [] }]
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
                id: s.id,
                title: s.title || '',
                picUserId: s.picUserId ? String(s.picUserId) : '',
                picName: s.picName || '',
                estimatedFinishDate: s.estimatedFinishDate ? dayjs(s.estimatedFinishDate).format('YYYY-MM-DD') : '',
                weightPercent: s.weightPercent || 0,
                progressPercent: s.progressPercent || 0,
                status: s.status || 'ON_PROGRESS',
                subSteps: (s.subSteps || []).map((sub) => ({
                    id: sub.id,
                    title: sub.title || '',
                    picUserId: sub.picUserId ? String(sub.picUserId) : '',
                    picName: sub.picName || '',
                    estimatedFinishDate: sub.estimatedFinishDate ? dayjs(sub.estimatedFinishDate).format('YYYY-MM-DD') : '',
                    weightPercent: sub.weightPercent || 0,
                    progressPercent: sub.progressPercent || 0,
                    status: sub.status || 'ON_PROGRESS'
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
                { title: '', picUserId: '', picName: '', estimatedFinishDate: '', weightPercent: 0, progressPercent: 0, status: 'BELUM_MULAI', subSteps: [] }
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
                    { title: '', picUserId: '', picName: '', estimatedFinishDate: '', weightPercent: 0, progressPercent: 0, status: 'BELUM_MULAI' }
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

    const handleSaveProject = async (e) => {
        e.preventDefault();
        if (savingProject) return;
        setProjectFormError('');

        const projDate = projectForm.targetFinishDate;
        if (!projDate) {
            setProjectFormError('Target tanggal selesai proyek wajib diisi.');
            return;
        }

        const validSteps = (projectForm.steps || []).filter((s) => s && String(s.title || '').trim());
        if (validSteps.length === 0) {
            setProjectFormError('Minimal harus ada 1 langkah pekerjaan.');
            return;
        }

        let totalStepWeight = 0;
        for (const st of validSteps) {
            const stName = String(st.title).trim();
            totalStepWeight += parseInt(st.weightPercent || 0, 10) || 0;
            if (!st.estimatedFinishDate) {
                setProjectFormError(`Tanggal target langkah "${stName}" wajib diisi.`);
                return;
            }
            if (st.estimatedFinishDate > projDate) {
                setProjectFormError(`Tanggal langkah "${stName}" (${st.estimatedFinishDate}) tidak boleh melebihi target selesai proyek (${projDate}).`);
                return;
            }
            const validSubs = (st.subSteps || []).filter((sub) => sub && String(sub.title || '').trim());
            if (validSubs.length > 0) {
                let totalSubWeight = 0;
                for (const sub of validSubs) {
                    const subName = String(sub.title).trim();
                    totalSubWeight += parseInt(sub.weightPercent || 0, 10) || 0;
                    if (!sub.estimatedFinishDate) {
                        setProjectFormError(`Tanggal target sub-langkah "${subName}" wajib diisi.`);
                        return;
                    }
                    if (sub.estimatedFinishDate > st.estimatedFinishDate) {
                        setProjectFormError(`Tanggal sub-langkah "${subName}" (${sub.estimatedFinishDate}) tidak boleh melebihi target langkah induk "${stName}" (${st.estimatedFinishDate}).`);
                        return;
                    }
                }
                if (totalSubWeight !== 100) {
                    setProjectFormError(`Total bobot sub-langkah pada "${stName}" harus tepat 100% (saat ini ${totalSubWeight}%).`);
                    return;
                }
            }
        }
        if (totalStepWeight !== 100) {
            setProjectFormError(`Total bobot seluruh langkah proyek harus tepat 100% (saat ini ${totalStepWeight}%).`);
            return;
        }

        setSavingProject(true);
        try {
            if (editingProject) {
                await api.put(`/weekly-sarana/projects/${editingProject.id}`, projectForm);
            } else {
                await api.post('/weekly-sarana/projects', projectForm);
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
            activityNote: item.lastActivityNote || ''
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
            await api.put(endpoint, progressForm);
            setUpdatingTarget(null);
            await fetchProjects();
        } catch (err) {
            alert(err.response?.data?.error || 'Gagal menyimpan progress.');
        } finally {
            setSavingProgress(false);
        }
    };

    return (
        <div className="space-y-4">
            {/* Header Banner */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                    <h2 className="text-base sm:text-lg font-black text-slate-800 flex items-center gap-2">
                        <FolderKanban size={20} className="text-blue-600" />
                        Proyek Tahunan Bidang Sarana
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                        Kepala Bidang mengatur proyek, langkah, dan sub-langkah. Jika sebuah langkah memiliki sub-langkah, PIC staff ditunjuk di tingkat sub-langkah dan persentase langkah otomatis terakumulasi dari rata-rata sub-langkahnya.
                    </p>
                </div>
                {canManage && (
                    <button
                        type="button"
                        onClick={openCreateProject}
                        className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm cursor-pointer shrink-0"
                    >
                        <Plus size={15} /> Tambah Proyek Tahunan
                    </button>
                )}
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
                        {canManage
                            ? 'Belum ada Proyek Tahunan yang terdaftar.'
                            : 'Belum ada tugas Proyek Tahunan yang ditugaskan kepada Anda sebagai PIC.'}
                    </p>
                    {canManage && (
                        <p className="text-xs text-slate-400">Klik tombol <b>Tambah Proyek Tahunan</b> di atas untuk mulai membuat proyek &amp; langkah kerja.</p>
                    )}
                </div>
            ) : (
                <div className="space-y-3">
                    {projects.map((proj, pIdx) => {
                        const isExpanded = expandedIds.has(proj.id);
                        const acc = proj.accumulatedProgress || 0;
                        return (
                            <div key={proj.id} className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
                                <div className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                                    <div className="space-y-1.5 flex-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="px-2 py-0.5 rounded-lg bg-blue-50 text-blue-700 text-[11px] font-black font-mono">
                                                #{pIdx + 1}
                                            </span>
                                            <h3 className="text-sm sm:text-base font-extrabold text-slate-800">{proj.name}</h3>
                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                                proj.status === 'SELESAI' || acc >= 100
                                                    ? 'bg-emerald-100 text-emerald-700 border-emerald-200'
                                                    : proj.status === 'DITUNDA'
                                                        ? 'bg-amber-100 text-amber-800 border-amber-200'
                                                        : 'bg-blue-100 text-blue-700 border-blue-200'
                                            }`}>
                                                {proj.status === 'SELESAI' || acc >= 100 ? 'Selesai' : proj.status === 'DITUNDA' ? 'Ditunda' : 'On Progress'}
                                            </span>
                                            {proj.isAssignedPic && (
                                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-700 border border-indigo-200">
                                                    PIC Anda
                                                </span>
                                            )}
                                        </div>

                                        <p className="text-xs text-slate-600 leading-relaxed">
                                            <span className="font-bold text-slate-700">Target:</span> {proj.target}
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
                                                    className={`h-full transition-all duration-300 ${acc >= 100 ? 'bg-emerald-500' : 'bg-blue-600'}`}
                                                    style={{ width: `${acc}%` }}
                                                />
                                            </div>
                                        </div>

                                        <div className="flex items-center gap-1.5">
                                            {canManage && (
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
                                                className="px-3 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer"
                                            >
                                                {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                                                <span>{isExpanded ? 'Tutup' : 'Langkah'}</span>
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                {/* Steps List */}
                                {isExpanded && (
                                    <div className="border-t border-slate-100 bg-slate-50/70 p-4 sm:p-5 space-y-3">
                                        {(proj.steps || []).length === 0 ? (
                                            <p className="text-xs text-slate-400 italic">Belum ada langkah pekerjaan yang ditambahkan.</p>
                                        ) : (
                                            proj.steps.map((step, sIdx) => {
                                                const stMeta = STEP_STATUS_BADGE[step.status] || STEP_STATUS_BADGE.ON_PROGRESS;
                                                const subSteps = Array.isArray(step.subSteps) ? step.subSteps : [];
                                                const hasSubSteps = subSteps.length > 0;
                                                const canUpdateThisStep = !hasSubSteps && (canManage || Number(step.picUserId) === Number(user?.id));
                                                return (
                                                    <div key={step.id} className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-3">
                                                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                                                            <div className="space-y-1 flex-1">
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
                                                                    {!hasSubSteps && (
                                                                        <span className="flex items-center gap-1">
                                                                            <User size={11} className="text-indigo-500" />
                                                                            PIC: <b className="text-slate-700">{step.picName || 'Belum ditentukan'}</b>
                                                                        </span>
                                                                    )}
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
                                                            </div>

                                                            {canUpdateThisStep && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => openProgressModal('step', step)}
                                                                    className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs cursor-pointer shrink-0"
                                                                >
                                                                    <CheckCircle2 size={14} /> Update Progress
                                                                </button>
                                                            )}
                                                        </div>

                                                        {/* Sub-Steps */}
                                                        {hasSubSteps && (
                                                            <div className="pl-4 sm:pl-6 border-l-2 border-indigo-100 space-y-2">
                                                                {subSteps.map((sub, subIdx) => {
                                                                    const subMeta = STEP_STATUS_BADGE[sub.status] || STEP_STATUS_BADGE.ON_PROGRESS;
                                                                    const canUpdateSub = canManage || Number(sub.picUserId) === Number(user?.id);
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
                                                                                </div>
                                                                                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 pl-5">
                                                                                    <span className="flex items-center gap-1">
                                                                                        <User size={11} className="text-indigo-500" />
                                                                                        PIC: <b className="text-slate-700">{sub.picName || 'Belum ditentukan'}</b>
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
                                                                            </div>

                                                                            {canUpdateSub && (
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => openProgressModal('subStep', sub)}
                                                                                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 shadow-xs cursor-pointer shrink-0"
                                                                                >
                                                                                    <CheckCircle2 size={13} /> Update Progress
                                                                                </button>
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

                        <form onSubmit={handleSaveProject} className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Nama Proyek *</label>
                                <input
                                    type="text"
                                    required
                                    value={projectForm.name}
                                    onChange={(e) => setProjectForm({ ...projectForm, name: e.target.value })}
                                    placeholder="Mis. Pengadaan Seragam / CCTV / Penataan Gudang"
                                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-blue-500"
                                />
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Target Proyek *</label>
                                <textarea
                                    required
                                    rows={2}
                                    value={projectForm.target}
                                    onChange={(e) => setProjectForm({ ...projectForm, target: e.target.value })}
                                    placeholder="Uraikan target capaian proyek..."
                                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-blue-500"
                                />
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Target Selesai Proyek *</label>
                                    <input
                                        type="date"
                                        required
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
                                        <option value="ON_PROGRESS">On Progress</option>
                                        <option value="SELESAI">Selesai</option>
                                        <option value="DITUNDA">Ditunda</option>
                                    </select>
                                </div>
                            </div>

                            {/* Steps & Sub-Steps */}
                            <div className="space-y-2.5 pt-2 border-t border-slate-100">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                        <label className="text-xs font-bold text-slate-700 uppercase">Langkah Pekerjaan &amp; Sub-Langkah</label>
                                        {(() => {
                                            const totalStepWeight = projectForm.steps.reduce((acc, s) => acc + (parseInt(s.weightPercent, 10) || 0), 0);
                                            return (
                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                                    totalStepWeight === 100
                                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                        : 'bg-rose-50 text-rose-700 border-rose-200'
                                                }`}>
                                                    Total Bobot Langkah: {totalStepWeight}% / 100%
                                                </span>
                                            );
                                        })()}
                                    </div>
                                    <button
                                        type="button"
                                        onClick={handleAddStepRow}
                                        className="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer"
                                    >
                                        <Plus size={13} /> Tambah Langkah
                                    </button>
                                </div>

                                {projectForm.steps.map((st, idx) => {
                                    const subSteps = st.subSteps || [];
                                    const hasSubSteps = subSteps.length > 0;
                                    return (
                                        <div key={idx} className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
                                            <div className="flex items-center gap-2">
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
                                                    onClick={() => handleAddSubStepRow(idx)}
                                                    className="px-2 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
                                                    title="Tambah Sub-Langkah di bawah langkah ini"
                                                >
                                                    <Plus size={12} /> Sub-Langkah
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleRemoveStepRow(idx)}
                                                    className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg cursor-pointer"
                                                >
                                                    <Trash2 size={14} />
                                                </button>
                                            </div>

                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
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
                                                    {subSteps.map((sub, sIdx) => (
                                                        <div key={sIdx} className="p-2.5 bg-white border border-indigo-100 rounded-lg space-y-1.5">
                                                            <div className="flex items-center gap-2">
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
                                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pl-5">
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
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>

                            {projectFormError && (
                                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700">
                                    {projectFormError}
                                </div>
                            )}

                            <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
                                <button
                                    type="button"
                                    onClick={() => setShowProjectModal(false)}
                                    className="px-4 py-2 bg-white border border-slate-200 text-slate-600 rounded-xl text-xs font-bold cursor-pointer"
                                >
                                    Batal
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingProject}
                                    className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                                >
                                    {savingProject ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                                    <span>Simpan Proyek</span>
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Modal Update Progress Langkah / Sub-Langkah (PIC) */}
            {updatingTarget && (
                <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
                    <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
                        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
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

                        <form onSubmit={handleSaveProgress} className="p-5 space-y-4">
                            <div>
                                <div className="flex justify-between text-xs font-bold text-slate-700 mb-1.5">
                                    <span>Progress (%)</span>
                                    <span className="text-blue-600 font-black">{progressForm.progressPercent}%</span>
                                </div>
                                <input
                                    type="range"
                                    min="0"
                                    max="100"
                                    step="5"
                                    value={progressForm.progressPercent}
                                    onChange={(e) => {
                                        const val = parseInt(e.target.value, 10);
                                        setProgressForm((prev) => ({
                                            ...prev,
                                            progressPercent: val,
                                            status: val >= 100 ? 'SELESAI' : val > 0 ? 'ON_PROGRESS' : 'BELUM_MULAI'
                                        }));
                                    }}
                                    className="w-full accent-blue-600"
                                />
                                <div className="flex justify-between text-[10px] text-slate-400 mt-1">
                                    <span>0%</span>
                                    <span>50%</span>
                                    <span>100%</span>
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Status</label>
                                <select
                                    value={progressForm.status}
                                    onChange={(e) => setProgressForm({ ...progressForm, status: e.target.value })}
                                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none"
                                >
                                    <option value="BELUM_MULAI">Belum Mulai</option>
                                    <option value="ON_PROGRESS">On Progress</option>
                                    <option value="SELESAI">Selesai (100%)</option>
                                    <option value="DITUNDA">Ditunda</option>
                                </select>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Kegiatan Pekan Ini</label>
                                <textarea
                                    rows={3}
                                    required
                                    value={progressForm.activityNote}
                                    onChange={(e) => setProgressForm({ ...progressForm, activityNote: e.target.value })}
                                    placeholder="Jelaskan progress atau kegiatan yang sudah dikerjakan pekan ini..."
                                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:ring-2 focus:ring-blue-500"
                                />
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
        </div>
    );
}
