import { useState, useMemo } from 'react';
import {
    Calendar, ChevronLeft, ChevronRight, User, CheckCircle2,
    AlertCircle, BarChart3, Clock, Layers, Eye
} from 'lucide-react';
import dayjs from 'dayjs';

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const MONTH_FULL = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const DAY_SHORT = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

const toYmd = (val) => {
    if (!val) return null;
    if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim())) {
        return val.trim();
    }
    const d = dayjs(val);
    return d.isValid() ? d.format('YYYY-MM-DD') : null;
};

const parseLocalDay = (ymd) => dayjs(`${ymd}T00:00:00`);

const dateToYearPct = (ymd, isEnd = false) => {
    const d = parseLocalDay(ymd);
    const m = d.month();
    const dim = d.daysInMonth();
    const pos = isEnd ? d.date() : (d.date() - 1);
    return ((m + pos / dim) / 12) * 100;
};

const FALLBACK_THEME = {
    numBadge: 'bg-blue-600 text-white shadow-sm',
    dot: 'bg-blue-600',
    barTrack: 'bg-blue-50 border-blue-300 text-blue-900',
    barFill: 'bg-blue-600/25',
    barAccent: 'bg-blue-600'
};

const computeInitialPeriod = (projects = [], today) => {
    const todayStr = today.format('YYYY-MM-DD');
    const curStart = today.startOf('month').format('YYYY-MM-DD');
    const curEnd = today.endOf('month').format('YYYY-MM-DD');
    const ranges = [];

    (projects || []).forEach((proj) => {
        const projFinish = toYmd(proj.targetFinishDate);
        (proj.steps || []).forEach((step) => {
            const subs = Array.isArray(step.subSteps) ? step.subSteps : [];
            if (subs.length > 0) {
                subs.forEach((sub) => {
                    const end = toYmd(sub.estimatedFinishDate) || toYmd(step.estimatedFinishDate) || projFinish;
                    let start = toYmd(sub.estimatedStartDate) || toYmd(step.estimatedStartDate) || end;
                    if (start && end && start > end) start = end;
                    if (start && end) ranges.push({ startStr: start, endStr: end });
                });
            } else {
                const end = toYmd(step.estimatedFinishDate) || projFinish;
                let start = toYmd(step.estimatedStartDate) || end;
                if (start && end && start > end) start = end;
                if (start && end) ranges.push({ startStr: start, endStr: end });
            }
        });
    });

    if (ranges.length === 0 || ranges.some((r) => r.startStr <= curEnd && r.endStr >= curStart)) {
        return { year: today.year(), month: today.month() };
    }
    const upcoming = ranges
        .filter((r) => r.endStr >= todayStr)
        .sort((a, b) => a.startStr.localeCompare(b.startStr))[0];
    const fallback = upcoming || ranges.slice().sort((a, b) => b.endStr.localeCompare(a.endStr))[0];
    const refDay = parseLocalDay(fallback.endStr >= todayStr && fallback.startStr < todayStr ? todayStr : fallback.startStr);
    return { year: refDay.year(), month: refDay.month() };
};

export default function ProjectTimelineCalendar({
    projects = [],
    user = {},
    staffList = [],
    projectThemes = [],
    onOpenProgress,
    onOpenStartDate
}) {
    const today = dayjs();
    const todayStr = today.format('YYYY-MM-DD');

    const [initialPeriod] = useState(() => computeInitialPeriod(projects, today));
    const [viewScale, setViewScale] = useState('month'); // 'month' | 'year'
    const [selectedYear, setSelectedYear] = useState(initialPeriod.year);
    const [selectedMonth, setSelectedMonth] = useState(initialPeriod.month); // 0..11
    const [picFilter, setPicFilter] = useState('ALL');
    const [projectFilter, setProjectFilter] = useState('ALL');
    const [includeDrafts, setIncludeDrafts] = useState(true);
    const [selectedTask, setSelectedTask] = useState(null);

    const staffPositionMap = useMemo(() => {
        const map = new Map();
        (staffList || []).forEach((s) => {
            if (s?.id) map.set(`u:${Number(s.id)}`, s.position || '');
            if (s?.name) map.set(`n:${String(s.name).trim().toLowerCase()}`, s.position || '');
        });
        return map;
    }, [staffList]);

    // Extract normalized timeline tasks (step without subSteps, or each subStep)
    const { scheduledTasks, unscheduledTasks } = useMemo(() => {
        const scheduled = [];
        const unscheduled = [];

        (projects || []).forEach((proj, pIdx) => {
            if (!includeDrafts && proj.status === 'DRAFT') return;
            if (projectFilter !== 'ALL' && String(proj.id) !== String(projectFilter)) return;

            const theme = projectThemes[pIdx % projectThemes.length] || FALLBACK_THEME;
            const projFinish = toYmd(proj.targetFinishDate);
            const canManageProject = Boolean(proj.canManage);

            (proj.steps || []).forEach((step, sIdx) => {
                const subSteps = Array.isArray(step.subSteps) ? step.subSteps : [];
                if (subSteps.length > 0) {
                    subSteps.forEach((sub, subIdx) => {
                        const rawEnd = toYmd(sub.estimatedFinishDate) || toYmd(step.estimatedFinishDate) || projFinish;
                        let rawStart = toYmd(sub.estimatedStartDate) || toYmd(step.estimatedStartDate) || rawEnd;
                        if (rawStart && rawEnd && rawStart > rawEnd) {
                            rawStart = rawEnd;
                        }
                        const picId = sub.picUserId ? Number(sub.picUserId) : null;
                        const picName = (sub.picName || '').trim() || 'Belum Ditentukan';
                        const picKey = picId ? `u:${picId}` : (sub.picName ? `n:${picName.toLowerCase()}` : 'unassigned');
                        const pct = Math.min(100, Math.max(0, Number(sub.progressPercent) || 0));
                        const isDone = sub.status === 'SELESAI' || pct >= 100;
                        const isOverdue = Boolean(rawEnd && !isDone && rawEnd < todayStr);
                        const canUpdate = canManageProject || (picId && Number(user?.id) === picId);

                        const entry = {
                            uid: `sub-${sub.id}`,
                            type: 'subStep',
                            rawItem: sub,
                            projectId: proj.id,
                            projectNum: pIdx + 1,
                            projectName: proj.name,
                            projectStatus: proj.status,
                            stepTitle: step.title,
                            code: `${sIdx + 1}.${subIdx + 1}`,
                            title: sub.title,
                            picKey,
                            picUserId: picId,
                            picName,
                            startStr: rawStart,
                            endStr: rawEnd,
                            hasExactStart: Boolean(sub.estimatedStartDate),
                            hasExactEnd: Boolean(sub.estimatedFinishDate),
                            progressPercent: pct,
                            weightPercent: sub.weightPercent || 0,
                            status: sub.status || 'ON_PROGRESS',
                            lastActivityNote: sub.lastActivityNote || '',
                            isDone,
                            isOverdue,
                            canUpdate,
                            theme
                        };

                        if (rawStart && rawEnd) scheduled.push(entry);
                        else unscheduled.push(entry);
                    });
                } else {
                    const rawEnd = toYmd(step.estimatedFinishDate) || projFinish;
                    let rawStart = toYmd(step.estimatedStartDate) || rawEnd;
                    if (rawStart && rawEnd && rawStart > rawEnd) {
                        rawStart = rawEnd;
                    }
                    const picId = step.picUserId ? Number(step.picUserId) : null;
                    const picName = (step.picName || '').trim() || 'Belum Ditentukan';
                    const picKey = picId ? `u:${picId}` : (step.picName ? `n:${picName.toLowerCase()}` : 'unassigned');
                    const pct = Math.min(100, Math.max(0, Number(step.progressPercent) || 0));
                    const isDone = step.status === 'SELESAI' || pct >= 100;
                    const isOverdue = Boolean(rawEnd && !isDone && rawEnd < todayStr);
                    const canUpdate = canManageProject || (picId && Number(user?.id) === picId);

                    const entry = {
                        uid: `step-${step.id}`,
                        type: 'step',
                        rawItem: step,
                        projectId: proj.id,
                        projectNum: pIdx + 1,
                        projectName: proj.name,
                        projectStatus: proj.status,
                        stepTitle: null,
                        code: `${sIdx + 1}.`,
                        title: step.title,
                        picKey,
                        picUserId: picId,
                        picName,
                        startStr: rawStart,
                        endStr: rawEnd,
                        hasExactStart: Boolean(step.estimatedStartDate),
                        hasExactEnd: Boolean(step.estimatedFinishDate),
                        progressPercent: pct,
                        weightPercent: step.weightPercent || 0,
                        status: step.status || 'ON_PROGRESS',
                        lastActivityNote: step.lastActivityNote || '',
                        isDone,
                        isOverdue,
                        canUpdate,
                        theme
                    };

                    if (rawStart && rawEnd) scheduled.push(entry);
                    else unscheduled.push(entry);
                }
            });
        });

        return { scheduledTasks: scheduled, unscheduledTasks: unscheduled };
    }, [projects, includeDrafts, projectFilter, projectThemes, todayStr, user?.id]);

    // Distinct PIC list across visible scheduled + unscheduled tasks
    const picOptions = useMemo(() => {
        const map = new Map();
        [...scheduledTasks, ...unscheduledTasks].forEach((t) => {
            if (!map.has(t.picKey)) {
                map.set(t.picKey, {
                    picKey: t.picKey,
                    picUserId: t.picUserId,
                    picName: t.picName,
                    position: staffPositionMap.get(t.picKey) || (t.picName !== 'Belum Ditentukan' ? staffPositionMap.get(`n:${t.picName.toLowerCase()}`) : '') || '',
                    isSelf: Boolean(t.picUserId && Number(user?.id) === Number(t.picUserId)),
                    totalTasks: 0,
                    doneCount: 0,
                    overdueCount: 0,
                    sumPct: 0
                });
            }
            const grp = map.get(t.picKey);
            grp.totalTasks += 1;
            grp.sumPct += t.progressPercent;
            if (t.isDone) grp.doneCount += 1;
            if (t.isOverdue) grp.overdueCount += 1;
        });

        return Array.from(map.values())
            .map((g) => ({
                ...g,
                avgPct: g.totalTasks > 0 ? Math.round(g.sumPct / g.totalTasks) : 0
            }))
            .sort((a, b) => {
                if (a.picKey === 'unassigned') return 1;
                if (b.picKey === 'unassigned') return -1;
                if (a.isSelf !== b.isSelf) return a.isSelf ? -1 : 1;
                return a.picName.localeCompare(b.picName);
            });
    }, [scheduledTasks, unscheduledTasks, staffPositionMap, user?.id]);

    // Count active tasks per month in selectedYear for quick navigation dots
    const monthTaskCounts = useMemo(() => {
        const counts = Array(12).fill(0);
        for (let m = 0; m < 12; m++) {
            const mStart = `${selectedYear}-${String(m + 1).padStart(2, '0')}-01`;
            const dim = parseLocalDay(mStart).daysInMonth();
            const mEnd = `${selectedYear}-${String(m + 1).padStart(2, '0')}-${String(dim).padStart(2, '0')}`;
            counts[m] = scheduledTasks.filter((t) => {
                if (picFilter !== 'ALL' && t.picKey !== picFilter) return false;
                return t.startStr <= mEnd && t.endStr >= mStart;
            }).length;
        }
        return counts;
    }, [scheduledTasks, selectedYear, picFilter]);

    // Period bounds for active viewScale
    const periodBounds = useMemo(() => {
        if (viewScale === 'year') {
            return {
                startStr: `${selectedYear}-01-01`,
                endStr: `${selectedYear}-12-31`,
                label: `Tahun ${selectedYear}`
            };
        }
        const mStart = `${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}-01`;
        const startDay = parseLocalDay(mStart);
        const dim = startDay.daysInMonth();
        const mEnd = `${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}-${String(dim).padStart(2, '0')}`;
        return {
            startStr: mStart,
            endStr: mEnd,
            startDay,
            daysInMonth: dim,
            label: `${MONTH_FULL[selectedMonth]} ${selectedYear}`
        };
    }, [viewScale, selectedYear, selectedMonth]);

    const daysArray = useMemo(() => {
        if (viewScale !== 'month') return [];
        const arr = [];
        for (let i = 0; i < periodBounds.daysInMonth; i++) {
            const d = periodBounds.startDay.add(i, 'day');
            const ymd = d.format('YYYY-MM-DD');
            const dow = d.day();
            arr.push({
                dayNum: d.date(),
                ymd,
                dayName: DAY_SHORT[dow],
                isWeekend: dow === 0 || dow === 6,
                isToday: ymd === todayStr
            });
        }
        return arr;
    }, [viewScale, periodBounds, todayStr]);

    // Group tasks active in selected period by PIC
    const picTimelineGroups = useMemo(() => {
        const { startStr, endStr } = periodBounds;
        const activeInPeriod = scheduledTasks.filter((t) => {
            if (picFilter !== 'ALL' && t.picKey !== picFilter) return false;
            return t.startStr <= endStr && t.endStr >= startStr;
        });

        const groupMap = new Map();
        activeInPeriod.forEach((task) => {
            if (!groupMap.has(task.picKey)) {
                const meta = picOptions.find((p) => p.picKey === task.picKey);
                groupMap.set(task.picKey, {
                    picKey: task.picKey,
                    picUserId: task.picUserId,
                    picName: task.picName,
                    position: meta?.position || '',
                    isSelf: Boolean(meta?.isSelf),
                    tasks: []
                });
            }
            groupMap.get(task.picKey).tasks.push(task);
        });

        return Array.from(groupMap.values())
            .map((grp) => {
                grp.tasks.sort((a, b) => a.startStr.localeCompare(b.startStr) || a.projectNum - b.projectNum);
                const avgPct = grp.tasks.length > 0
                    ? Math.round(grp.tasks.reduce((acc, t) => acc + t.progressPercent, 0) / grp.tasks.length)
                    : 0;
                const doneCount = grp.tasks.filter((t) => t.isDone).length;
                const overdueCount = grp.tasks.filter((t) => t.isOverdue).length;
                return { ...grp, avgPct, doneCount, overdueCount };
            })
            .sort((a, b) => {
                if (a.picKey === 'unassigned') return 1;
                if (b.picKey === 'unassigned') return -1;
                if (a.isSelf !== b.isSelf) return a.isSelf ? -1 : 1;
                return a.picName.localeCompare(b.picName);
            });
    }, [scheduledTasks, periodBounds, picFilter, picOptions]);

    const todayMarkerPct = useMemo(() => {
        if (todayStr < periodBounds.startStr || todayStr > periodBounds.endStr) return null;
        if (viewScale === 'year') {
            return dateToYearPct(todayStr, false) + (1 / (12 * today.daysInMonth())) * 50;
        }
        const idx = today.date() - 1;
        return ((idx + 0.5) / periodBounds.daysInMonth) * 100;
    }, [todayStr, periodBounds, viewScale, today]);

    const handlePrevPeriod = () => {
        if (viewScale === 'year') {
            setSelectedYear((y) => y - 1);
            return;
        }
        if (selectedMonth === 0) {
            setSelectedMonth(11);
            setSelectedYear((y) => y - 1);
        } else {
            setSelectedMonth((m) => m - 1);
        }
    };

    const handleNextPeriod = () => {
        if (viewScale === 'year') {
            setSelectedYear((y) => y + 1);
            return;
        }
        if (selectedMonth === 11) {
            setSelectedMonth(0);
            setSelectedYear((y) => y + 1);
        } else {
            setSelectedMonth((m) => m + 1);
        }
    };

    const jumpToToday = () => {
        setSelectedYear(today.year());
        setSelectedMonth(today.month());
    };

    const getBarGeometry = (task) => {
        const clippedStart = task.startStr < periodBounds.startStr ? periodBounds.startStr : task.startStr;
        const clippedEnd = task.endStr > periodBounds.endStr ? periodBounds.endStr : task.endStr;
        const continuesLeft = task.startStr < periodBounds.startStr;
        const continuesRight = task.endStr > periodBounds.endStr;

        if (viewScale === 'year') {
            const leftPct = dateToYearPct(clippedStart, false);
            const rightPct = dateToYearPct(clippedEnd, true);
            const widthPct = Math.max(1.4, rightPct - leftPct);
            return { leftPct, widthPct, continuesLeft, continuesRight };
        }

        const startIdx = parseLocalDay(clippedStart).diff(periodBounds.startDay, 'day');
        const endIdx = parseLocalDay(clippedEnd).diff(periodBounds.startDay, 'day');
        const spanDays = Math.max(1, endIdx - startIdx + 1);
        const leftPct = (startIdx / periodBounds.daysInMonth) * 100;
        const widthPct = (spanDays / periodBounds.daysInMonth) * 100;
        return { leftPct, widthPct, continuesLeft, continuesRight };
    };

    const getBarVisualClasses = (task) => {
        if (task.isDone) {
            return {
                track: 'bg-emerald-50 border-emerald-400 text-emerald-900',
                fill: 'bg-emerald-500/30',
                badge: 'bg-emerald-600 text-white'
            };
        }
        if (task.isOverdue) {
            return {
                track: 'bg-rose-50 border-rose-400 text-rose-900',
                fill: 'bg-rose-500/25',
                badge: 'bg-rose-600 text-white'
            };
        }
        return {
            track: task.theme?.barTrack || FALLBACK_THEME.barTrack,
            fill: task.theme?.barFill || FALLBACK_THEME.barFill,
            badge: task.theme?.barAccent || FALLBACK_THEME.barAccent
        };
    };

    const totalVisiblePeriodTasks = picTimelineGroups.reduce((acc, g) => acc + g.tasks.length, 0);
    const hasDraftProjects = (projects || []).some((p) => p.status === 'DRAFT');
    const selfPicKey = user?.id ? `u:${Number(user.id)}` : null;
    const hasSelfTasks = selfPicKey && picOptions.some((p) => p.picKey === selfPicKey);

    return (
        <div className="space-y-4">
            {/* Filter & Calendar Controls */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                    {/* Period Navigation & Scale Toggle */}
                    <div className="flex flex-wrap items-center gap-2">
                        <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200">
                            <button
                                type="button"
                                onClick={() => setViewScale('month')}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                                        viewScale === 'month'
                                            ? 'bg-white text-blue-700 shadow-sm'
                                            : 'text-slate-600 hover:text-slate-800'
                                    }`}
                            >
                                Kalender Bulanan
                            </button>
                            <button
                                type="button"
                                onClick={() => setViewScale('year')}
                                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                                    viewScale === 'year'
                                        ? 'bg-white text-blue-700 shadow-sm'
                                        : 'text-slate-600 hover:text-slate-800'
                                }`}
                            >
                                Tahunan (12 Bulan)
                            </button>
                        </div>

                        <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-xl px-1.5 py-1">
                            <button
                                type="button"
                                onClick={handlePrevPeriod}
                                className="p-1.5 hover:bg-white rounded-lg text-slate-600 transition cursor-pointer"
                                title={viewScale === 'year' ? 'Tahun Sebelumnya' : 'Bulan Sebelumnya'}
                            >
                                <ChevronLeft size={15} />
                            </button>
                            <span className="px-2.5 text-xs sm:text-sm font-extrabold text-slate-800 min-w-[130px] text-center">
                                {periodBounds.label}
                            </span>
                            <button
                                type="button"
                                onClick={handleNextPeriod}
                                className="p-1.5 hover:bg-white rounded-lg text-slate-600 transition cursor-pointer"
                                title={viewScale === 'year' ? 'Tahun Berikutnya' : 'Bulan Berikutnya'}
                            >
                                <ChevronRight size={15} />
                            </button>
                        </div>

                        <button
                            type="button"
                            onClick={jumpToToday}
                            className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl text-xs font-bold cursor-pointer"
                        >
                            Hari Ini
                        </button>
                    </div>

                    {/* Filters */}
                    <div className="flex flex-wrap items-center gap-2">
                        <select
                            value={picFilter}
                            onChange={(e) => setPicFilter(e.target.value)}
                            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-blue-500"
                        >
                            <option value="ALL">Semua PIC ({picOptions.length})</option>
                            {picOptions.map((opt) => (
                                <option key={opt.picKey} value={opt.picKey}>
                                    {opt.picName} ({opt.totalTasks} tugas)
                                </option>
                            ))}
                        </select>

                        {hasSelfTasks && (
                            <button
                                type="button"
                                onClick={() => setPicFilter((prev) => (prev === selfPicKey ? 'ALL' : selfPicKey))}
                                className={`px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                                    picFilter === selfPicKey
                                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                                        : 'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100'
                                }`}
                            >
                                Tugas Saya
                            </button>
                        )}

                        <select
                            value={projectFilter}
                            onChange={(e) => setProjectFilter(e.target.value)}
                            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-blue-500 max-w-[230px]"
                        >
                            <option value="ALL">Semua Proyek ({(projects || []).length})</option>
                            {(projects || []).map((proj, idx) => (
                                <option key={proj.id} value={proj.id}>
                                    #{idx + 1} {proj.name}
                                </option>
                            ))}
                        </select>

                        {hasDraftProjects && (
                            <label className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-600 cursor-pointer select-none">
                                <input
                                    type="checkbox"
                                    checked={includeDrafts}
                                    onChange={(e) => setIncludeDrafts(e.target.checked)}
                                    className="rounded accent-amber-600"
                                />
                                <span>Sertakan Draft</span>
                            </label>
                        )}
                    </div>
                </div>

                {/* Quick 12-Month Strip showing active project counts */}
                {viewScale === 'month' && (
                    <div className="grid grid-cols-6 sm:grid-cols-12 gap-1.5 pt-2 border-t border-slate-100">
                        {MONTH_SHORT.map((label, mIdx) => {
                            const count = monthTaskCounts[mIdx] || 0;
                            const isActive = mIdx === selectedMonth;
                            const isCurMonth = selectedYear === today.year() && mIdx === today.month();
                            return (
                                <button
                                    key={label}
                                    type="button"
                                    onClick={() => setSelectedMonth(mIdx)}
                                    className={`px-2 py-1.5 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1 border transition cursor-pointer ${
                                        isActive
                                            ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                                            : count > 0
                                                ? 'bg-blue-50/70 text-blue-800 border-blue-200 hover:bg-blue-100/80'
                                                : 'bg-slate-50 text-slate-400 border-slate-200/70 hover:bg-slate-100'
                                    }`}
                                >
                                    <span>{label}</span>
                                    {count > 0 && (
                                        <span className={`px-1.5 py-[1px] rounded-full text-[9px] font-black ${
                                            isActive
                                                ? 'bg-white/25 text-white'
                                                : 'bg-blue-600 text-white'
                                        }`}>
                                            {count}
                                        </span>
                                    )}
                                    {isCurMonth && count === 0 && (
                                        <span className={`w-1.5 h-1.5 rounded-full ${isActive ? 'bg-white' : 'bg-rose-500'}`} />
                                    )}
                                </button>
                            );
                        })}
                    </div>
                )}

                {/* Legend */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                    <div className="flex flex-wrap items-center gap-3">
                        <span className="inline-flex items-center gap-1.5 font-semibold">
                            <span className="w-3 h-3 rounded bg-blue-100 border border-blue-400 inline-block relative overflow-hidden">
                                <span className="absolute inset-y-0 left-0 w-1/2 bg-blue-600/40" />
                            </span>
                            Sedang Berjalan (isi batang = % progress)
                        </span>
                        <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                            <span className="w-3 h-3 rounded bg-emerald-100 border border-emerald-500 inline-block" />
                            Selesai (100%)
                        </span>
                        <span className="inline-flex items-center gap-1.5 font-semibold text-rose-700">
                            <span className="w-3 h-3 rounded bg-rose-100 border border-rose-500 inline-block" />
                            Melewati Target Selesai
                        </span>
                        <span className="inline-flex items-center gap-1.5 font-semibold text-rose-600">
                            <span className="w-0.5 h-3.5 bg-rose-500 inline-block" />
                            Garis Hari Ini
                        </span>
                    </div>
                    <span className="font-semibold text-slate-600">
                        Menampilkan <b>{totalVisiblePeriodTasks}</b> batang jadwal di <b>{periodBounds.label}</b> (klik batang untuk detail/update)
                    </span>
                </div>
            </div>

            {/* Summary Bar Chart per PIC (Workload & Average Progress) */}
            {picOptions.length > 0 && (
                <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                        <h3 className="text-xs font-black text-slate-700 uppercase tracking-wide flex items-center gap-1.5">
                            <BarChart3 size={15} className="text-blue-600" />
                            Ringkasan Progress Tugas Proyek per PIC
                        </h3>
                        {picFilter !== 'ALL' && (
                            <button
                                type="button"
                                onClick={() => setPicFilter('ALL')}
                                className="text-[11px] font-bold text-blue-600 hover:underline cursor-pointer"
                            >
                                Tampilkan Semua PIC
                            </button>
                        )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                        {picOptions.map((pic) => {
                            const selected = picFilter === pic.picKey;
                            return (
                                <button
                                    key={pic.picKey}
                                    type="button"
                                    onClick={() => setPicFilter((prev) => (prev === pic.picKey ? 'ALL' : pic.picKey))}
                                    className={`text-left p-3 rounded-xl border transition cursor-pointer ${
                                        selected
                                            ? 'bg-indigo-50/90 border-indigo-400 ring-2 ring-indigo-500/20'
                                            : 'bg-slate-50/70 border-slate-200 hover:bg-white hover:border-blue-300'
                                    }`}
                                >
                                    <div className="flex items-center justify-between gap-2 mb-1.5">
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-1.5">
                                                <span className="text-xs font-extrabold text-slate-800 truncate">{pic.picName}</span>
                                                {pic.isSelf && (
                                                    <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-indigo-100 text-indigo-700 border border-indigo-200 shrink-0">
                                                        Anda
                                                    </span>
                                                )}
                                            </div>
                                            {pic.position && (
                                                <p className="text-[10px] text-slate-500 truncate">{pic.position}</p>
                                            )}
                                        </div>
                                        <span className={`text-xs font-black shrink-0 ${pic.avgPct >= 100 ? 'text-emerald-600' : 'text-blue-700'}`}>
                                            {pic.avgPct}%
                                        </span>
                                    </div>
                                    <div className="w-full h-2 bg-slate-200/80 rounded-full overflow-hidden mb-1.5">
                                        <div
                                            className={`h-full transition-all duration-300 ${pic.avgPct >= 100 ? 'bg-emerald-500' : 'bg-blue-600'}`}
                                            style={{ width: `${pic.avgPct}%` }}
                                        />
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold text-slate-500">
                                        <span>{pic.totalTasks} tugas</span>
                                        <span className="text-emerald-600">• {pic.doneCount} selesai</span>
                                        {pic.overdueCount > 0 && (
                                            <span className="text-rose-600">• {pic.overdueCount} lewat target</span>
                                        )}
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* Empty Period State */}
            {picTimelineGroups.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3">
                    <Calendar size={34} className="mx-auto text-slate-300" />
                    <div className="space-y-1">
                        <p className="text-sm font-bold text-slate-700">
                            Belum ada timeline langkah proyek pada {periodBounds.label}.
                        </p>
                        <p className="text-xs text-slate-500">
                            {scheduledTasks.length === 0
                                ? 'Pastikan proyek dan langkah memiliki tanggal estimasi mulai / target selesai agar tampil pada kalender.'
                                : 'Pilih bulan yang memiliki angka badge biru di atas atau ubah ke tampilan Tahunan (12 Bulan).'}
                        </p>
                    </div>
                    {scheduledTasks.length > 0 && viewScale === 'month' && (
                        <button
                            type="button"
                            onClick={() => setViewScale('year')}
                            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold cursor-pointer"
                        >
                            Lihat Kalender Tahunan {selectedYear}
                        </button>
                    )}
                </div>
            ) : (
                /* Per-PIC Gantt Calendar Cards */
                <div className="space-y-4">
                    {picTimelineGroups.map((picGroup) => (
                        <div key={picGroup.picKey} className="bg-white rounded-2xl border-2 border-slate-200 shadow-xs overflow-hidden">
                            {/* PIC Card Header */}
                            <div className="px-4 py-3 bg-gradient-to-r from-slate-50 via-white to-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2.5">
                                    <div className="w-8 h-8 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
                                        <User size={16} />
                                    </div>
                                    <div>
                                        <div className="flex items-center gap-1.5">
                                            <h4 className="text-xs sm:text-sm font-black text-slate-800">{picGroup.picName}</h4>
                                            {picGroup.isSelf && (
                                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-700 border border-indigo-200">
                                                    PIC Anda
                                                </span>
                                            )}
                                        </div>
                                        {picGroup.position && (
                                            <p className="text-[11px] text-slate-500">{picGroup.position}</p>
                                        )}
                                    </div>
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                                    <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                                        {picGroup.tasks.length} Kegiatan ({periodBounds.label})
                                    </span>
                                    <span className="px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                                        Rata-rata: {picGroup.avgPct}%
                                    </span>
                                    {picGroup.doneCount > 0 && (
                                        <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                                            {picGroup.doneCount} Selesai
                                        </span>
                                    )}
                                    {picGroup.overdueCount > 0 && (
                                        <span className="px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                                            {picGroup.overdueCount} Terlambat
                                        </span>
                                    )}
                                </div>
                            </div>

                            {/* Horizontal Scrollable Calendar Grid */}
                            <div className="overflow-x-auto">
                                <div className={viewScale === 'month' ? 'min-w-[920px]' : 'min-w-[820px]'}>
                                    {/* Calendar Header Row */}
                                    <div className="flex border-b border-slate-200 bg-slate-50/90">
                                        <div className="w-64 sm:w-72 shrink-0 px-3.5 py-2 border-r border-slate-200 sticky left-0 z-10 bg-slate-50 flex items-center justify-between">
                                            <span className="text-[10px] font-black uppercase text-slate-500 tracking-wide">
                                                Proyek &amp; Langkah Pekerjaan
                                            </span>
                                            <span className="text-[10px] font-bold text-slate-400">Progress</span>
                                        </div>
                                        <div className="flex-1 relative">
                                            {viewScale === 'month' ? (
                                                <div
                                                    className="grid h-full"
                                                    style={{ gridTemplateColumns: `repeat(${periodBounds.daysInMonth}, minmax(0, 1fr))` }}
                                                >
                                                    {daysArray.map((d) => (
                                                        <div
                                                            key={d.ymd}
                                                            className={`py-1.5 text-center border-r border-slate-200/70 last:border-r-0 ${
                                                                d.isToday
                                                                    ? 'bg-rose-50 text-rose-700 font-black'
                                                                    : d.isWeekend
                                                                        ? 'bg-slate-100/70 text-slate-400'
                                                                        : 'text-slate-600'
                                                            }`}
                                                        >
                                                            <div className="text-[10px] font-black leading-tight">{d.dayNum}</div>
                                                            <div className="text-[8px] font-semibold uppercase leading-tight">{d.dayName}</div>
                                                        </div>
                                                    ))}
                                                </div>
                                            ) : (
                                                <div className="grid grid-cols-12 h-full">
                                                    {MONTH_SHORT.map((mLabel, mIdx) => {
                                                        const isCur = selectedYear === today.year() && mIdx === today.month();
                                                        return (
                                                            <button
                                                                key={mLabel}
                                                                type="button"
                                                                onClick={() => {
                                                                    setSelectedMonth(mIdx);
                                                                    setViewScale('month');
                                                                }}
                                                                title={`Lihat detail kalender harian ${MONTH_FULL[mIdx]} ${selectedYear}`}
                                                                className={`py-2 text-center border-r border-slate-200/70 last:border-r-0 text-[11px] font-extrabold transition cursor-pointer hover:bg-blue-50 ${
                                                                    isCur ? 'bg-rose-50/70 text-rose-700' : 'text-slate-600'
                                                                }`}
                                                            >
                                                                {mLabel}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    {/* Task Bar Rows */}
                                    <div className="divide-y divide-slate-100">
                                        {picGroup.tasks.map((task) => {
                                            const { leftPct, widthPct, continuesLeft, continuesRight } = getBarGeometry(task);
                                            const barColors = getBarVisualClasses(task);
                                            const isNarrowBar = widthPct < 18;
                                            const putLabelOnLeft = leftPct + widthPct > 74;

                                            return (
                                                <div
                                                    key={task.uid}
                                                    className="flex items-stretch hover:bg-blue-50/25 transition-colors group"
                                                >
                                                    {/* Left Task Info Column */}
                                                    <div
                                                        onClick={() => setSelectedTask(task)}
                                                        className="w-64 sm:w-72 shrink-0 px-3.5 py-2.5 border-r border-slate-200 sticky left-0 z-10 bg-white group-hover:bg-blue-50/20 cursor-pointer flex items-center justify-between gap-2"
                                                    >
                                                        <div className="min-w-0 space-y-0.5 flex-1">
                                                            <div className="flex items-center gap-1.5">
                                                                <span className={`px-1.5 py-0.5 rounded text-[9px] font-black font-mono shrink-0 ${task.theme?.numBadge || FALLBACK_THEME.numBadge}`}>
                                                                    #{task.projectNum}
                                                                </span>
                                                                <span className="text-[10px] font-bold text-slate-500 truncate" title={task.projectName}>
                                                                    {task.projectName}
                                                                </span>
                                                                {task.projectStatus === 'DRAFT' && (
                                                                    <span className="px-1 py-[1px] rounded bg-amber-100 text-amber-800 text-[8px] font-bold shrink-0">
                                                                        Draft
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <p className="text-xs font-bold text-slate-800 truncate" title={task.stepTitle ? `${task.stepTitle} › ${task.title}` : task.title}>
                                                                <span className="text-slate-400 font-mono mr-1">{task.code}</span>
                                                                {task.title}
                                                            </p>
                                                            <div className="flex items-center gap-1.5 text-[10px] text-slate-500">
                                                                <Clock size={10} className={task.isOverdue ? 'text-rose-500' : 'text-slate-400'} />
                                                                <span>
                                                                    {parseLocalDay(task.startStr).format('DD MMM')} – {parseLocalDay(task.endStr).format('DD MMM')}
                                                                </span>
                                                            </div>
                                                        </div>
                                                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-black shrink-0 ${
                                                            task.isDone
                                                                ? 'bg-emerald-100 text-emerald-700'
                                                                : task.isOverdue
                                                                    ? 'bg-rose-100 text-rose-700'
                                                                    : 'bg-blue-50 text-blue-700'
                                                        }`}>
                                                            {task.progressPercent}%
                                                        </span>
                                                    </div>

                                                    {/* Right Calendar Timeline Bar Track */}
                                                    <div className="flex-1 relative min-h-[54px] flex items-center">
                                                        {/* Background Grid Columns */}
                                                        {viewScale === 'month' ? (
                                                            <div
                                                                className="absolute inset-0 grid pointer-events-none"
                                                                style={{ gridTemplateColumns: `repeat(${periodBounds.daysInMonth}, minmax(0, 1fr))` }}
                                                            >
                                                                {daysArray.map((d) => (
                                                                    <div
                                                                        key={d.ymd}
                                                                        className={`border-r border-slate-100 last:border-r-0 ${
                                                                            d.isToday
                                                                                ? 'bg-rose-50/40'
                                                                                : d.isWeekend
                                                                                    ? 'bg-slate-50/75'
                                                                                    : ''
                                                                        }`}
                                                                    />
                                                                ))}
                                                            </div>
                                                        ) : (
                                                            <div className="absolute inset-0 grid grid-cols-12 pointer-events-none">
                                                                {MONTH_SHORT.map((mLabel, mIdx) => (
                                                                    <div
                                                                        key={mLabel}
                                                                        className={`border-r border-slate-100 last:border-r-0 ${
                                                                            selectedYear === today.year() && mIdx === today.month() ? 'bg-rose-50/30' : ''
                                                                        }`}
                                                                    />
                                                                ))}
                                                            </div>
                                                        )}

                                                        {/* Today Vertical Marker */}
                                                        {todayMarkerPct !== null && (
                                                            <div
                                                                className="absolute inset-y-0 w-0.5 bg-rose-500/75 z-10 pointer-events-none"
                                                                style={{ left: `${todayMarkerPct}%` }}
                                                                title={`Hari Ini: ${today.format('DD MMM YYYY')}`}
                                                            />
                                                        )}

                                                        {/* Gantt Bar */}
                                                        <button
                                                            type="button"
                                                            onClick={() => setSelectedTask(task)}
                                                            style={{
                                                                left: `${leftPct}%`,
                                                                width: `${widthPct}%`
                                                            }}
                                                            title={`${task.projectName} • ${task.code} ${task.title}\nPJ/PIC: ${task.picName}\nJadwal: ${task.startStr} s/d ${task.endStr}\nProgress: ${task.progressPercent}%`}
                                                            className={`absolute h-7 rounded-lg border shadow-sm overflow-hidden flex items-center px-1.5 text-left transition-all hover:shadow-md hover:brightness-95 cursor-pointer z-20 ${barColors.track} ${
                                                                continuesLeft ? 'rounded-l-none border-l-0' : ''
                                                            } ${continuesRight ? 'rounded-r-none border-r-0' : ''}`}
                                                        >
                                                            {/* Inner Progress Fill */}
                                                            <span
                                                                className={`absolute inset-y-0 left-0 transition-all duration-300 pointer-events-none ${barColors.fill}`}
                                                                style={{ width: `${task.progressPercent}%` }}
                                                            />
                                                            {!isNarrowBar && (
                                                                <span className="relative z-10 flex items-center gap-1 min-w-0 w-full text-[10px] font-extrabold truncate">
                                                                    {continuesLeft && <span className="text-[9px] opacity-75">◄</span>}
                                                                    <span className={`px-1 py-[1px] rounded text-[9px] font-black shrink-0 ${barColors.badge}`}>
                                                                        {task.progressPercent}%
                                                                    </span>
                                                                    <span className="truncate">{task.title}</span>
                                                                    {continuesRight && <span className="text-[9px] opacity-75 ml-auto">►</span>}
                                                                </span>
                                                            )}
                                                        </button>

                                                        {/* External Label for Narrow Bars */}
                                                        {isNarrowBar && (
                                                            <button
                                                                type="button"
                                                                onClick={() => setSelectedTask(task)}
                                                                style={
                                                                    putLabelOnLeft
                                                                        ? { right: `calc(${100 - leftPct}% + 6px)` }
                                                                        : { left: `calc(${leftPct + widthPct}% + 6px)` }
                                                                }
                                                                className="absolute z-20 px-2 py-0.5 rounded-md bg-white/95 border border-slate-200 shadow-sm text-[10px] font-bold text-slate-700 whitespace-nowrap max-w-[190px] truncate hover:border-blue-400 cursor-pointer"
                                                            >
                                                                {task.progressPercent}% • {task.title}
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {/* Notice for tasks without any target/start date yet */}
            {unscheduledTasks.length > 0 && (
                <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-3.5 text-xs text-amber-900 flex items-start gap-2.5">
                    <AlertCircle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                        <p className="font-bold">
                            {unscheduledTasks.length} langkah/sub-langkah belum memiliki tanggal estimasi mulai maupun target selesai, sehingga belum digambarkan pada kalender batang.
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                            {unscheduledTasks.slice(0, 8).map((ut) => (
                                <span key={ut.uid} className="px-2 py-0.5 rounded-full bg-white border border-amber-200 text-[11px] font-semibold">
                                    #{ut.projectNum} {ut.code} {ut.title} ({ut.picName})
                                </span>
                            ))}
                            {unscheduledTasks.length > 8 && (
                                <span className="text-[11px] font-semibold text-amber-700">+{unscheduledTasks.length - 8} lainnya</span>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Detail Modal when clicking any Timeline Bar */}
            {selectedTask && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
                        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3 bg-slate-50">
                            <div className="min-w-0">
                                <div className="flex items-center gap-1.5 mb-0.5">
                                    <span className={`px-2 py-0.5 rounded text-[10px] font-black font-mono ${selectedTask.theme?.numBadge || FALLBACK_THEME.numBadge}`}>
                                        #{selectedTask.projectNum}
                                    </span>
                                    <span className="text-xs font-extrabold text-slate-600 truncate">{selectedTask.projectName}</span>
                                </div>
                                <h3 className="text-sm font-black text-slate-800">
                                    {selectedTask.code} {selectedTask.title}
                                </h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => setSelectedTask(null)}
                                className="p-1.5 rounded-xl bg-white border border-slate-200 text-slate-500 hover:text-slate-800 cursor-pointer shrink-0"
                            >
                                ✕
                            </button>
                        </div>

                        <div className="p-5 space-y-3 text-xs">
                            {selectedTask.stepTitle && (
                                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center gap-2">
                                    <Layers size={14} className="text-indigo-500 shrink-0" />
                                    <span>Langkah Induk: <b>{selectedTask.stepTitle}</b></span>
                                </div>
                            )}

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1">
                                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Penanggung Jawab (PIC)</span>
                                    <span className="font-extrabold text-slate-800 flex items-center gap-1.5">
                                        <User size={13} className="text-indigo-600" />
                                        {selectedTask.picName}
                                    </span>
                                </div>
                                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1">
                                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Capaian Progress</span>
                                    <div className="flex items-center gap-2">
                                        <span className={`font-black text-sm ${selectedTask.isDone ? 'text-emerald-600' : 'text-blue-700'}`}>
                                            {selectedTask.progressPercent}%
                                        </span>
                                        <span className="text-[11px] font-semibold text-slate-500">
                                            (Bobot {selectedTask.weightPercent}%)
                                        </span>
                                    </div>
                                </div>
                                <div className="p-3 rounded-xl bg-emerald-50/60 border border-emerald-200/80 space-y-1">
                                    <span className="text-[10px] font-bold text-emerald-700 uppercase block">Estimasi Mulai</span>
                                    <span className="font-extrabold text-slate-800 flex items-center gap-1.5">
                                        <Calendar size={13} className="text-emerald-600" />
                                        {parseLocalDay(selectedTask.startStr).format('DD MMM YYYY')}
                                    </span>
                                    {!selectedTask.hasExactStart && (
                                        <span className="text-[10px] text-amber-700 block">
                                            * Mengikuti tanggal induk / selesai (belum diset khusus)
                                        </span>
                                    )}
                                </div>
                                <div className={`p-3 rounded-xl border space-y-1 ${selectedTask.isOverdue ? 'bg-rose-50/70 border-rose-200' : 'bg-amber-50/60 border-amber-200/80'}`}>
                                    <span className={`text-[10px] font-bold uppercase block ${selectedTask.isOverdue ? 'text-rose-700' : 'text-amber-700'}`}>
                                        Target Selesai {selectedTask.isOverdue ? '(Terlambat)' : ''}
                                    </span>
                                    <span className="font-extrabold text-slate-800 flex items-center gap-1.5">
                                        <Calendar size={13} className={selectedTask.isOverdue ? 'text-rose-600' : 'text-amber-600'} />
                                        {parseLocalDay(selectedTask.endStr).format('DD MMM YYYY')}
                                    </span>
                                    {!selectedTask.hasExactEnd && (
                                        <span className="text-[10px] text-amber-700 block">
                                            * Mengikuti tanggal induk proyek/langkah
                                        </span>
                                    )}
                                </div>
                            </div>

                            {selectedTask.lastActivityNote && (
                                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-700">
                                    <span className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Catatan Aktivitas Terakhir</span>
                                    <p className="leading-relaxed">{selectedTask.lastActivityNote}</p>
                                </div>
                            )}

                            <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-end gap-2">
                                {!selectedTask.canUpdate && (
                                    <span className="mr-auto px-2.5 py-1.5 rounded-xl bg-slate-100 text-slate-500 text-[11px] font-semibold border border-slate-200 flex items-center gap-1">
                                        <Eye size={13} /> Hanya PJ/PIC yang dapat update progress
                                    </span>
                                )}
                                <button
                                    type="button"
                                    onClick={() => setSelectedTask(null)}
                                    className="px-4 py-2 bg-white border border-slate-200 text-slate-600 rounded-xl text-xs font-bold cursor-pointer"
                                >
                                    Tutup
                                </button>
                                {selectedTask.canUpdate && onOpenStartDate && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const { type, rawItem } = selectedTask;
                                            setSelectedTask(null);
                                            onOpenStartDate(type, rawItem);
                                        }}
                                        className="px-3.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                                    >
                                        <Calendar size={14} /> Estimasi Mulai
                                    </button>
                                )}
                                {selectedTask.canUpdate && onOpenProgress && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const { type, rawItem } = selectedTask;
                                            setSelectedTask(null);
                                            onOpenProgress(type, rawItem);
                                        }}
                                        className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                                    >
                                        <CheckCircle2 size={14} /> Update Progress
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
