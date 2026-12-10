import { useState } from 'react';
import {
    Target, Calendar, Settings2, CheckCircle2, AlertCircle, Users,
    ChevronDown, ChevronUp, X, Filter
} from 'lucide-react';
import api from '../lib/axios';

const MONTH_OPTIONS = [
    { value: 1, label: 'Januari' }, { value: 2, label: 'Februari' }, { value: 3, label: 'Maret' },
    { value: 4, label: 'April' }, { value: 5, label: 'Mei' }, { value: 6, label: 'Juni' },
    { value: 7, label: 'Juli' }, { value: 8, label: 'Agustus' }, { value: 9, label: 'September' },
    { value: 10, label: 'Oktober' }, { value: 11, label: 'November' }, { value: 12, label: 'Desember' }
];

const AnnualTargetRuleBanner = ({
    mode = 'training', // 'training' | 'kajian'
    annualGoal,
    ruleConfig,
    canEditRule = false,
    canViewTeamProgress = false,
    onApplyPeriodFilter,
    onRuleUpdated
}) => {
    const [showTeam, setShowTeam] = useState(false);
    const [showModal, setShowModal] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [form, setForm] = useState({
        annualTrainingTarget: 8,
        annualKajianTarget: 48,
        annualPeriodStartMonth: 6,
        annualPeriodStartDay: 26,
        annualPeriodEndMonth: 6,
        annualPeriodEndDay: 25
    });

    if (!annualGoal) return null;

    const isTraining = mode === 'training';
    const target = annualGoal.targetPerStaff || (isTraining ? 8 : 48);
    const count = annualGoal.focusCount || 0;
    const percent = annualGoal.focusPercent || 0;
    const achieved = Boolean(annualGoal.focusAchieved);
    const periodLabel = annualGoal.period?.label || '26 Jun - 25 Jun';
    const staffProgress = annualGoal.staffProgress || [];
    const achievedStaffCount = annualGoal.overall?.achievedStaffCount ?? staffProgress.filter((s) => s.achieved).length;
    const overall = annualGoal.overall || {
        totalStaff: staffProgress.length,
        achievedStaffCount,
        overallCount: count,
        overallCappedCount: Math.min(count, target),
        overallTarget: target,
        overallPercent: percent
    };

    const openEditModal = () => {
        setError('');
        setForm({
            annualTrainingTarget: ruleConfig?.annualTrainingTarget ?? 8,
            annualKajianTarget: ruleConfig?.annualKajianTarget ?? 48,
            annualPeriodStartMonth: ruleConfig?.annualPeriodStartMonth ?? 6,
            annualPeriodStartDay: ruleConfig?.annualPeriodStartDay ?? 26,
            annualPeriodEndMonth: ruleConfig?.annualPeriodEndMonth ?? 6,
            annualPeriodEndDay: ruleConfig?.annualPeriodEndDay ?? 25
        });
        setShowModal(true);
    };

    const handleSaveRule = async (e) => {
        e.preventDefault();
        setError('');
        setSaving(true);
        try {
            await api.put('/personnel/annual-rules', form);
            setShowModal(false);
            if (onRuleUpdated) onRuleUpdated();
        } catch (err) {
            setError(err.response?.data?.error || 'Gagal menyimpan standar aturan.');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className={`rounded-3xl border p-4 sm:p-5 shadow-xs space-y-3 ${
            isTraining
                ? 'bg-gradient-to-r from-amber-50/90 via-white to-orange-50/70 border-amber-200'
                : 'bg-gradient-to-r from-teal-50/90 via-white to-emerald-50/70 border-teal-200'
        }`}>
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1.5 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider ${
                            isTraining ? 'bg-amber-100 text-amber-800' : 'bg-teal-100 text-teal-800'
                        }`}>
                            <Target size={12} />
                            Standar Wajib: {target} {isTraining ? 'Pelatihan' : 'Kajian'} / Staff / Tahun
                        </span>
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white border border-slate-200 text-slate-700">
                            <Calendar size={12} className="text-slate-500" /> Periode: {periodLabel}
                        </span>
                        {achieved ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-700">
                                <CheckCircle2 size={11} /> Target Tercapai
                            </span>
                        ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-slate-100 text-slate-600">
                                Kurang {Math.max(0, target - count)} lagi
                            </span>
                        )}
                    </div>

                    <div className="flex flex-wrap items-center gap-4 pt-1">
                        <div className="flex-1 min-w-[220px] max-w-md">
                            <div className="flex justify-between text-xs font-bold mb-1">
                                <span className="text-slate-700">
                                    Capaian Individu: <span className="text-slate-900">{count} / {target}</span>
                                </span>
                                <span className={achieved ? 'text-emerald-700' : 'text-slate-700'}>{percent}%</span>
                            </div>
                            <div className="w-full h-2.5 bg-white border border-slate-200 rounded-full overflow-hidden">
                                <div
                                    className={`h-full rounded-full transition-all duration-500 ${
                                        achieved
                                            ? 'bg-emerald-500'
                                            : isTraining ? 'bg-amber-500' : 'bg-teal-500'
                                    }`}
                                    style={{ width: `${percent}%` }}
                                />
                            </div>
                        </div>

                        {canViewTeamProgress && overall.totalStaff > 0 && (
                            <div className="flex-1 min-w-[220px] max-w-md bg-white/80 border border-slate-200/80 rounded-2xl px-3.5 py-2">
                                <div className="flex justify-between text-xs font-bold mb-1">
                                    <span className="text-slate-700">
                                        Persentase Menyeluruh ({overall.totalStaff} Staff):{' '}
                                        <span className="text-slate-900">
                                            {overall.overallCappedCount} / {overall.overallTarget}
                                        </span>
                                    </span>
                                    <span className="text-indigo-700 font-black">{overall.overallPercent}%</span>
                                </div>
                                <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                                    <div
                                        className="h-full bg-indigo-600 rounded-full transition-all duration-500"
                                        style={{ width: `${overall.overallPercent}%` }}
                                    />
                                </div>
                            </div>
                        )}
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {onApplyPeriodFilter && annualGoal.period?.startDate && (
                        <button
                            type="button"
                            onClick={() => onApplyPeriodFilter(annualGoal.period.startDate, annualGoal.period.endDate)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
                        >
                            <Filter size={13} /> Filter Periode Ini
                        </button>
                    )}

                    {canViewTeamProgress && staffProgress.length > 0 && (
                        <button
                            type="button"
                            onClick={() => setShowTeam((v) => !v)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
                        >
                            <Users size={13} /> Rekap Staff ({achievedStaffCount}/{staffProgress.length} Tuntas)
                            {showTeam ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                        </button>
                    )}

                    {canEditRule && (
                        <button
                            type="button"
                            onClick={openEditModal}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 shadow-xs"
                        >
                            <Settings2 size={14} /> Atur Standar Target
                        </button>
                    )}
                </div>
            </div>

            {/* Collapsible Per-Staff Progress Table */}
            {showTeam && staffProgress.length > 0 && (
                <div className="pt-3 border-t border-slate-200/80">
                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                        <table className="w-full text-xs text-left">
                            <thead className="bg-slate-50 text-slate-500 font-bold uppercase text-[10px] border-b border-slate-200">
                                <tr>
                                    <th className="px-4 py-2.5">Nama Staff</th>
                                    <th className="px-4 py-2.5">Jabatan</th>
                                    <th className="px-4 py-2.5 text-center">Capaian</th>
                                    <th className="px-4 py-2.5">Progress</th>
                                    <th className="px-4 py-2.5 text-center">Status</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {staffProgress.map((s) => (
                                    <tr key={s.userId} className="hover:bg-slate-50">
                                        <td className="px-4 py-2.5 font-bold text-slate-800">{s.name}</td>
                                        <td className="px-4 py-2.5 text-slate-500">{s.position}</td>
                                        <td className="px-4 py-2.5 text-center font-black text-slate-800">
                                            {s.count} / {s.target}
                                        </td>
                                        <td className="px-4 py-2.5 w-40">
                                            <div className="flex items-center gap-2">
                                                <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                                                    <div
                                                        className={`h-full rounded-full ${s.achieved ? 'bg-emerald-500' : 'bg-amber-500'}`}
                                                        style={{ width: `${s.percent}%` }}
                                                    />
                                                </div>
                                                <span className="font-bold text-[11px] w-9 text-right">{s.percent}%</span>
                                            </div>
                                        </td>
                                        <td className="px-4 py-2.5 text-center">
                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                                                s.achieved ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'
                                            }`}>
                                                {s.achieved ? 'TERCAPAI' : `KURANG ${Math.max(0, s.target - s.count)}`}
                                            </span>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* Modal Edit Standar Target & Rentang Tanggal */}
            {showModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
                    <form
                        onSubmit={handleSaveRule}
                        className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-150"
                    >
                        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
                            <div>
                                <div className="text-[11px] font-bold uppercase text-slate-300">Pengaturan Standar Tahunan</div>
                                <h3 className="text-base font-extrabold">Target Pelatihan &amp; Kehadiran Kajian</h3>
                            </div>
                            <button type="button" onClick={() => setShowModal(false)} className="p-1.5 hover:bg-white/15 rounded-lg">
                                <X size={18} />
                            </button>
                        </div>

                        <div className="p-5 space-y-4">
                            {error && (
                                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
                                    <AlertCircle size={15} />
                                    <span>{error}</span>
                                </div>
                            )}

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 mb-1">
                                        Wajib Pelatihan / Staff
                                    </label>
                                    <input
                                        type="number"
                                        min="1"
                                        required
                                        value={form.annualTrainingTarget}
                                        onChange={(e) => setForm((p) => ({ ...p, annualTrainingTarget: e.target.value }))}
                                        className="w-full px-3 py-2 text-sm font-bold border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 mb-1">
                                        Wajib Kajian / Staff
                                    </label>
                                    <input
                                        type="number"
                                        min="1"
                                        required
                                        value={form.annualKajianTarget}
                                        onChange={(e) => setForm((p) => ({ ...p, annualKajianTarget: e.target.value }))}
                                        className="w-full px-3 py-2 text-sm font-bold border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500"
                                    />
                                </div>
                            </div>

                            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                                <div className="text-xs font-bold text-slate-700">Rentang Siklus Tahun Penilaian</div>
                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <label className="block text-[11px] font-semibold text-slate-500 mb-1">Mulai (Tgl / Bln)</label>
                                        <div className="flex gap-1.5">
                                            <input
                                                type="number"
                                                min="1"
                                                max="31"
                                                value={form.annualPeriodStartDay}
                                                onChange={(e) => setForm((p) => ({ ...p, annualPeriodStartDay: e.target.value }))}
                                                className="w-16 px-2 py-1.5 text-xs font-bold border border-slate-300 rounded-lg bg-white"
                                            />
                                            <select
                                                value={form.annualPeriodStartMonth}
                                                onChange={(e) => setForm((p) => ({ ...p, annualPeriodStartMonth: e.target.value }))}
                                                className="flex-1 px-2 py-1.5 text-xs font-bold border border-slate-300 rounded-lg bg-white"
                                            >
                                                {MONTH_OPTIONS.map((m) => (
                                                    <option key={m.value} value={m.value}>{m.label}</option>
                                                ))}
                                            </select>
                                        </div>
                                    </div>
                                    <div>
                                        <label className="block text-[11px] font-semibold text-slate-500 mb-1">Selesai (Tgl / Bln)</label>
                                        <div className="flex gap-1.5">
                                            <input
                                                type="number"
                                                min="1"
                                                max="31"
                                                value={form.annualPeriodEndDay}
                                                onChange={(e) => setForm((p) => ({ ...p, annualPeriodEndDay: e.target.value }))}
                                                className="w-16 px-2 py-1.5 text-xs font-bold border border-slate-300 rounded-lg bg-white"
                                            />
                                            <select
                                                value={form.annualPeriodEndMonth}
                                                onChange={(e) => setForm((p) => ({ ...p, annualPeriodEndMonth: e.target.value }))}
                                                className="flex-1 px-2 py-1.5 text-xs font-bold border border-slate-300 rounded-lg bg-white"
                                            >
                                                {MONTH_OPTIONS.map((m) => (
                                                    <option key={m.value} value={m.value}>{m.label}</option>
                                                ))}
                                            </select>
                                        </div>
                                    </div>
                                </div>
                                <p className="text-[11px] text-slate-500">
                                    Default sistem: <strong>26 Juni s/d 25 Juni tahun berikutnya</strong>. Perubahan langsung berlaku di tab Pelatihan &amp; Kajian.
                                </p>
                            </div>
                        </div>

                        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setShowModal(false)}
                                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-200 rounded-xl"
                            >
                                Batal
                            </button>
                            <button
                                type="submit"
                                disabled={saving}
                                className="px-4 py-2 text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white rounded-xl disabled:opacity-50"
                            >
                                {saving ? 'Menyimpan...' : 'Simpan Standar'}
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
};

export default AnnualTargetRuleBanner;
