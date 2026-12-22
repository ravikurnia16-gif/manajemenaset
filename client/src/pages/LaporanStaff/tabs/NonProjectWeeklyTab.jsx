import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
    ClipboardList, Zap, Plus, Trash2, Edit3, Camera, Loader2,
    CheckCircle2, AlertTriangle, Calendar, Save, X, Image as ImageIcon,
    Sparkles, ShieldCheck, Check, XCircle, History, ChevronDown, ChevronUp, HelpCircle
} from 'lucide-react';
import dayjs from 'dayjs';
import isoWeek from 'dayjs/plugin/isoWeek';
import 'dayjs/locale/id';
import api from '../../../lib/axios';
import { getMediaUrl } from '../../../lib/media';

dayjs.extend(isoWeek);

const FREQUENCIES = [
    { value: 'HARIAN', label: 'Harian (Akumulatif Pekanan)' },
    { value: 'MINGGUAN', label: 'Mingguan' },
    { value: 'SESUAI_KEBUTUHAN', label: 'Sesuai Kebutuhan (On-Demand)' },
    { value: 'BULANAN', label: 'Bulanan' },
    { value: 'TRIWULAN', label: 'Triwulan' },
    { value: 'TAHUNAN', label: 'Tahunan' }
];

const METRIC_TYPES = [
    { value: 'JUMLAH', label: 'Jumlah / Kuantitas (mis. 16 Warid)', placeholderVal: '1', placeholderTarget: '20 Warid' },
    { value: 'SUDAH_BELUM', label: 'Sudah / Belum', placeholderVal: 'Sudah', placeholderTarget: 'Selesai' },
    { value: 'PERSENTASE', label: 'Persentase (0% - 100%)', placeholderVal: '60%', placeholderTarget: '100%' },
    { value: 'SLA_WAKTU', label: 'Ketepatan Jadwal / SLA', placeholderVal: 'Tepat Waktu', placeholderTarget: 'Sesuai Jadwal' },
    { value: 'KONDISI', label: 'Skor Kondisi (Layak / Perlu Perbaikan)', placeholderVal: 'Layak', placeholderTarget: 'Layak Pakai' }
];

const REQUEST_SOURCES = [
    { value: 'KEPALA_BIDANG', label: 'Kepala Bidang' },
    { value: 'TIKET_UNIT', label: 'Tiket Unit' },
    { value: 'PENGURUS', label: 'Pengurus Yayasan' },
    { value: 'KEJADIAN_LAPANGAN', label: 'Kejadian Lapangan' },
    { value: 'PERBAIKAN_DARURAT', label: 'Perbaikan Darurat' },
    { value: 'PERMINTAAN_UNIT', label: 'Permintaan Unit' },
    { value: 'LAINNYA', label: 'Lainnya' }
];

const PRIORITIES = [
    { value: 'MENDESAK', label: 'Mendesak', cls: 'bg-rose-100 text-rose-700 border-rose-200' },
    { value: 'PENTING', label: 'Penting', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
    { value: 'BIASA', label: 'Biasa', cls: 'bg-slate-100 text-slate-600 border-slate-200' }
];

const INCIDENTAL_STATUSES = [
    { value: 'BARU', label: 'Baru', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
    { value: 'DIPROSES', label: 'Diproses (%)', cls: 'bg-blue-100 text-blue-700 border-blue-200' },
    { value: 'SELESAI', label: 'Selesai', cls: 'bg-emerald-100 text-emerald-700 border-emerald-200' },
    { value: 'MENUNGGU_KEPUTUSAN', label: 'Menunggu Keputusan / Pihak Lain', cls: 'bg-rose-100 text-rose-700 border-rose-200' }
];

function getDefaultWeek(refDate = null) {
    const mon = (refDate ? dayjs(refDate) : dayjs()).startOf('isoWeek');
    const fri = mon.add(4, 'day');
    return {
        periodStart: mon.format('YYYY-MM-DD'),
        periodEnd: fri.format('YYYY-MM-DD')
    };
}

export default function NonProjectWeeklyTab({ user = {}, isKabid = false, setLightboxPhoto, effectiveDate = null }) {
    const defWeek = getDefaultWeek(effectiveDate);
    const [periodStart, setPeriodStart] = useState(defWeek.periodStart);
    const [periodEnd, setPeriodEnd] = useState(defWeek.periodEnd);
    const [nextWeekWindow, setNextWeekWindow] = useState(() => ({
        isOpen: dayjs(effectiveDate || undefined).day() === 5,
        isFridayHoliday: false,
        fridayHolidayReason: null
    }));

    useEffect(() => {
        if (!effectiveDate) return;
        const nextWeek = getDefaultWeek(effectiveDate);
        setPeriodStart(nextWeek.periodStart);
        setPeriodEnd(nextWeek.periodEnd);
        setNextWeekWindow((prev) => ({
            ...prev,
            isOpen: dayjs(effectiveDate).day() === 5 || (dayjs(effectiveDate).day() === 4 && prev.isFridayHoliday)
        }));
    }, [effectiveDate]);
    const [routines, setRoutines] = useState([]);
    const [incidentals, setIncidentals] = useState([]);
    const [obstacles, setObstacles] = useState([]);
    const [decisionsNeeded, setDecisionsNeeded] = useState([]);
    const [nextWeekPlans, setNextWeekPlans] = useState([]);
    const [annualProjects, setAnnualProjects] = useState([]);
    const [routineTemplates, setRoutineTemplates] = useState([]);
    const [routineOwnerFilter, setRoutineOwnerFilter] = useState('ALL'); // 'ALL' | 'MINE' (for Kabid)
    const [expandedRoutineLogs, setExpandedRoutineLogs] = useState({});
    const [loading, setLoading] = useState(true);

    // Template Management Modal
    const [showTemplateModal, setShowTemplateModal] = useState(false);
    const [editingTemplate, setEditingTemplate] = useState(null);
    const [rejectingTemplateId, setRejectingTemplateId] = useState(null);
    const [rejectionNoteInput, setRejectionNoteInput] = useState('');
    const templateFormRef = useRef(null);
    const [templateForm, setTemplateForm] = useState({
        title: '',
        targetDescription: '',
        frequency: 'MINGGUAN',
        metricType: 'JUMLAH',
        metricTarget: ''
    });
    const [savingTemplate, setSavingTemplate] = useState(false);

    // Routine Modal
    const [showRoutineModal, setShowRoutineModal] = useState(false);
    const [editingRoutine, setEditingRoutine] = useState(null);
    const [routineForm, setRoutineForm] = useState({
        templateId: '',
        title: '',
        targetDescription: '',
        frequency: 'MINGGUAN',
        metricType: 'JUMLAH',
        metricValue: '',
        metricTarget: '',
        status: 'ON_PROGRESS',
        notes: '',
        entryDate: effectiveDate || dayjs().format('YYYY-MM-DD'),
        photo: null,
        photoPreview: null
    });
    const [savingRoutine, setSavingRoutine] = useState(false);

    // Incidental Modal
    const [showIncidentalModal, setShowIncidentalModal] = useState(false);
    const [editingIncidental, setEditingIncidental] = useState(null);
    const [incidentalForm, setIncidentalForm] = useState({
        requestSource: 'KEJADIAN_LAPANGAN',
        customRequestSource: '',
        summary: '',
        priority: 'PENTING',
        status: 'BARU',
        progressPercent: 0,
        notes: '',
        photo: null,
        photoPreview: null
    });
    const [savingIncidental, setSavingIncidental] = useState(false);

    // Obstacle Modal
    const [showObstacleModal, setShowObstacleModal] = useState(false);
    const [editingObstacle, setEditingObstacle] = useState(null);
    const [obstacleForm, setObstacleForm] = useState({
        obstacle: '',
        impact: '',
        actionTaken: '',
        supportNeeded: '',
        status: 'OPEN'
    });
    const [savingObstacle, setSavingObstacle] = useState(false);

    // Decision Needed Modal
    const [showDecisionModal, setShowDecisionModal] = useState(false);
    const [editingDecision, setEditingDecision] = useState(null);
    const [decisionForm, setDecisionForm] = useState({
        decisionTopic: '',
        reason: '',
        recommendation: '',
        impactIfUndecided: '',
        status: 'OPEN'
    });
    const [savingDecision, setSavingDecision] = useState(false);

    // Next Week Plan Modal
    const [showNextWeekModal, setShowNextWeekModal] = useState(false);
    const [editingNextWeekPlan, setEditingNextWeekPlan] = useState(null);
    const [selectedNextWeekProjectId, setSelectedNextWeekProjectId] = useState('');
    const [selectedProjectItemKeys, setSelectedProjectItemKeys] = useState([]);
    const [nextWeekForm, setNextWeekForm] = useState({
        category: 'Non Proyek',
        activityName: '',
        target: '',
        estimatedFinish: ''
    });
    const [savingNextWeek, setSavingNextWeek] = useState(false);

    const fetchActivities = useCallback(async () => {
        setLoading(true);
        try {
            const [res, projRes] = await Promise.all([
                api.get('/weekly-sarana/non-project', {
                    params: { periodStart, periodEnd }
                }),
                api.get('/weekly-sarana/projects').catch(() => ({ data: { projects: [] } }))
            ]);
            setRoutines(res.data?.routines || []);
            setIncidentals(res.data?.incidentals || []);
            setObstacles(res.data?.obstacles || []);
            setDecisionsNeeded(res.data?.decisionsNeeded || []);
            setNextWeekPlans(res.data?.nextWeekPlans || []);
            setAnnualProjects(projRes.data?.projects || []);
            setRoutineTemplates(res.data?.routineTemplates || []);
            if (typeof res.data?.isNextWeekPlanOpen === 'boolean') {
                setNextWeekWindow({
                    isOpen: res.data.isNextWeekPlanOpen,
                    isFridayHoliday: Boolean(res.data?.isFridayHoliday),
                    fridayHolidayReason: res.data?.fridayHolidayReason || null
                });
            }
        } catch (err) {
            console.error('Failed to fetch non-project activities:', err);
        } finally {
            setLoading(false);
        }
    }, [periodStart, periodEnd]);

    useEffect(() => {
        fetchActivities();
    }, [fetchActivities]);

    const myTemplates = useMemo(
        () => routineTemplates.filter((t) => Number(t.createdById) === Number(user?.id)),
        [routineTemplates, user?.id]
    );
    const staffTemplates = useMemo(
        () => routineTemplates.filter((t) => Number(t.createdById) !== Number(user?.id)),
        [routineTemplates, user?.id]
    );
    const approvedTemplates = useMemo(
        () => myTemplates.filter((t) => t.approvalStatus === 'APPROVED'),
        [myTemplates]
    );
    const pendingTemplatesCount = useMemo(
        () => (isKabid ? staffTemplates : myTemplates).filter((t) => t.approvalStatus === 'PENDING_ACC').length,
        [isKabid, staffTemplates, myTemplates]
    );
    const rejectedMyTemplatesCount = useMemo(
        () => (!isKabid ? myTemplates.filter((t) => t.approvalStatus === 'REJECTED').length : 0),
        [isKabid, myTemplates]
    );
    const visibleRoutines = useMemo(() => {
        if (!isKabid) return routines;
        if (routineOwnerFilter === 'MINE') {
            return routines.filter((r) => Number(r.createdById) === Number(user?.id));
        }
        return routines;
    }, [isKabid, routines, routineOwnerFilter, user?.id]);

    const availablePlanProjects = useMemo(
        () => annualProjects.filter((p) => p.status !== 'DRAFT'),
        [annualProjects]
    );

    const selectedNextWeekProject = useMemo(
        () => availablePlanProjects.find((p) => String(p.id) === String(selectedNextWeekProjectId)) || null,
        [availablePlanProjects, selectedNextWeekProjectId]
    );

    const buildProjectChecklist = useCallback((proj) => {
        if (!proj) return { groups: [], flatItems: [] };
        const groups = [];
        const flatItems = [];
        (proj.steps || []).forEach((st, idx) => {
            const subs = Array.isArray(st.subSteps) ? st.subSteps : [];
            if (subs.length > 0) {
                const items = subs.map((sub) => {
                    const it = {
                        key: `sub-${sub.id}`,
                        label: `${st.title} / ${sub.title}`,
                        displayTitle: sub.title,
                        progress: sub.progressPercent || 0,
                        status: sub.status || 'ON_PROGRESS',
                        picName: sub.picName || '',
                        isMine: Number(sub.picUserId) === Number(user?.id),
                        estDate: sub.estimatedFinishDate || st.estimatedFinishDate || proj.targetFinishDate || null
                    };
                    flatItems.push(it);
                    return it;
                });
                groups.push({ type: 'GROUP', stepId: st.id, stepOrder: idx + 1, stepTitle: st.title, items });
            } else {
                const it = {
                    key: `step-${st.id}`,
                    label: st.title,
                    displayTitle: st.title,
                    progress: st.progressPercent || 0,
                    status: st.status || 'ON_PROGRESS',
                    picName: st.picName || '',
                    isMine: Number(st.picUserId) === Number(user?.id),
                    estDate: st.estimatedFinishDate || proj.targetFinishDate || null
                };
                flatItems.push(it);
                groups.push({ type: 'SINGLE', stepId: st.id, stepOrder: idx + 1, item: it });
            }
        });
        return { groups, flatItems };
    }, [user?.id]);

    const selectedProjectChecklist = useMemo(
        () => buildProjectChecklist(selectedNextWeekProject),
        [buildProjectChecklist, selectedNextWeekProject]
    );

    const applyNextWeekProjectSelection = (nextKeys, proj, flatItems) => {
        setSelectedProjectItemKeys(nextKeys);
        const keySet = new Set(nextKeys);
        const chosen = flatItems.filter((it) => keySet.has(it.key));
        const formattedTarget = chosen.length === 0
            ? ''
            : (chosen.length === 1
                ? chosen[0].label
                : chosen.map((it, i) => `${i + 1}. ${it.label}`).join('\n'));
        const validDates = chosen
            .map((it) => it.estDate)
            .filter(Boolean)
            .map((d) => dayjs(d))
            .filter((d) => d.isValid());
        const latestEst = validDates.length > 0
            ? validDates.reduce((max, cur) => (cur.isAfter(max) ? cur : max))
            : (proj?.targetFinishDate && dayjs(proj.targetFinishDate).isValid() ? dayjs(proj.targetFinishDate) : null);

        setNextWeekForm((prev) => ({
            ...prev,
            category: 'Proyek',
            activityName: proj?.name || prev.activityName,
            target: formattedTarget,
            estimatedFinish: latestEst ? latestEst.locale('id').format('D MMMM YYYY') : prev.estimatedFinish
        }));
    };

    const handleSelectNextWeekProject = (projectIdStr) => {
        setSelectedNextWeekProjectId(projectIdStr);
        setSelectedProjectItemKeys([]);
        if (!projectIdStr) return;
        const proj = availablePlanProjects.find((p) => String(p.id) === String(projectIdStr));
        if (!proj) return;
        const projEst = proj.targetFinishDate && dayjs(proj.targetFinishDate).isValid()
            ? dayjs(proj.targetFinishDate).locale('id').format('D MMMM YYYY')
            : '';
        setNextWeekForm((prev) => ({
            ...prev,
            category: 'Proyek',
            activityName: proj.name,
            target: editingNextWeekPlan ? prev.target : '',
            estimatedFinish: prev.estimatedFinish || projEst
        }));
    };

    const toggleNextWeekProjectItem = (itemKey) => {
        if (!selectedNextWeekProject) return;
        const exists = selectedProjectItemKeys.includes(itemKey);
        const nextKeys = exists
            ? selectedProjectItemKeys.filter((k) => k !== itemKey)
            : [...selectedProjectItemKeys, itemKey];
        applyNextWeekProjectSelection(nextKeys, selectedNextWeekProject, selectedProjectChecklist.flatItems);
    };

    // --- Next Week Plan Handlers ---
    const openCreateNextWeek = () => {
        setEditingNextWeekPlan(null);
        setSelectedNextWeekProjectId('');
        setSelectedProjectItemKeys([]);
        setNextWeekForm({
            category: 'Non Proyek',
            activityName: '',
            target: '',
            estimatedFinish: ''
        });
        setShowNextWeekModal(true);
    };

    const openEditNextWeek = (plan) => {
        setEditingNextWeekPlan(plan);
        const matchedProj = (plan.category === 'Proyek')
            ? availablePlanProjects.find(
                (p) => String(p.name || '').toLowerCase().trim() === String(plan.activityName || '').toLowerCase().trim()
            )
            : null;
        if (matchedProj) {
            setSelectedNextWeekProjectId(String(matchedProj.id));
            const { flatItems } = buildProjectChecklist(matchedProj);
            const targetLines = String(plan.target || '')
                .split('\n')
                .map((l) => l.replace(/^\s*(?:\d+\.|[-•*])\s*/, '').trim().toLowerCase())
                .filter(Boolean);
            const matchedKeys = flatItems
                .filter((it) => targetLines.includes(it.label.toLowerCase()))
                .map((it) => it.key);
            setSelectedProjectItemKeys(matchedKeys);
        } else {
            setSelectedNextWeekProjectId('');
            setSelectedProjectItemKeys([]);
        }
        setNextWeekForm({
            category: plan.category || 'Non Proyek',
            activityName: plan.activityName || '',
            target: plan.target || '',
            estimatedFinish: plan.estimatedFinish || ''
        });
        setShowNextWeekModal(true);
    };

    const handleSaveNextWeek = async (e) => {
        e.preventDefault();
        if (savingNextWeek) return;
        setSavingNextWeek(true);
        try {
            const payload = { ...nextWeekForm, periodStart, periodEnd };
            if (editingNextWeekPlan) {
                await api.put(`/weekly-sarana/next-week-plans/${editingNextWeekPlan.id}`, payload);
            } else {
                await api.post('/weekly-sarana/next-week-plans', payload);
            }
            setShowNextWeekModal(false);
            await fetchActivities();
        } catch (err) {
            alert(err.response?.data?.error || 'Gagal menyimpan rencana pekan depan.');
        } finally {
            setSavingNextWeek(false);
        }
    };

    const handleDeleteNextWeek = async (id) => {
        if (!window.confirm('Hapus rencana kerja pekan depan ini?')) return;
        try {
            await api.delete(`/weekly-sarana/next-week-plans/${id}`);
            await fetchActivities();
        } catch (err) {
            alert(err.response?.data?.error || 'Gagal menghapus rencana pekan depan.');
        }
    };

    // --- Decision Needed Handlers ---
    const openCreateDecision = () => {
        setEditingDecision(null);
        setDecisionForm({
            decisionTopic: '',
            reason: '',
            recommendation: '',
            impactIfUndecided: '',
            status: 'OPEN'
        });
        setShowDecisionModal(true);
    };

    const openEditDecision = (dec) => {
        setEditingDecision(dec);
        setDecisionForm({
            decisionTopic: dec.decisionTopic || '',
            reason: dec.reason || '',
            recommendation: dec.recommendation || '',
            impactIfUndecided: dec.impactIfUndecided || '',
            status: dec.status || 'OPEN'
        });
        setShowDecisionModal(true);
    };

    const handleSaveDecision = async (e) => {
        e.preventDefault();
        if (savingDecision) return;
        setSavingDecision(true);
        try {
            const payload = { ...decisionForm, periodStart, periodEnd };
            if (editingDecision) {
                await api.put(`/weekly-sarana/decisions-needed/${editingDecision.id}`, payload);
            } else {
                await api.post('/weekly-sarana/decisions-needed', payload);
            }
            setShowDecisionModal(false);
            await fetchActivities();
        } catch (err) {
            alert(err.response?.data?.error || 'Gagal menyimpan hal yang perlu keputusan.');
        } finally {
            setSavingDecision(false);
        }
    };

    const handleDeleteDecision = async (id) => {
        if (!window.confirm('Hapus data hal yang perlu keputusan ini?')) return;
        try {
            await api.delete(`/weekly-sarana/decisions-needed/${id}`);
            await fetchActivities();
        } catch (err) {
            alert(err.response?.data?.error || 'Gagal menghapus data keputusan.');
        }
    };

    // --- Template Handlers ---
    const resetTemplateForm = () => {
        setEditingTemplate(null);
        setTemplateForm({ title: '', targetDescription: '', frequency: 'MINGGUAN', metricType: 'JUMLAH', metricTarget: '' });
    };

    const closeTemplateModal = () => {
        setShowTemplateModal(false);
        setRejectingTemplateId(null);
        setRejectionNoteInput('');
        resetTemplateForm();
    };

    const startEditTemplate = (tpl) => {
        setEditingTemplate(tpl);
        setRejectingTemplateId(null);
        setRejectionNoteInput('');
        setTemplateForm({
            title: tpl.title || '',
            targetDescription: tpl.targetDescription || '',
            frequency: tpl.frequency || 'MINGGUAN',
            metricType: tpl.metricType || 'JUMLAH',
            metricTarget: tpl.metricTarget || ''
        });
        setTimeout(() => {
            templateFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }, 50);
    };

    const handleSaveTemplate = async (e) => {
        e.preventDefault();
        if (savingTemplate) return;
        setSavingTemplate(true);
        try {
            if (editingTemplate) {
                await api.put(`/weekly-sarana/routine-templates/${editingTemplate.id}`, templateForm);
            } else {
                await api.post('/weekly-sarana/routine-templates', templateForm);
            }
            resetTemplateForm();
            await fetchActivities();
        } catch (err) {
            alert(err.response?.data?.error || 'Gagal menyimpan template kegiatan rutin.');
        } finally {
            setSavingTemplate(false);
        }
    };

    const handleSaveAndApproveTemplate = async () => {
        if (!editingTemplate || savingTemplate) return;
        if (!String(templateForm.title || '').trim()) {
            alert('Nama kegiatan template wajib diisi.');
            return;
        }
        setSavingTemplate(true);
        try {
            await api.post(`/weekly-sarana/routine-templates/${editingTemplate.id}/review`, {
                ...templateForm,
                approvalStatus: 'APPROVED'
            });
            resetTemplateForm();
            await fetchActivities();
        } catch (err) {
            alert(err.response?.data?.error || 'Gagal menyimpan dan menyetujui template.');
        } finally {
            setSavingTemplate(false);
        }
    };

    const handleReviewTemplate = async (tplId, decision, note = '') => {
        try {
            await api.post(`/weekly-sarana/routine-templates/${tplId}/review`, {
                approvalStatus: decision,
                rejectionNote: note
            });
            setRejectingTemplateId(null);
            setRejectionNoteInput('');
            if (editingTemplate?.id === tplId) {
                resetTemplateForm();
            }
            await fetchActivities();
        } catch (err) {
            alert(err.response?.data?.error || 'Gagal memproses review template.');
        }
    };

    const handleDeleteTemplate = async (tplId) => {
        if (!window.confirm('Hapus template kegiatan rutin ini?')) return;
        try {
            await api.delete(`/weekly-sarana/routine-templates/${tplId}`);
            if (editingTemplate?.id === tplId) {
                resetTemplateForm();
            }
            await fetchActivities();
        } catch (err) {
            alert(err.response?.data?.error || 'Gagal menghapus template.');
        }
    };

    // --- Routine Handlers ---
    const findUnfinishedRoutineForTemplate = (tplId) => {
        if (!tplId) return null;
        return routines.find(
            (r) =>
                String(r.templateId) === String(tplId) &&
                r.status !== 'SELESAI' &&
                Number(r.createdById) === Number(user?.id)
        );
    };

    const openCreateRoutine = (preselectedTpl = null) => {
        if (preselectedTpl) {
            const unfinished = findUnfinishedRoutineForTemplate(preselectedTpl.id);
            if (unfinished) {
                openEditRoutine(unfinished, true);
                return;
            }
        }
        setEditingRoutine(null);
        const tplFreq = preselectedTpl?.frequency || 'MINGGUAN';
        const tplMetricType = preselectedTpl?.metricType || 'JUMLAH';
        const tplMetricTarget =
            preselectedTpl?.metricTarget ||
            (tplFreq === 'SESUAI_KEBUTUHAN' ? 'Sesuai Permintaan' : tplMetricType === 'PERSENTASE' ? '100%' : '');
        setRoutineForm({
            templateId: preselectedTpl ? String(preselectedTpl.id) : '',
            title: preselectedTpl?.title || '',
            targetDescription: preselectedTpl?.targetDescription || '',
            frequency: tplFreq,
            metricType: tplMetricType,
            metricValue: '',
            metricTarget: tplMetricTarget,
            status: tplFreq === 'SESUAI_KEBUTUHAN' ? 'SELESAI' : 'ON_PROGRESS',
            notes: '',
            entryDate: effectiveDate || dayjs().format('YYYY-MM-DD'),
            photo: null,
            photoPreview: null
        });
        setShowRoutineModal(true);
    };

    const openEditRoutine = (r, advanceDateToToday = false) => {
        const shouldUseToday = advanceDateToToday || Boolean(r.isCarryOver);
        setEditingRoutine(r);
        setRoutineForm({
            templateId: r.templateId ? String(r.templateId) : '',
            title: r.title || '',
            targetDescription: r.targetDescription || '',
            frequency: r.frequency || 'MINGGUAN',
            metricType: r.metricType || 'JUMLAH',
            metricValue: r.metricValue || '',
            metricTarget: r.metricTarget || (r.metricType === 'PERSENTASE' ? '100%' : ''),
            status: r.status || 'ON_PROGRESS',
            notes: r.notes || '',
            entryDate: shouldUseToday
                ? (effectiveDate || dayjs().format('YYYY-MM-DD'))
                : (r.entryDate || effectiveDate || dayjs().format('YYYY-MM-DD')),
            photo: null,
            photoPreview: r.photoUrl ? getMediaUrl(r.photoUrl) : null
        });
        setShowRoutineModal(true);
    };

    const handleSelectTemplateInForm = (tplId) => {
        if (!tplId) {
            setRoutineForm((prev) => ({
                ...prev,
                templateId: '',
                title: '',
                targetDescription: '',
                frequency: 'MINGGUAN',
                metricType: 'JUMLAH',
                metricTarget: '',
                status: 'ON_PROGRESS'
            }));
            return;
        }
        const unfinished = findUnfinishedRoutineForTemplate(tplId);
        if (unfinished) {
            openEditRoutine(unfinished, true);
            return;
        }
        const found = approvedTemplates.find((t) => String(t.id) === String(tplId));
        if (found) {
            setRoutineForm((prev) => ({
                ...prev,
                templateId: String(found.id),
                title: found.title,
                targetDescription: found.targetDescription,
                frequency: found.frequency,
                metricType: found.metricType,
                status: found.frequency === 'SESUAI_KEBUTUHAN' ? 'SELESAI' : 'ON_PROGRESS',
                metricTarget: found.metricTarget || (found.frequency === 'SESUAI_KEBUTUHAN' ? 'Sesuai Permintaan' : found.metricType === 'PERSENTASE' ? '100%' : '')
            }));
        }
    };

    const handleSaveRoutine = async (e) => {
        e.preventDefault();
        if (savingRoutine) return;
        if (!editingRoutine && !routineForm.templateId) {
            alert('Silakan pilih Template Rutin Saya yang sudah di-ACC terlebih dahulu.');
            return;
        }
        const trimmedNotes = String(routineForm.notes || '').trim();
        if (!trimmedNotes) {
            alert('Keterangan / Catatan Kegiatan wajib diisi.');
            return;
        }
        setSavingRoutine(true);
        try {
            const fd = new FormData();
            if (routineForm.templateId) fd.append('templateId', routineForm.templateId);
            fd.append('title', routineForm.title);
            fd.append('targetDescription', routineForm.targetDescription);
            fd.append('frequency', routineForm.frequency);
            fd.append('metricType', routineForm.metricType);
            fd.append('metricValue', routineForm.metricValue);
            fd.append('metricTarget', routineForm.metricTarget);
            fd.append('status', routineForm.status);
            fd.append('notes', trimmedNotes);
            if (routineForm.entryDate) {
                fd.append('entryDate', routineForm.entryDate);
            }
            fd.append('periodStart', periodStart);
            fd.append('periodEnd', periodEnd);
            if (routineForm.photo) fd.append('photo', routineForm.photo);

            if (editingRoutine) {
                await api.put(`/weekly-sarana/routines/${editingRoutine.id}`, fd, {
                    headers: { 'Content-Type': 'multipart/form-data' }
                });
            } else {
                await api.post('/weekly-sarana/routines', fd, {
                    headers: { 'Content-Type': 'multipart/form-data' }
                });
            }
            setShowRoutineModal(false);
            await fetchActivities();
        } catch (err) {
            alert(err.response?.data?.error || 'Gagal menyimpan kegiatan rutin.');
        } finally {
            setSavingRoutine(false);
        }
    };

    const handleDeleteRoutine = async (id) => {
        if (!window.confirm('Hapus kegiatan rutin ini?')) return;
        try {
            await api.delete(`/weekly-sarana/routines/${id}`);
            await fetchActivities();
        } catch (err) {
            alert(err.response?.data?.error || 'Gagal menghapus kegiatan rutin.');
        }
    };

    // --- Incidental Handlers ---
    const openCreateIncidental = () => {
        setEditingIncidental(null);
        setIncidentalForm({
            requestSource: 'KEJADIAN_LAPANGAN',
            customRequestSource: '',
            summary: '',
            priority: 'PENTING',
            status: 'BARU',
            progressPercent: 0,
            notes: '',
            photo: null,
            photoPreview: null
        });
        setShowIncidentalModal(true);
    };

    const openEditIncidental = (inc) => {
        setEditingIncidental(inc);
        const rawSource = inc.requestSource || 'KEJADIAN_LAPANGAN';
        const isKnownPreset = REQUEST_SOURCES.some((s) => s.value === rawSource);
        setIncidentalForm({
            requestSource: isKnownPreset ? rawSource : 'LAINNYA',
            customRequestSource: isKnownPreset ? '' : rawSource,
            summary: inc.summary || '',
            priority: inc.priority || 'PENTING',
            status: inc.status || 'BARU',
            progressPercent: inc.progressPercent || 0,
            notes: inc.notes || '',
            photo: null,
            photoPreview: inc.photoUrl ? getMediaUrl(inc.photoUrl) : null
        });
        setShowIncidentalModal(true);
    };

    const handleSaveIncidental = async (e) => {
        e.preventDefault();
        if (savingIncidental) return;
        setSavingIncidental(true);
        try {
            const resolvedSource = incidentalForm.requestSource === 'LAINNYA'
                ? (incidentalForm.customRequestSource.trim() || 'LAINNYA')
                : incidentalForm.requestSource;
            const fd = new FormData();
            fd.append('requestSource', resolvedSource);
            fd.append('summary', incidentalForm.summary);
            fd.append('priority', incidentalForm.priority);
            fd.append('notes', incidentalForm.notes || '');
            fd.append('status', incidentalForm.status);
            fd.append('progressPercent', incidentalForm.progressPercent);
            fd.append('periodStart', periodStart);
            fd.append('periodEnd', periodEnd);
            if (incidentalForm.photo) fd.append('photo', incidentalForm.photo);

            if (editingIncidental) {
                await api.put(`/weekly-sarana/incidentals/${editingIncidental.id}`, fd, {
                    headers: { 'Content-Type': 'multipart/form-data' }
                });
            } else {
                await api.post('/weekly-sarana/incidentals', fd, {
                    headers: { 'Content-Type': 'multipart/form-data' }
                });
            }
            setShowIncidentalModal(false);
            await fetchActivities();
        } catch (err) {
            alert(err.response?.data?.error || 'Gagal menyimpan kegiatan insidentil.');
        } finally {
            setSavingIncidental(false);
        }
    };

    const handleDeleteIncidental = async (id) => {
        if (!window.confirm('Hapus kegiatan insidentil ini?')) return;
        try {
            await api.delete(`/weekly-sarana/incidentals/${id}`);
            await fetchActivities();
        } catch (err) {
            alert(err.response?.data?.error || 'Gagal menghapus kegiatan insidentil.');
        }
    };

    // --- Obstacle (Kendala) Handlers ---
    const openCreateObstacle = () => {
        setEditingObstacle(null);
        setObstacleForm({ obstacle: '', impact: '', actionTaken: '', supportNeeded: '', status: 'OPEN' });
        setShowObstacleModal(true);
    };

    const openEditObstacle = (obs) => {
        setEditingObstacle(obs);
        setObstacleForm({
            obstacle: obs.obstacle || '',
            impact: obs.impact || '',
            actionTaken: obs.actionTaken || '',
            supportNeeded: obs.supportNeeded || '',
            status: obs.status || 'OPEN'
        });
        setShowObstacleModal(true);
    };

    const handleSaveObstacle = async (e) => {
        e.preventDefault();
        if (savingObstacle) return;
        setSavingObstacle(true);
        try {
            const payload = { ...obstacleForm, periodStart, periodEnd };
            if (editingObstacle) {
                await api.put(`/weekly-sarana/obstacles/${editingObstacle.id}`, payload);
            } else {
                await api.post('/weekly-sarana/obstacles', payload);
            }
            setShowObstacleModal(false);
            await fetchActivities();
        } catch (err) {
            alert(err.response?.data?.error || 'Gagal menyimpan kendala.');
        } finally {
            setSavingObstacle(false);
        }
    };

    const handleDeleteObstacle = async (id) => {
        if (!window.confirm('Hapus catatan kendala ini?')) return;
        try {
            await api.delete(`/weekly-sarana/obstacles/${id}`);
            await fetchActivities();
        } catch (err) {
            alert(err.response?.data?.error || 'Gagal menghapus kendala.');
        }
    };

    const activeMetricMeta = METRIC_TYPES.find((m) => m.value === routineForm.metricType) || METRIC_TYPES[0];

    return (
        <div className="space-y-5">
            {/* Period Filter & Template Button Header */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                    <h2 className="text-base sm:text-lg font-black text-slate-800 flex items-center gap-2">
                        <ClipboardList size={20} className="text-indigo-600" />
                        Kegiatan Non Proyek (Rutin, Insidentil &amp; Kendala)
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                        Entri harian pada template yang sama otomatis terakumulasi di Laporan Pekanan hari Jumat. Pastikan terisi sebelum <b>Jumat pukul 11:00 WIB</b>.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={() => setShowTemplateModal(true)}
                        className="px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                        <Sparkles size={14} />
                        <span>Template Rutin</span>
                        {pendingTemplatesCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-black">
                                {pendingTemplatesCount} ACC
                            </span>
                        )}
                        {rejectedMyTemplatesCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-black">
                                {rejectedMyTemplatesCount} Revisi
                            </span>
                        )}
                    </button>

                    <div className="flex flex-wrap items-center gap-2 bg-slate-50 border border-slate-200 p-1.5 rounded-xl text-xs">
                        <Calendar size={14} className="text-slate-400 ml-1" />
                        <input
                            type="date"
                            value={periodStart}
                            onChange={(e) => setPeriodStart(e.target.value)}
                            className="bg-transparent font-bold text-slate-700 outline-none"
                        />
                        <span className="text-slate-400 font-bold">s/d</span>
                        <input
                            type="date"
                            value={periodEnd}
                            onChange={(e) => setPeriodEnd(e.target.value)}
                            className="bg-transparent font-bold text-slate-700 outline-none"
                        />
                    </div>
                </div>
            </div>

            {/* Quick Approved Template Bar (1-Click Isi + Period Status Bulanan/Triwulan/Tahunan) */}
            {approvedTemplates.length > 0 && (
                <div className="bg-white rounded-2xl border border-indigo-100 p-3.5 shadow-2xs space-y-2">
                    <div className="text-[11px] font-black uppercase text-indigo-800 flex items-center gap-1.5">
                        <ShieldCheck size={14} className="text-indigo-600" />
                        Template Rutin Saya (Klik untuk isi cepat):
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                        {approvedTemplates.map((tpl) => (
                            <button
                                key={tpl.id}
                                type="button"
                                onClick={() => openCreateRoutine(tpl)}
                                className="px-2.5 py-1.5 bg-indigo-50/70 hover:bg-indigo-100 border border-indigo-200 rounded-xl text-[11px] font-bold text-indigo-900 flex items-center gap-1.5 cursor-pointer transition"
                            >
                                <Plus size={12} className="text-indigo-600" />
                                <span>{tpl.title}</span>
                                <span className="px-1.5 py-0.5 rounded bg-white text-[9px] font-black text-slate-600 border border-slate-200">
                                    {tpl.frequency}
                                </span>
                                {tpl.periodStatus && (
                                    <span className={`px-1.5 py-0.5 rounded text-[9px] font-black ${
                                        tpl.periodStatus === 'SELESAI'
                                            ? 'bg-emerald-100 text-emerald-700'
                                            : tpl.periodStatus === 'ON_PROGRESS'
                                                ? 'bg-blue-100 text-blue-700'
                                                : 'bg-amber-100 text-amber-800'
                                    }`}>
                                        {tpl.periodStatus === 'SELESAI' ? 'Periode Ini: Selesai' : tpl.periodStatus === 'ON_PROGRESS' ? 'Periode Ini: Proses' : 'Periode Ini: Belum'}
                                    </span>
                                )}
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {loading ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-12 flex flex-col items-center justify-center gap-2 text-slate-400">
                    <Loader2 className="animate-spin text-indigo-600" size={28} />
                    <span className="text-xs font-semibold">Memuat kegiatan non proyek...</span>
                </div>
            ) : (
                <>
                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
                        {/* SECTION 1: PEKERJAAN RUTIN */}
                        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs flex flex-col overflow-hidden">
                            <div className="px-4 sm:px-5 py-3.5 bg-emerald-50/70 border-b border-emerald-100 flex flex-wrap items-center justify-between gap-2">
                                <div>
                                    <h3 className="text-sm font-black text-emerald-900 flex items-center gap-1.5">
                                        <CheckCircle2 size={16} className="text-emerald-600" />
                                        Pekerjaan Rutin ({visibleRoutines.length})
                                    </h3>
                                    <p className="text-[11px] text-emerald-700">Diisi dari Template Rutin Saya yang sudah di-ACC, beserta capaian &amp; foto bukti.</p>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                    {isKabid && (
                                        <div className="inline-flex p-0.5 bg-white border border-emerald-200 rounded-lg text-[11px] font-bold">
                                            <button
                                                type="button"
                                                onClick={() => setRoutineOwnerFilter('ALL')}
                                                className={`px-2 py-1 rounded-md cursor-pointer transition ${
                                                    routineOwnerFilter === 'ALL'
                                                        ? 'bg-emerald-600 text-white'
                                                        : 'text-slate-600 hover:text-slate-800'
                                                }`}
                                            >
                                                Semua Staf
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setRoutineOwnerFilter('MINE')}
                                                className={`px-2 py-1 rounded-md cursor-pointer transition ${
                                                    routineOwnerFilter === 'MINE'
                                                        ? 'bg-emerald-600 text-white'
                                                        : 'text-slate-600 hover:text-slate-800'
                                                }`}
                                            >
                                                Milik Saya
                                            </button>
                                        </div>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => openCreateRoutine(null)}
                                        className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1 shadow-xs cursor-pointer shrink-0"
                                    >
                                        <Plus size={14} /> Tambah Rutin
                                    </button>
                                </div>
                            </div>

                            <div className="p-4 space-y-3">
                                {visibleRoutines.length === 0 ? (
                                    <p className="text-xs text-slate-400 text-center py-6">Belum ada kegiatan rutin pada periode ini.</p>
                                ) : (
                                    visibleRoutines.map((r) => {
                                        const canModify = isKabid || Number(r.createdById) === Number(user?.id);
                                        const freqLabel = FREQUENCIES.find((f) => f.value === r.frequency)?.label || r.frequency;
                                        return (
                                            <div key={r.id} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2">
                                                <div className="flex items-start justify-between gap-2">
                                                    <div>
                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                            <span className="font-bold text-sm text-slate-800">{r.title}</span>
                                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                                                {freqLabel}
                                                            </span>
                                                            {r.entryDate && (
                                                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                                                                    Tgl: {dayjs(r.entryDate).format('DD MMM')}
                                                                </span>
                                                            )}
                                                            {r.isCarryOver && (
                                                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                                                                    Lanjutan (Belum Capai Target)
                                                                </span>
                                                            )}
                                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                                                r.status === 'SELESAI'
                                                                    ? 'bg-emerald-100 text-emerald-700 border-emerald-200'
                                                                    : r.status === 'BELUM'
                                                                        ? 'bg-rose-100 text-rose-700 border-rose-200'
                                                                        : 'bg-blue-100 text-blue-700 border-blue-200'
                                                            }`}>
                                                                {r.status === 'SELESAI' ? 'Selesai' : r.status === 'BELUM' ? 'Belum' : 'On Progress'}
                                                            </span>
                                                        </div>
                                                        <p className="text-xs text-slate-600 mt-1">
                                                            <b>Target:</b> {r.targetDescription}
                                                        </p>
                                                        {(r.metricValue || r.metricTarget) && (
                                                            <p className="text-xs text-slate-700 mt-0.5">
                                                                <b>Ukuran ({r.metricType}):</b> {r.metricValue || '-'} {r.metricTarget ? `/ ${r.metricTarget}` : ''}
                                                            </p>
                                                        )}
                                                        {r.notes && (
                                                            <p className="text-xs text-slate-600 mt-0.5 italic">
                                                                <b>Catatan:</b> {r.notes}
                                                            </p>
                                                        )}
                                                        <p className="text-[10px] text-slate-400 mt-1">Diisi oleh: {r.createdByName || '-'}</p>
                                                    </div>

                                                    {canModify && (
                                                        <div className="flex items-center gap-1 shrink-0">
                                                            <button
                                                                type="button"
                                                                onClick={() => openEditRoutine(r)}
                                                                className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg cursor-pointer"
                                                            >
                                                                <Edit3 size={14} />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleDeleteRoutine(r.id)}
                                                                className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                                                            >
                                                                <Trash2 size={14} />
                                                            </button>
                                                        </div>
                                                    )}
                                                </div>

                                                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                                    {r.photoUrl ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => setLightboxPhoto?.(getMediaUrl(r.photoUrl))}
                                                            className="inline-flex items-center gap-1.5 text-[11px] font-bold text-blue-600 hover:underline cursor-pointer"
                                                        >
                                                            <ImageIcon size={13} /> Lihat Foto Bukti
                                                        </button>
                                                    ) : <span />}

                                                    {(() => {
                                                        const logs = Array.isArray(r.entryLogs) && r.entryLogs.length > 0
                                                            ? r.entryLogs
                                                            : [{
                                                                entryDate: r.entryDate,
                                                                metricValue: r.metricValue || '-',
                                                                metricTarget: r.metricTarget || '',
                                                                status: r.status,
                                                                notes: r.notes || '',
                                                                photoUrl: r.photoUrl || null,
                                                                actorName: r.createdByName || '-',
                                                                loggedAt: r.updatedAt || r.createdAt
                                                            }];
                                                        const isOpen = Boolean(expandedRoutineLogs[r.id]);
                                                        return (
                                                            <button
                                                                type="button"
                                                                onClick={() => setExpandedRoutineLogs((p) => ({ ...p, [r.id]: !p[r.id] }))}
                                                                className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 hover:text-indigo-700 cursor-pointer"
                                                            >
                                                                <History size={12} />
                                                                Riwayat Pengisian ({logs.length})
                                                                {isOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                                                            </button>
                                                        );
                                                    })()}
                                                </div>

                                                {expandedRoutineLogs[r.id] && (() => {
                                                    const logs = Array.isArray(r.entryLogs) && r.entryLogs.length > 0
                                                        ? r.entryLogs
                                                        : [{
                                                            entryDate: r.entryDate,
                                                            metricValue: r.metricValue || '-',
                                                            metricTarget: r.metricTarget || '',
                                                            status: r.status,
                                                            notes: r.notes || '',
                                                            photoUrl: r.photoUrl || null,
                                                            actorName: r.createdByName || '-',
                                                            loggedAt: r.updatedAt || r.createdAt
                                                        }];
                                                    return (
                                                        <div className="mt-2 pt-2 border-t border-slate-200/80 space-y-1.5">
                                                            {logs.map((lg, lIdx) => (
                                                                <div key={lIdx} className="p-2 rounded-lg bg-white border border-slate-200/80 text-[11px] flex items-start justify-between gap-2">
                                                                    <div className="space-y-0.5 min-w-0 flex-1">
                                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                                            <span className="font-bold text-slate-800">
                                                                                {lg.entryDate ? dayjs(lg.entryDate).format('DD MMM YYYY') : '-'}
                                                                            </span>
                                                                            <span className="font-bold text-indigo-700">
                                                                                {lg.metricValue || '-'}{lg.metricTarget ? ` / ${lg.metricTarget}` : ''}
                                                                            </span>
                                                                            <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                                                                lg.status === 'SELESAI'
                                                                                    ? 'bg-emerald-100 text-emerald-700'
                                                                                    : lg.status === 'BELUM'
                                                                                        ? 'bg-rose-100 text-rose-700'
                                                                                        : 'bg-blue-100 text-blue-700'
                                                                            }`}>
                                                                                {lg.status === 'SELESAI' ? 'Selesai' : lg.status === 'BELUM' ? 'Belum' : 'On Progress'}
                                                                            </span>
                                                                        </div>
                                                                        {lg.notes && (
                                                                            <p className="text-slate-600 italic">{lg.notes}</p>
                                                                        )}
                                                                        <p className="text-[10px] text-slate-400">
                                                                            Oleh: {lg.actorName || '-'}
                                                                            {lg.loggedAt ? ` • ${dayjs(lg.loggedAt).format('HH:mm')}` : ''}
                                                                        </p>
                                                                    </div>
                                                                    {lg.photoUrl && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => setLightboxPhoto?.(getMediaUrl(lg.photoUrl))}
                                                                            className="text-[10px] font-bold text-blue-600 hover:underline shrink-0 cursor-pointer"
                                                                        >
                                                                            Foto
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            ))}
                                                        </div>
                                                    );
                                                })()}
                                            </div>
                                        );
                                    })
                                )}
                            </div>
                        </div>

                        {/* SECTION 2: PEKERJAAN INSIDENTIL */}
                        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs flex flex-col overflow-hidden">
                            <div className="px-4 sm:px-5 py-3.5 bg-amber-50/70 border-b border-amber-100 flex items-center justify-between gap-2">
                                <div>
                                    <h3 className="text-sm font-black text-amber-900 flex items-center gap-1.5">
                                        <Zap size={16} className="text-amber-600" />
                                        Pekerjaan Insidentil ({incidentals.length})
                                    </h3>
                                    <p className="text-[11px] text-amber-800">Asal permintaan, prioritas, status/% atau menunggu keputusan.</p>
                                </div>
                                <button
                                    type="button"
                                    onClick={openCreateIncidental}
                                    className="px-3 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold flex items-center gap-1 shadow-xs cursor-pointer shrink-0"
                                >
                                    <Plus size={14} /> Tambah Insidentil
                                </button>
                            </div>

                            <div className="p-4 space-y-3">
                                {incidentals.length === 0 ? (
                                    <p className="text-xs text-slate-400 text-center py-6">Belum ada kegiatan insidentil pada periode ini.</p>
                                ) : (
                                    incidentals.map((inc) => {
                                        const canModify = isKabid || Number(inc.createdById) === Number(user?.id);
                                        const srcLabel = REQUEST_SOURCES.find((s) => s.value === inc.requestSource)?.label || inc.requestSource;
                                        const prioMeta = PRIORITIES.find((p) => p.value === inc.priority) || PRIORITIES[1];
                                        const stMeta = INCIDENTAL_STATUSES.find((s) => s.value === inc.status) || INCIDENTAL_STATUSES[0];
                                        return (
                                            <div key={inc.id} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2">
                                                <div className="flex items-start justify-between gap-2">
                                                    <div className="space-y-1">
                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200/80 text-slate-700">
                                                                {srcLabel}
                                                            </span>
                                                            {inc.isCarryOver && (
                                                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                                                                    Lanjutan (Belum Selesai)
                                                                </span>
                                                            )}
                                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${prioMeta.cls}`}>
                                                                {prioMeta.label}
                                                            </span>
                                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${stMeta.cls}`}>
                                                                {inc.status === 'DIPROSES' ? `Diproses (${inc.progressPercent || 0}%)` : stMeta.label}
                                                            </span>
                                                        </div>
                                                        <p className="text-xs sm:text-sm font-semibold text-slate-800">{inc.summary}</p>
                                                        {inc.notes && (
                                                            <p className="text-xs text-slate-600 mt-0.5 italic">
                                                                <b>Catatan:</b> {inc.notes}
                                                            </p>
                                                        )}
                                                        <p className="text-[10px] text-slate-400">Diisi oleh: {inc.createdByName || '-'}</p>
                                                    </div>

                                                    {canModify && (
                                                        <div className="flex items-center gap-1 shrink-0">
                                                            <button
                                                                type="button"
                                                                onClick={() => openEditIncidental(inc)}
                                                                className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg cursor-pointer"
                                                            >
                                                                <Edit3 size={14} />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleDeleteIncidental(inc.id)}
                                                                className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                                                            >
                                                                <Trash2 size={14} />
                                                            </button>
                                                        </div>
                                                    )}
                                                </div>

                                                {inc.photoUrl && (
                                                    <button
                                                        type="button"
                                                        onClick={() => setLightboxPhoto?.(getMediaUrl(inc.photoUrl))}
                                                        className="inline-flex items-center gap-1.5 text-[11px] font-bold text-blue-600 hover:underline cursor-pointer"
                                                    >
                                                        <ImageIcon size={13} /> Lihat Foto Bukti
                                                    </button>
                                                )}
                                            </div>
                                        );
                                    })
                                )}
                            </div>
                        </div>
                    </div>

                    {/* SECTION 3: KENDALA DAN DUKUNGAN YANG DIBUTUHKAN */}
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
                        <div className="px-4 sm:px-5 py-3.5 bg-rose-50/70 border-b border-rose-100 flex items-center justify-between gap-2">
                            <div>
                                <h3 className="text-sm font-black text-rose-900 flex items-center gap-1.5">
                                    <AlertTriangle size={16} className="text-rose-600" />
                                    Kendala &amp; Dukungan yang Dibutuhkan ({obstacles.length})
                                </h3>
                                <p className="text-[11px] text-rose-800">Otomatis masuk ke tabel Kendala di Laporan Pekanan Bidang Sarana.</p>
                            </div>
                            <button
                                type="button"
                                onClick={openCreateObstacle}
                                className="px-3 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold flex items-center gap-1 shadow-xs cursor-pointer shrink-0"
                            >
                                <Plus size={14} /> Tambah Kendala
                            </button>
                        </div>

                        <div className="p-4 space-y-3">
                            {obstacles.length === 0 ? (
                                <p className="text-xs text-slate-400 text-center py-5">Tidak ada kendala yang dilaporkan pada periode ini.</p>
                            ) : (
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                    {obstacles.map((obs) => {
                                        const canModify = isKabid || Number(obs.createdById) === Number(user?.id);
                                        return (
                                            <div key={obs.id} className="p-3.5 rounded-xl border border-rose-200/70 bg-rose-50/20 space-y-1.5">
                                                <div className="flex items-start justify-between gap-2">
                                                    <div className="space-y-1 flex-1">
                                                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                                            obs.status === 'RESOLVED'
                                                                ? 'bg-emerald-100 text-emerald-700 border-emerald-200'
                                                                : 'bg-rose-100 text-rose-700 border-rose-200'
                                                        }`}>
                                                            {obs.status === 'RESOLVED' ? 'Tertangani' : 'Terbuka (Open)'}
                                                        </span>
                                                        <p className="text-xs sm:text-sm font-bold text-slate-800">{obs.obstacle}</p>
                                                    </div>
                                                    {canModify && (
                                                        <div className="flex items-center gap-1 shrink-0">
                                                            <button type="button" onClick={() => openEditObstacle(obs)} className="p-1.5 text-slate-500 hover:text-blue-600 rounded-lg cursor-pointer"><Edit3 size={14} /></button>
                                                            <button type="button" onClick={() => handleDeleteObstacle(obs.id)} className="p-1.5 text-slate-500 hover:text-rose-600 rounded-lg cursor-pointer"><Trash2 size={14} /></button>
                                                        </div>
                                                    )}
                                                </div>
                                                {obs.impact && <p className="text-xs text-slate-600"><b>Dampak:</b> {obs.impact}</p>}
                                                {obs.actionTaken && <p className="text-xs text-slate-600"><b>Tindakan:</b> {obs.actionTaken}</p>}
                                                {obs.supportNeeded && <p className="text-xs text-rose-700 font-semibold"><b>Dukungan Dibutuhkan:</b> {obs.supportNeeded}</p>}
                                                <p className="text-[10px] text-slate-400">Dilaporkan oleh: {obs.createdByName || '-'}</p>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* SECTION 4: RENCANA KERJA PEKAN DEPAN (DIBUKA HARI JUMAT ATAU KAMIS JIKA JUMAT LIBUR NASIONAL) */}
                    {nextWeekWindow.isOpen && (
                    <div className="bg-white rounded-2xl border border-indigo-200/80 shadow-2xs overflow-hidden">
                        <div className="px-4 sm:px-5 py-3.5 bg-indigo-50/70 border-b border-indigo-100 flex items-center justify-between gap-2">
                            <div>
                                <h3 className="text-sm font-black text-indigo-900 flex flex-wrap items-center gap-1.5">
                                    <Calendar size={16} className="text-indigo-600" />
                                    <span>Rencana Kerja Pekan Depan ({nextWeekPlans.length})</span>
                                    {nextWeekWindow.isFridayHoliday && (
                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                                            Dibuka Kamis (Jumat Libur: {nextWeekWindow.fridayHolidayReason})
                                        </span>
                                    )}
                                </h3>
                                <p className="text-[11px] text-indigo-800">
                                    Diisi oleh staff terkait pada hari Jumat (atau Kamis jika Jumat libur nasional) untuk masuk ke Tabel 5 Target Pekan Depan Laporan Pekanan.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={openCreateNextWeek}
                                className="px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1 shadow-xs cursor-pointer shrink-0"
                            >
                                <Plus size={14} /> Tambah Rencana
                            </button>
                        </div>

                        <div className="p-4">
                            {nextWeekPlans.length === 0 ? (
                                <p className="text-xs text-slate-400 text-center py-5">
                                    Belum ada rencana kerja pekan depan yang dibuat oleh staff terkait.
                                </p>
                            ) : (
                                <div className="overflow-x-auto">
                                    <table className="w-full text-xs text-left border-collapse">
                                        <thead>
                                            <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                                                <th className="p-2.5 w-10">No</th>
                                                <th className="p-2.5 w-32">Jenis</th>
                                                <th className="p-2.5">Nama Kegiatan</th>
                                                <th className="p-2.5">Kegiatan yang Akan Dilakukan</th>
                                                <th className="p-2.5 w-40">Perkiraan Selesai</th>
                                                <th className="p-2.5 w-20 text-right">Aksi</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                            {nextWeekPlans.map((plan, idx) => {
                                                const canModify = isKabid || Number(plan.createdById) === Number(user?.id);
                                                return (
                                                    <tr key={plan.id} className="hover:bg-slate-50/70">
                                                        <td className="p-2.5 font-mono text-slate-400">{idx + 1}</td>
                                                        <td className="p-2.5">
                                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                                                plan.category === 'Proyek'
                                                                    ? 'bg-blue-50 text-blue-700 border-blue-200'
                                                                    : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                                            }`}>
                                                                {plan.category}
                                                            </span>
                                                        </td>
                                                        <td className="p-2.5 font-bold text-slate-800">
                                                            {plan.activityName}
                                                            <div className="text-[10px] font-normal text-slate-400">Oleh: {plan.createdByName || '-'}</div>
                                                        </td>
                                                        <td className="p-2.5 text-slate-600 whitespace-pre-line">{plan.target}</td>
                                                        <td className="p-2.5 text-slate-700 font-medium">{plan.estimatedFinish || 'Pekan depan'}</td>
                                                        <td className="p-2.5 text-right">
                                                            {canModify && (
                                                                <div className="inline-flex items-center gap-1">
                                                                    <button type="button" onClick={() => openEditNextWeek(plan)} className="p-1 text-slate-500 hover:text-blue-600 rounded cursor-pointer"><Edit3 size={14} /></button>
                                                                    <button type="button" onClick={() => handleDeleteNextWeek(plan.id)} className="p-1 text-slate-500 hover:text-rose-600 rounded cursor-pointer"><Trash2 size={14} /></button>
                                                                </div>
                                                            )}
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    </div>
                    )}

                    {/* SECTION 5: HAL YANG PERLU KEPUTUSAN */}
                    <div className="bg-white rounded-2xl border border-purple-200/80 shadow-2xs overflow-hidden">
                        <div className="px-4 sm:px-5 py-3.5 bg-purple-50/70 border-b border-purple-100 flex items-center justify-between gap-2">
                            <div>
                                <h3 className="text-sm font-black text-purple-900 flex items-center gap-1.5">
                                    <HelpCircle size={16} className="text-purple-600" />
                                    Hal yang Perlu Keputusan ({decisionsNeeded.length})
                                </h3>
                                <p className="text-[11px] text-purple-800">
                                    Otomatis masuk ke bagian E (Hal yang Perlu Keputusan) pada Laporan Pekanan Bidang Sarana.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={openCreateDecision}
                                className="px-3 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold flex items-center gap-1 shadow-xs cursor-pointer shrink-0"
                            >
                                <Plus size={14} /> Tambah Keputusan
                            </button>
                        </div>

                        <div className="p-4">
                            {decisionsNeeded.length === 0 ? (
                                <p className="text-xs text-slate-400 text-center py-5">
                                    Belum ada hal yang perlu diputuskan pada periode ini.
                                </p>
                            ) : (
                                <div className="overflow-x-auto">
                                    <table className="w-full text-xs text-left border-collapse">
                                        <thead>
                                            <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                                                <th className="p-2.5 w-10">No</th>
                                                <th className="p-2.5">Hal yang Perlu Diputuskan</th>
                                                <th className="p-2.5">Alasan</th>
                                                <th className="p-2.5">Rekomendasi</th>
                                                <th className="p-2.5">Dampak Jika Tidak Diputuskan</th>
                                                <th className="p-2.5 w-28">Status</th>
                                                <th className="p-2.5 w-20 text-right">Aksi</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                            {decisionsNeeded.map((dec, idx) => {
                                                const canModify = isKabid || Number(dec.createdById) === Number(user?.id);
                                                return (
                                                    <tr key={dec.id} className="hover:bg-slate-50/70">
                                                        <td className="p-2.5 font-mono text-slate-400">{idx + 1}</td>
                                                        <td className="p-2.5 font-bold text-slate-800">
                                                            {dec.decisionTopic}
                                                            <div className="text-[10px] font-normal text-slate-400">Oleh: {dec.createdByName || '-'}</div>
                                                        </td>
                                                        <td className="p-2.5 text-slate-600">{dec.reason || '-'}</td>
                                                        <td className="p-2.5 text-slate-600">{dec.recommendation || '-'}</td>
                                                        <td className="p-2.5 text-slate-600">{dec.impactIfUndecided || '-'}</td>
                                                        <td className="p-2.5">
                                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                                                dec.status === 'DECIDED'
                                                                    ? 'bg-emerald-100 text-emerald-700 border-emerald-200'
                                                                    : 'bg-purple-100 text-purple-700 border-purple-200'
                                                            }`}>
                                                                {dec.status === 'DECIDED' ? 'Diputuskan' : 'Menunggu'}
                                                            </span>
                                                        </td>
                                                        <td className="p-2.5 text-right">
                                                            {canModify && (
                                                                <div className="inline-flex items-center gap-1">
                                                                    <button type="button" onClick={() => openEditDecision(dec)} className="p-1 text-slate-500 hover:text-blue-600 rounded cursor-pointer"><Edit3 size={14} /></button>
                                                                    <button type="button" onClick={() => handleDeleteDecision(dec.id)} className="p-1 text-slate-500 hover:text-rose-600 rounded cursor-pointer"><Trash2 size={14} /></button>
                                                                </div>
                                                            )}
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    </div>
                </>
            )}

            {/* Modal Rencana Kerja Pekan Depan */}
            {showNextWeekModal && (
                <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
                    <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden my-auto">
                        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                            <div>
                                <h3 className="text-base font-extrabold text-slate-800">
                                    {editingNextWeekPlan ? 'Edit Rencana Pekan Depan' : 'Tambah Rencana Pekan Depan'}
                                </h3>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Masuk ke Tabel Target Pekan Depan pada Laporan Pekanan Bidang Sarana.
                                </p>
                            </div>
                            <button type="button" onClick={() => setShowNextWeekModal(false)} className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer">
                                <X size={18} />
                            </button>
                        </div>

                        <form onSubmit={handleSaveNextWeek} className="flex-1 min-h-0 overflow-y-auto p-5 space-y-3.5">
                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Jenis Kegiatan</label>
                                <select
                                    value={nextWeekForm.category}
                                    onChange={(e) => {
                                        const nextCat = e.target.value;
                                        if (nextCat !== 'Proyek') {
                                            setSelectedNextWeekProjectId('');
                                            setSelectedProjectItemKeys([]);
                                        }
                                        setNextWeekForm({ ...nextWeekForm, category: nextCat });
                                    }}
                                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500"
                                >
                                    <option value="Non Proyek">Non Proyek</option>
                                    <option value="Proyek">Proyek</option>
                                </select>
                            </div>

                            {nextWeekForm.category === 'Proyek' && (
                                <div className="p-3.5 bg-blue-50/70 border border-blue-200 rounded-xl space-y-3">
                                    <div>
                                        <label className="block text-[11px] font-bold text-blue-900 uppercase mb-1">
                                            Pilih Proyek Tahunan (Bisa Pilih Beberapa Langkah / Sub-langkah)
                                        </label>
                                        <select
                                            value={selectedNextWeekProjectId}
                                            onChange={(e) => handleSelectNextWeekProject(e.target.value)}
                                            className="w-full px-3 py-2 bg-white border border-blue-200 rounded-lg text-xs font-bold outline-none"
                                        >
                                            <option value="">-- Pilih Proyek Tahunan (atau ketik manual) --</option>
                                            {availablePlanProjects.map((p) => (
                                                <option key={p.id} value={String(p.id)}>
                                                    {p.name} ({p.accumulatedProgress || 0}%)
                                                </option>
                                            ))}
                                        </select>
                                    </div>

                                    {selectedNextWeekProject && (
                                        <div className="space-y-2">
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <span className="text-[11px] font-bold text-blue-800">
                                                    Centang Langkah / Sub-langkah ({selectedProjectItemKeys.length} dipilih):
                                                </span>
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    {selectedProjectChecklist.flatItems.some((it) => it.isMine && it.progress < 100) && (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                const myKeys = selectedProjectChecklist.flatItems
                                                                    .filter((it) => it.isMine && it.progress < 100)
                                                                    .map((it) => it.key);
                                                                applyNextWeekProjectSelection(myKeys, selectedNextWeekProject, selectedProjectChecklist.flatItems);
                                                            }}
                                                            className="px-2 py-1 bg-indigo-100 hover:bg-indigo-200 text-indigo-800 rounded-lg text-[10px] font-bold cursor-pointer"
                                                        >
                                                            Pilih Tugas Saya (&lt;100%)
                                                        </button>
                                                    )}
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            const unfinishedKeys = selectedProjectChecklist.flatItems
                                                                .filter((it) => it.progress < 100)
                                                                .map((it) => it.key);
                                                            applyNextWeekProjectSelection(unfinishedKeys, selectedNextWeekProject, selectedProjectChecklist.flatItems);
                                                        }}
                                                        className="px-2 py-1 bg-white hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-[10px] font-bold cursor-pointer"
                                                    >
                                                        Pilih Semua (&lt;100%)
                                                    </button>
                                                    {selectedProjectItemKeys.length > 0 && (
                                                        <button
                                                            type="button"
                                                            onClick={() => applyNextWeekProjectSelection([], selectedNextWeekProject, selectedProjectChecklist.flatItems)}
                                                            className="px-2 py-1 bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 rounded-lg text-[10px] font-bold cursor-pointer"
                                                        >
                                                            Kosongkan
                                                        </button>
                                                    )}
                                                </div>
                                            </div>

                                            {selectedProjectChecklist.flatItems.length === 0 ? (
                                                <p className="text-[11px] text-slate-500 italic bg-white p-2.5 rounded-lg border border-blue-100">
                                                    Belum ada langkah atau sub-langkah pada proyek ini yang tersedia untuk Anda.
                                                </p>
                                            ) : (
                                                <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
                                                    {selectedProjectChecklist.groups.map((grp) => {
                                                        if (grp.type === 'SINGLE') {
                                                            const it = grp.item;
                                                            const checked = selectedProjectItemKeys.includes(it.key);
                                                            return (
                                                                <label
                                                                    key={it.key}
                                                                    className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer transition text-xs ${
                                                                        checked
                                                                            ? 'bg-white border-blue-400 ring-1 ring-blue-200'
                                                                            : 'bg-white/80 border-slate-200 hover:border-blue-300'
                                                                    }`}
                                                                >
                                                                    <input
                                                                        type="checkbox"
                                                                        checked={checked}
                                                                        onChange={() => toggleNextWeekProjectItem(it.key)}
                                                                        className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                                                                    />
                                                                    <div className="min-w-0 flex-1 space-y-0.5">
                                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                                            <span className="font-bold text-slate-800">{grp.stepOrder}. {it.displayTitle}</span>
                                                                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                                                                it.progress >= 100 ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-100 text-blue-700'
                                                                            }`}>
                                                                                {it.progress}%
                                                                            </span>
                                                                            {it.isMine && (
                                                                                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-indigo-100 text-indigo-700">PIC Anda</span>
                                                                            )}
                                                                        </div>
                                                                        <div className="text-[10px] text-slate-500 flex flex-wrap gap-2">
                                                                            {it.picName && <span>PIC: {it.picName}</span>}
                                                                            {it.estDate && <span>Target: {dayjs(it.estDate).locale('id').format('DD MMM YYYY')}</span>}
                                                                        </div>
                                                                    </div>
                                                                </label>
                                                            );
                                                        }

                                                        const groupAllSelected = grp.items.every((it) => selectedProjectItemKeys.includes(it.key));
                                                        return (
                                                            <div key={grp.stepId} className="p-2.5 rounded-lg bg-white border border-slate-200 space-y-1.5">
                                                                <div className="flex items-center justify-between gap-2 pb-1 border-b border-slate-100">
                                                                    <span className="text-[11px] font-extrabold text-slate-700">
                                                                        Langkah {grp.stepOrder}: {grp.stepTitle}
                                                                    </span>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => {
                                                                            const grpKeys = grp.items.map((it) => it.key);
                                                                            const nextKeys = groupAllSelected
                                                                                ? selectedProjectItemKeys.filter((k) => !grpKeys.includes(k))
                                                                                : [...new Set([...selectedProjectItemKeys, ...grpKeys])];
                                                                            applyNextWeekProjectSelection(nextKeys, selectedNextWeekProject, selectedProjectChecklist.flatItems);
                                                                        }}
                                                                        className="text-[10px] font-bold text-blue-600 hover:underline cursor-pointer shrink-0"
                                                                    >
                                                                        {groupAllSelected ? 'Batal Semua Sub' : 'Pilih Semua Sub'}
                                                                    </button>
                                                                </div>
                                                                <div className="space-y-1 pl-1">
                                                                    {grp.items.map((it) => {
                                                                        const checked = selectedProjectItemKeys.includes(it.key);
                                                                        return (
                                                                            <label
                                                                                key={it.key}
                                                                                className={`flex items-start gap-2 p-2 rounded-lg border cursor-pointer transition text-xs ${
                                                                                    checked
                                                                                        ? 'bg-blue-50/70 border-blue-300'
                                                                                        : 'bg-slate-50/60 border-slate-100 hover:border-blue-200'
                                                                                }`}
                                                                            >
                                                                                <input
                                                                                    type="checkbox"
                                                                                    checked={checked}
                                                                                    onChange={() => toggleNextWeekProjectItem(it.key)}
                                                                                    className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                                                                                />
                                                                                <div className="min-w-0 flex-1 space-y-0.5">
                                                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                                                        <span className="font-semibold text-slate-800">{it.displayTitle}</span>
                                                                                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                                                                            it.progress >= 100 ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-100 text-blue-700'
                                                                                        }`}>
                                                                                            {it.progress}%
                                                                                        </span>
                                                                                        {it.isMine && (
                                                                                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-indigo-100 text-indigo-700">PIC Anda</span>
                                                                                        )}
                                                                                    </div>
                                                                                    <div className="text-[10px] text-slate-500 flex flex-wrap gap-2">
                                                                                        {it.picName && <span>PIC: {it.picName}</span>}
                                                                                        {it.estDate && <span>Target: {dayjs(it.estDate).locale('id').format('DD MMM YYYY')}</span>}
                                                                                    </div>
                                                                                </div>
                                                                            </label>
                                                                        );
                                                                    })}
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}

                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Nama Kegiatan *</label>
                                <input
                                    type="text"
                                    required
                                    value={nextWeekForm.activityName}
                                    onChange={(e) => setNextWeekForm({ ...nextWeekForm, activityName: e.target.value })}
                                    placeholder={nextWeekForm.category === 'Proyek' ? 'Nama Proyek Tahunan...' : 'Mis. Koordinasi Vendor Maintenance AC'}
                                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:ring-2 focus:ring-indigo-500"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Kegiatan yang Akan Dilakukan *</label>
                                <textarea
                                    rows={nextWeekForm.category === 'Proyek' ? 4 : 2}
                                    required
                                    value={nextWeekForm.target}
                                    onChange={(e) => setNextWeekForm({ ...nextWeekForm, target: e.target.value })}
                                    placeholder={nextWeekForm.category === 'Proyek' ? 'Otomatis terisi dari langkah/sub-langkah yang dipilih, atau ketik manual...' : 'Uraikan kegiatan yang akan dilakukan pekan depan...'}
                                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:ring-2 focus:ring-indigo-500 leading-relaxed"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Perkiraan Selesai</label>
                                <input
                                    type="text"
                                    value={nextWeekForm.estimatedFinish}
                                    onChange={(e) => setNextWeekForm({ ...nextWeekForm, estimatedFinish: e.target.value })}
                                    placeholder="Mis. Rabu pekan depan / 12 Des 2026"
                                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:ring-2 focus:ring-indigo-500"
                                />
                            </div>

                            <div className="pt-2 border-t border-slate-100 flex justify-end gap-2">
                                <button
                                    type="button"
                                    onClick={() => setShowNextWeekModal(false)}
                                    className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-bold text-slate-600 cursor-pointer"
                                >
                                    Batal
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingNextWeek}
                                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                >
                                    {savingNextWeek ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                                    Simpan Rencana
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Modal Template Rutin & ACC Kabid */}
            {showTemplateModal && (
                <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
                    <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden my-auto">
                        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                            <div>
                                <h3 className="text-base font-extrabold text-slate-800">Template Kegiatan Rutin (ACC Kepala Bidang Sarana)</h3>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Usulan template dari staff dapat diedit/direvisi selama masa pengajuan dan wajib di-ACC Kepala Bidang Sarana sebelum aktif digunakan.
                                </p>
                            </div>
                            <button type="button" onClick={closeTemplateModal} className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"><X size={18} /></button>
                        </div>

                        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-5">
                            {/* Form Ajukan / Edit / Revisi Template */}
                            <form
                                ref={templateFormRef}
                                onSubmit={handleSaveTemplate}
                                className={`p-4 border rounded-2xl space-y-3 transition ${
                                    editingTemplate
                                        ? (editingTemplate.approvalStatus === 'REJECTED'
                                            ? 'bg-amber-50/80 border-amber-300'
                                            : 'bg-indigo-50/70 border-indigo-300')
                                        : 'bg-slate-50 border-slate-200'
                                }`}
                            >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <h4 className="text-xs font-black uppercase text-slate-700 flex flex-wrap items-center gap-1.5">
                                        {editingTemplate ? (
                                            <>
                                                <Edit3 size={13} className="text-indigo-600" />
                                                <span>
                                                    {isKabid && Number(editingTemplate.createdById) !== Number(user?.id)
                                                        ? 'Edit / Revisi Pengajuan Template Staff'
                                                        : editingTemplate.approvalStatus === 'REJECTED'
                                                            ? 'Revisi & Ajukan Ulang Template'
                                                            : 'Edit Pengajuan Template'}
                                                </span>
                                                {editingTemplate.createdByName && Number(editingTemplate.createdById) !== Number(user?.id) && (
                                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white border border-indigo-200 text-indigo-700 normal-case">
                                                        Pengaju: {editingTemplate.createdByName}
                                                    </span>
                                                )}
                                            </>
                                        ) : (
                                            <span>{isKabid ? '+ Buat Template Rutin Baru (Langsung Aktif)' : '+ Ajukan Template Rutin Baru (Menunggu ACC Kabid)'}</span>
                                        )}
                                    </h4>
                                    {editingTemplate && (
                                        <button
                                            type="button"
                                            onClick={resetTemplateForm}
                                            className="px-2.5 py-1 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg text-[11px] font-bold text-slate-600 flex items-center gap-1 cursor-pointer"
                                        >
                                            <X size={12} /> Batal Edit
                                        </button>
                                    )}
                                </div>

                                {editingTemplate?.rejectionNote && (
                                    <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-[11px] text-rose-700 flex items-start gap-2">
                                        <AlertTriangle size={14} className="shrink-0 mt-0.5 text-rose-600" />
                                        <div>
                                            <span className="font-bold">Catatan Revisi Kepala Bidang: </span>
                                            <span>{editingTemplate.rejectionNote}</span>
                                        </div>
                                    </div>
                                )}

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <input
                                        type="text"
                                        required
                                        value={templateForm.title}
                                        onChange={(e) => setTemplateForm({ ...templateForm, title: e.target.value })}
                                        placeholder="Nama kegiatan rutin..."
                                        className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium outline-none"
                                    />
                                    <input
                                        type="text"
                                        required
                                        value={templateForm.targetDescription}
                                        onChange={(e) => setTemplateForm({ ...templateForm, targetDescription: e.target.value })}
                                        placeholder="Target kegiatan..."
                                        className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium outline-none"
                                    />
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                    <select
                                        value={templateForm.frequency}
                                        onChange={(e) => {
                                            const nextFreq = e.target.value;
                                            setTemplateForm((prev) => ({
                                                ...prev,
                                                frequency: nextFreq,
                                                metricTarget:
                                                    nextFreq === 'SESUAI_KEBUTUHAN' && !prev.metricTarget
                                                        ? 'Sesuai Permintaan'
                                                        : prev.metricTarget
                                            }));
                                        }}
                                        className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold outline-none"
                                    >
                                        {FREQUENCIES.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
                                    </select>
                                    <select
                                        value={templateForm.metricType}
                                        onChange={(e) => {
                                            const nextType = e.target.value;
                                            setTemplateForm((prev) => ({
                                                ...prev,
                                                metricType: nextType,
                                                metricTarget:
                                                    nextType === 'PERSENTASE'
                                                        ? '100%'
                                                        : nextType === 'SUDAH_BELUM'
                                                            ? 'Sudah'
                                                            : (['100%', 'Sudah'].includes(prev.metricTarget) ? '' : prev.metricTarget)
                                            }));
                                        }}
                                        className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold outline-none"
                                    >
                                        {METRIC_TYPES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                                    </select>
                                    <input
                                        type="text"
                                        required
                                        value={templateForm.metricTarget}
                                        onChange={(e) => setTemplateForm({ ...templateForm, metricTarget: e.target.value })}
                                        placeholder={templateForm.metricType === 'PERSENTASE' ? 'Target ukuran (mis. 100%) *' : 'Target ukuran (mis. 20 Warid / Sudah) *'}
                                        className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs outline-none"
                                    />
                                </div>
                                <div className="flex flex-wrap justify-end gap-2">
                                    {editingTemplate ? (
                                        <>
                                            <button
                                                type="submit"
                                                disabled={savingTemplate}
                                                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                            >
                                                {savingTemplate ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
                                                <span>
                                                    {!isKabid && editingTemplate.approvalStatus === 'REJECTED'
                                                        ? 'Simpan Revisi & Ajukan Ulang'
                                                        : 'Simpan Perubahan'}
                                                </span>
                                            </button>
                                            {isKabid && editingTemplate.approvalStatus !== 'APPROVED' && (
                                                <button
                                                    type="button"
                                                    disabled={savingTemplate}
                                                    onClick={handleSaveAndApproveTemplate}
                                                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                                >
                                                    {savingTemplate ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                                                    <span>Simpan &amp; ACC</span>
                                                </button>
                                            )}
                                        </>
                                    ) : (
                                        <button
                                            type="submit"
                                            disabled={savingTemplate}
                                            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                        >
                                            {savingTemplate ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
                                            <span>{isKabid ? 'Simpan & Aktifkan Template' : 'Ajukan ke Kabid'}</span>
                                        </button>
                                    )}
                                </div>
                            </form>

                            {/* Daftar Template */}
                            {(() => {
                                const renderTemplateCard = (tpl) => {
                                    const isOwner = Number(tpl.createdById) === Number(user?.id);
                                    const canEditOrDelete = isKabid || (isOwner && tpl.approvalStatus !== 'APPROVED');
                                    const isEditingThis = editingTemplate?.id === tpl.id;
                                    const isRejectingThis = rejectingTemplateId === tpl.id;

                                    return (
                                        <div
                                            key={tpl.id}
                                            className={`p-3.5 rounded-xl border bg-white space-y-2.5 transition ${
                                                isEditingThis ? 'border-indigo-400 ring-2 ring-indigo-100' : 'border-slate-200'
                                            }`}
                                        >
                                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                                <div className="space-y-1">
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <span className="font-bold text-xs sm:text-sm text-slate-800">{tpl.title}</span>
                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">{tpl.frequency}</span>
                                                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                                            tpl.approvalStatus === 'APPROVED'
                                                                ? 'bg-emerald-100 text-emerald-700 border-emerald-200'
                                                                : tpl.approvalStatus === 'REJECTED'
                                                                    ? 'bg-rose-100 text-rose-700 border-rose-200'
                                                                    : 'bg-amber-100 text-amber-800 border-amber-200'
                                                        }`}>
                                                            {tpl.approvalStatus === 'APPROVED'
                                                                ? 'Disetujui (ACC)'
                                                                : tpl.approvalStatus === 'REJECTED'
                                                                    ? 'Perlu Revisi / Ditolak'
                                                                    : 'Menunggu ACC Kabid'}
                                                        </span>
                                                    </div>
                                                    <p className="text-xs text-slate-600">Target: {tpl.targetDescription} {tpl.metricTarget ? `(${tpl.metricTarget})` : ''}</p>
                                                    <p className="text-[10px] text-slate-400">Pemilik / Pengaju: {tpl.createdByName || '-'}</p>
                                                    {tpl.rejectionNote && (
                                                        <p className="text-[11px] text-rose-600 italic">Catatan revisi: {tpl.rejectionNote}</p>
                                                    )}
                                                </div>

                                                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                                    {isKabid && tpl.approvalStatus === 'PENDING_ACC' && (
                                                        <>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleReviewTemplate(tpl.id, 'APPROVED')}
                                                                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                                                            >
                                                                <Check size={13} /> ACC
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setRejectingTemplateId(isRejectingThis ? null : tpl.id);
                                                                    setRejectionNoteInput(tpl.rejectionNote || '');
                                                                }}
                                                                className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                                                            >
                                                                <XCircle size={13} /> Minta Revisi
                                                            </button>
                                                        </>
                                                    )}
                                                    {canEditOrDelete && (
                                                        <>
                                                            <button
                                                                type="button"
                                                                onClick={() => startEditTemplate(tpl)}
                                                                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 border cursor-pointer ${
                                                                    !isKabid && tpl.approvalStatus === 'REJECTED'
                                                                        ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200'
                                                                        : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-200'
                                                                }`}
                                                                title={!isKabid && tpl.approvalStatus === 'REJECTED' ? 'Revisi & Ajukan Ulang' : 'Edit Template'}
                                                            >
                                                                <Edit3 size={12} />
                                                                <span>{!isKabid && tpl.approvalStatus === 'REJECTED' ? 'Revisi' : 'Edit'}</span>
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleDeleteTemplate(tpl.id)}
                                                                className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg cursor-pointer"
                                                                title="Hapus Template"
                                                            >
                                                                <Trash2 size={14} />
                                                            </button>
                                                        </>
                                                    )}
                                                </div>
                                            </div>

                                            {isKabid && isRejectingThis && (
                                                <div className="pt-2.5 border-t border-rose-100 flex flex-col sm:flex-row gap-2">
                                                    <input
                                                        type="text"
                                                        value={rejectionNoteInput}
                                                        onChange={(e) => setRejectionNoteInput(e.target.value)}
                                                        placeholder="Tulis catatan revisi atau alasan penolakan untuk staff..."
                                                        className="flex-1 px-3 py-1.5 bg-rose-50/40 border border-rose-200 rounded-lg text-xs outline-none focus:ring-2 focus:ring-rose-300"
                                                    />
                                                    <div className="flex items-center gap-1.5 shrink-0">
                                                        <button
                                                            type="button"
                                                            onClick={() => handleReviewTemplate(tpl.id, 'REJECTED', rejectionNoteInput)}
                                                            className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[11px] font-bold cursor-pointer"
                                                        >
                                                            Kirim Revisi
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setRejectingTemplateId(null);
                                                                setRejectionNoteInput('');
                                                            }}
                                                            className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-lg text-[11px] font-bold cursor-pointer"
                                                        >
                                                            Batal
                                                        </button>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    );
                                };

                                return (
                                    <div className="space-y-4">
                                        <div className="space-y-2.5">
                                            <h4 className="text-xs font-black uppercase text-slate-600">
                                                Template Rutin Saya ({myTemplates.length})
                                            </h4>
                                            {myTemplates.length === 0 ? (
                                                <p className="text-xs text-slate-400 text-center py-4 bg-slate-50 rounded-xl border border-slate-200/70">
                                                    Belum ada template kegiatan rutin milik Anda.
                                                </p>
                                            ) : (
                                                myTemplates.map(renderTemplateCard)
                                            )}
                                        </div>

                                        {isKabid && (
                                            <div className="space-y-2.5 pt-3 border-t border-slate-200">
                                                <div className="flex items-center justify-between gap-2">
                                                    <h4 className="text-xs font-black uppercase text-indigo-700">
                                                        Pengajuan &amp; Daftar Template Staff ({staffTemplates.length})
                                                    </h4>
                                                    <span className="text-[11px] text-slate-400">
                                                        Template di bagian ini hanya muncul di akun masing-masing pengaju
                                                    </span>
                                                </div>
                                                {staffTemplates.length === 0 ? (
                                                    <p className="text-xs text-slate-400 text-center py-4 bg-slate-50 rounded-xl border border-slate-200/70">
                                                        Belum ada pengajuan template dari staff.
                                                    </p>
                                                ) : (
                                                    staffTemplates.map(renderTemplateCard)
                                                )}
                                            </div>
                                        )}
                                    </div>
                                );
                            })()}
                        </div>
                    </div>
                </div>
            )}

            {/* Modal Kegiatan Rutin */}
            {showRoutineModal && (
                <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
                    <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden my-auto">
                        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                            <h3 className="text-base font-extrabold text-slate-800">
                                {editingRoutine ? 'Update Progres Kegiatan Rutin' : 'Isi Kegiatan Rutin dari Template'}
                            </h3>
                            <button type="button" onClick={() => setShowRoutineModal(false)} className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer">
                                <X size={18} />
                            </button>
                        </div>

                        <form onSubmit={handleSaveRoutine} className="flex-1 min-h-0 overflow-y-auto p-5 space-y-3.5">
                            {!editingRoutine && (
                                approvedTemplates.length === 0 ? (
                                    <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl space-y-2.5">
                                        <div className="flex items-start gap-2 text-amber-900 text-xs">
                                            <AlertTriangle size={16} className="shrink-0 mt-0.5 text-amber-600" />
                                            <div>
                                                <p className="font-bold">Belum ada Template Rutin Saya yang aktif (ACC).</p>
                                                <p className="text-[11px] text-amber-800 mt-0.5">
                                                    Kegiatan rutin hanya dapat diisi dari Template Kegiatan Rutin yang telah disetujui Kepala Bidang Sarana (tidak tersedia input manual).
                                                </p>
                                            </div>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setShowRoutineModal(false);
                                                setShowTemplateModal(true);
                                            }}
                                            className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                                        >
                                            <Sparkles size={13} /> Ajukan / Kelola Template Rutin
                                        </button>
                                    </div>
                                ) : (
                                    <div className="p-3 bg-indigo-50/70 border border-indigo-200 rounded-xl">
                                        <label className="block text-[11px] font-bold text-indigo-900 uppercase mb-1">
                                            Pilih Template Rutin Saya *
                                        </label>
                                        <select
                                            required
                                            value={routineForm.templateId}
                                            onChange={(e) => handleSelectTemplateInForm(e.target.value)}
                                            className="w-full px-3 py-2 bg-white border border-indigo-200 rounded-lg text-xs font-bold outline-none"
                                        >
                                            <option value="">-- Pilih Template Rutin Saya --</option>
                                            {approvedTemplates.map((t) => (
                                                <option key={t.id} value={t.id}>
                                                    {t.title} ({t.frequency})
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                )
                            )}

                            {(editingRoutine || routineForm.templateId) && (
                                <>
                                    <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <span className="text-[10px] font-black uppercase text-slate-400">Detail Template Kegiatan</span>
                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                                {FREQUENCIES.find((f) => f.value === routineForm.frequency)?.label || routineForm.frequency}
                                            </span>
                                        </div>
                                        <p className="text-xs sm:text-sm font-bold text-slate-800">{routineForm.title || '-'}</p>
                                        <p className="text-xs text-slate-600">
                                            <span className="font-bold">Target:</span> {routineForm.targetDescription || '-'}
                                        </p>
                                        <p className="text-[11px] text-slate-500">
                                            <span className="font-bold">Ukuran:</span> {activeMetricMeta.label}
                                            {routineForm.metricTarget ? ` (Target: ${routineForm.metricTarget})` : ''}
                                        </p>
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <div>
                                            <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Status</label>
                                            <select
                                                value={routineForm.status}
                                                onChange={(e) => setRoutineForm({ ...routineForm, status: e.target.value })}
                                                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none"
                                            >
                                                <option value="ON_PROGRESS">On Progress</option>
                                                <option value="SELESAI">Selesai</option>
                                                <option value="BELUM">Belum</option>
                                            </select>
                                        </div>

                                        {(routineForm.frequency === 'HARIAN' || routineForm.frequency === 'SESUAI_KEBUTUHAN') && (
                                            <div>
                                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Tanggal Catatan</label>
                                                <input
                                                    type="date"
                                                    value={routineForm.entryDate}
                                                    onChange={(e) => setRoutineForm({ ...routineForm, entryDate: e.target.value })}
                                                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none"
                                                />
                                            </div>
                                        )}
                                    </div>

                                    <div>
                                        <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                                            Realisasi / Nilai {routineForm.metricTarget ? `(Target: ${routineForm.metricTarget})` : ''}
                                        </label>
                                        <input
                                            type="text"
                                            value={routineForm.metricValue}
                                            onChange={(e) => setRoutineForm({ ...routineForm, metricValue: e.target.value })}
                                            placeholder={activeMetricMeta.placeholderVal}
                                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:ring-2 focus:ring-emerald-500"
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                                            Keterangan / Catatan Kegiatan <span className="text-rose-600">*</span>
                                        </label>
                                        <textarea
                                            rows={2}
                                            required
                                            value={routineForm.notes}
                                            onChange={(e) => setRoutineForm({ ...routineForm, notes: e.target.value })}
                                            placeholder="Wajib tuliskan keterangan atau catatan detail kegiatan yang dikerjakan..."
                                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:ring-2 focus:ring-emerald-500"
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Bukti Foto (Opsional)</label>
                                        <label className="border-2 border-dashed border-slate-300 rounded-xl p-3 flex items-center justify-center gap-2 cursor-pointer hover:bg-slate-50 text-xs font-bold text-slate-600">
                                            <Camera size={16} />
                                            <span>{routineForm.photo ? routineForm.photo.name : 'Pilih / Ambil Foto Bukti'}</span>
                                            <input
                                                type="file"
                                                accept="image/*"
                                                className="hidden"
                                                onChange={(e) => {
                                                    const f = e.target.files?.[0];
                                                    if (f) setRoutineForm({ ...routineForm, photo: f, photoPreview: URL.createObjectURL(f) });
                                                }}
                                            />
                                        </label>
                                        {routineForm.photoPreview && (
                                            <img src={routineForm.photoPreview} alt="Preview" className="mt-2 h-24 rounded-xl object-cover border border-slate-200" />
                                        )}
                                    </div>
                                </>
                            )}

                            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                                <button type="button" onClick={() => setShowRoutineModal(false)} className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-bold text-slate-600 cursor-pointer">
                                    Batal
                                </button>
                                {(editingRoutine || routineForm.templateId) && (
                                    <button
                                        type="submit"
                                        disabled={savingRoutine}
                                        className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                                    >
                                        {savingRoutine ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                                        <span>Simpan</span>
                                    </button>
                                )}
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Modal Kegiatan Insidentil */}
            {showIncidentalModal && (
                <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
                    <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden my-auto">
                        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                            <h3 className="text-base font-extrabold text-slate-800">
                                {editingIncidental ? 'Edit Kegiatan Insidentil' : 'Tambah Kegiatan Insidentil'}
                            </h3>
                            <button type="button" onClick={() => setShowIncidentalModal(false)} className="p-1.5 text-slate-400 hover:text-slate-700">
                                <X size={18} />
                            </button>
                        </div>

                        <form onSubmit={handleSaveIncidental} className="flex-1 min-h-0 overflow-y-auto p-5 space-y-3.5">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Kategori Insidentil</label>
                                    <select
                                        value={incidentalForm.requestSource}
                                        onChange={(e) => setIncidentalForm({ ...incidentalForm, requestSource: e.target.value })}
                                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none"
                                    >
                                        {REQUEST_SOURCES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Prioritas</label>
                                    <select
                                        value={incidentalForm.priority}
                                        onChange={(e) => setIncidentalForm({ ...incidentalForm, priority: e.target.value })}
                                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none"
                                    >
                                        {PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                                    </select>
                                </div>
                            </div>
                            {incidentalForm.requestSource === 'LAINNYA' && (
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Kategori Insidentil Lainnya *</label>
                                    <input
                                        type="text"
                                        required
                                        value={incidentalForm.customRequestSource}
                                        onChange={(e) => setIncidentalForm({ ...incidentalForm, customRequestSource: e.target.value })}
                                        placeholder="Tulis kategori pekerjaan insidentil..."
                                        className="w-full px-3 py-2 bg-white border border-amber-300 rounded-xl text-xs font-semibold outline-none focus:ring-2 focus:ring-amber-500"
                                    />
                                </div>
                            )}

                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Uraian Singkat *</label>
                                <textarea
                                    required
                                    rows={3}
                                    value={incidentalForm.summary}
                                    onChange={(e) => setIncidentalForm({ ...incidentalForm, summary: e.target.value })}
                                    placeholder="Jelaskan kegiatan atau penanganan insidentil..."
                                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:ring-2 focus:ring-amber-500"
                                />
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Status</label>
                                <select
                                    value={incidentalForm.status}
                                    onChange={(e) => {
                                        const st = e.target.value;
                                        setIncidentalForm((prev) => ({
                                            ...prev,
                                            status: st,
                                            progressPercent: st === 'SELESAI' ? 100 : st === 'BARU' ? 0 : prev.progressPercent
                                        }));
                                    }}
                                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none"
                                >
                                    {INCIDENTAL_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                                </select>
                            </div>

                            {incidentalForm.status === 'DIPROSES' && (
                                <div>
                                    <div className="flex justify-between text-xs font-bold text-slate-600 mb-1">
                                        <span>Persentase Proses</span>
                                        <span className="text-blue-600">{incidentalForm.progressPercent}%</span>
                                    </div>
                                    <input
                                        type="range"
                                        min="0"
                                        max="100"
                                        step="5"
                                        value={incidentalForm.progressPercent}
                                        onChange={(e) => setIncidentalForm({ ...incidentalForm, progressPercent: parseInt(e.target.value, 10) })}
                                        className="w-full accent-blue-600"
                                    />
                                </div>
                            )}

                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Keterangan / Catatan Kegiatan (Opsional)</label>
                                <textarea
                                    rows={2}
                                    value={incidentalForm.notes}
                                    onChange={(e) => setIncidentalForm({ ...incidentalForm, notes: e.target.value })}
                                    placeholder="Tambahkan keterangan atau catatan tambahan..."
                                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:ring-2 focus:ring-amber-500"
                                />
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Foto Bukti (Opsional)</label>
                                <label className="border-2 border-dashed border-slate-300 rounded-xl p-3 flex items-center justify-center gap-2 cursor-pointer hover:bg-slate-50 text-xs font-bold text-slate-600">
                                    <Camera size={16} />
                                    <span>{incidentalForm.photo ? incidentalForm.photo.name : 'Pilih / Ambil Foto Bukti'}</span>
                                    <input
                                        type="file"
                                        accept="image/*"
                                        className="hidden"
                                        onChange={(e) => {
                                            const f = e.target.files?.[0];
                                            if (f) setIncidentalForm({ ...incidentalForm, photo: f, photoPreview: URL.createObjectURL(f) });
                                        }}
                                    />
                                </label>
                                {incidentalForm.photoPreview && (
                                    <img src={incidentalForm.photoPreview} alt="Preview" className="mt-2 h-24 rounded-xl object-cover border border-slate-200" />
                                )}
                            </div>

                            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                                <button type="button" onClick={() => setShowIncidentalModal(false)} className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-bold text-slate-600 cursor-pointer">
                                    Batal
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingIncidental}
                                    className="px-5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                                >
                                    {savingIncidental ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                                    <span>Simpan</span>
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Modal Input Kendala */}
            {showObstacleModal && (
                <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
                    <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden my-auto">
                        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                            <h3 className="text-base font-extrabold text-slate-800">
                                {editingObstacle ? 'Edit Kendala' : 'Tambah Kendala & Dukungan'}
                            </h3>
                            <button type="button" onClick={() => setShowObstacleModal(false)} className="p-1.5 text-slate-400 hover:text-slate-700"><X size={18} /></button>
                        </div>

                        <form onSubmit={handleSaveObstacle} className="flex-1 min-h-0 overflow-y-auto p-5 space-y-3.5">
                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Kendala *</label>
                                <textarea
                                    required
                                    rows={2}
                                    value={obstacleForm.obstacle}
                                    onChange={(e) => setObstacleForm({ ...obstacleForm, obstacle: e.target.value })}
                                    placeholder="Jelaskan kendala yang dihadapi..."
                                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:ring-2 focus:ring-rose-500"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Dampak</label>
                                <textarea
                                    rows={2}
                                    value={obstacleForm.impact}
                                    onChange={(e) => setObstacleForm({ ...obstacleForm, impact: e.target.value })}
                                    placeholder="Dampak terhadap pekerjaan / layanan..."
                                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Tindakan yang Sudah Dilakukan</label>
                                <textarea
                                    rows={2}
                                    value={obstacleForm.actionTaken}
                                    onChange={(e) => setObstacleForm({ ...obstacleForm, actionTaken: e.target.value })}
                                    placeholder="Upaya yang sudah dilakukan..."
                                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Dukungan yang Dibutuhkan</label>
                                <textarea
                                    rows={2}
                                    value={obstacleForm.supportNeeded}
                                    onChange={(e) => setObstacleForm({ ...obstacleForm, supportNeeded: e.target.value })}
                                    placeholder="Keputusan / anggaran / koordinasi yang dibutuhkan..."
                                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Status Kendala</label>
                                <select
                                    value={obstacleForm.status}
                                    onChange={(e) => setObstacleForm({ ...obstacleForm, status: e.target.value })}
                                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none"
                                >
                                    <option value="OPEN">Terbuka (Open)</option>
                                    <option value="RESOLVED">Tertangani (Resolved)</option>
                                </select>
                            </div>
                            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                                <button type="button" onClick={() => setShowObstacleModal(false)} className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-bold text-slate-600 cursor-pointer">
                                    Batal
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingObstacle}
                                    className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                                >
                                    {savingObstacle ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                                    <span>Simpan Kendala</span>
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Modal Hal yang Perlu Keputusan */}
            {showDecisionModal && (
                <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
                    <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden my-auto">
                        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                            <div>
                                <h3 className="text-base font-extrabold text-slate-800">
                                    {editingDecision ? 'Edit Hal yang Perlu Keputusan' : 'Tambah Hal yang Perlu Keputusan'}
                                </h3>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Sesuai tabel E Laporan Pekanan Bidang Sarana.
                                </p>
                            </div>
                            <button type="button" onClick={() => setShowDecisionModal(false)} className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer">
                                <X size={18} />
                            </button>
                        </div>
                        <form onSubmit={handleSaveDecision} className="p-5 space-y-3.5">
                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Hal yang Perlu Diputuskan *</label>
                                <textarea
                                    rows={2}
                                    required
                                    value={decisionForm.decisionTopic}
                                    onChange={(e) => setDecisionForm({ ...decisionForm, decisionTopic: e.target.value })}
                                    placeholder="Mis. Persetujuan pembelian genset cadangan / relokasi ruang kelas..."
                                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:ring-2 focus:ring-purple-500"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Alasan</label>
                                <textarea
                                    rows={2}
                                    value={decisionForm.reason}
                                    onChange={(e) => setDecisionForm({ ...decisionForm, reason: e.target.value })}
                                    placeholder="Latar belakang / alasan mengapa perlu keputusan..."
                                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Rekomendasi</label>
                                <textarea
                                    rows={2}
                                    value={decisionForm.recommendation}
                                    onChange={(e) => setDecisionForm({ ...decisionForm, recommendation: e.target.value })}
                                    placeholder="Saran / opsi solusi yang direkomendasikan..."
                                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Dampak Jika Tidak Diputuskan</label>
                                <textarea
                                    rows={2}
                                    value={decisionForm.impactIfUndecided}
                                    onChange={(e) => setDecisionForm({ ...decisionForm, impactIfUndecided: e.target.value })}
                                    placeholder="Risiko / dampak operasional jika tertunda..."
                                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Status</label>
                                <select
                                    value={decisionForm.status}
                                    onChange={(e) => setDecisionForm({ ...decisionForm, status: e.target.value })}
                                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none"
                                >
                                    <option value="OPEN">Menunggu Keputusan</option>
                                    <option value="DECIDED">Sudah Diputuskan</option>
                                </select>
                            </div>
                            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                                <button type="button" onClick={() => setShowDecisionModal(false)} className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-bold text-slate-600 cursor-pointer">
                                    Batal
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingDecision}
                                    className="px-5 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                                >
                                    {savingDecision ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                                    <span>Simpan Keputusan</span>
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
