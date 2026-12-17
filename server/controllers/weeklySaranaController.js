const weeklySaranaService = require('../services/weeklySaranaService');
const minioService = require('../services/minioService');

async function resolveUploadedPhoto(req) {
    if (req.fileUrl) return req.fileUrl;
    if (!req.file) return req.body?.photoUrl || null;
    try {
        const uploadedUrl = await minioService.uploadFile(
            req.file.buffer,
            req.file.originalname,
            req.file.mimetype,
            'laporan'
        );
        return uploadedUrl;
    } catch (err) {
        console.error('[WeeklySarana] MinIO upload error:', err.message);
        throw Object.assign(new Error('Gagal mengunggah foto bukti: ' + err.message), { statusCode: 500 });
    }
}

async function resolveUploadedPhotos(req) {
    const urls = [];
    const pushUrl = (u) => {
        const clean = u ? String(u).trim() : '';
        if (clean && !urls.includes(clean)) urls.push(clean);
    };
    if (Array.isArray(req.uploadedMedia)) {
        for (const item of req.uploadedMedia) {
            if (item?.url) pushUrl(item.url);
        }
    }
    if (urls.length === 0 && Array.isArray(req.files) && req.files.length > 0) {
        try {
            for (const file of req.files) {
                const uploadedUrl = await minioService.uploadFile(
                    file.buffer,
                    file.originalname,
                    file.mimetype,
                    'laporan'
                );
                pushUrl(uploadedUrl);
            }
        } catch (err) {
            console.error('[WeeklySarana] MinIO bulk upload error:', err.message);
            throw Object.assign(new Error('Gagal mengunggah foto bukti: ' + err.message), { statusCode: 500 });
        }
    }
    if (urls.length === 0 && (req.fileUrl || req.file)) {
        pushUrl(await resolveUploadedPhoto(req));
    }
    if (Array.isArray(req.body?.photoUrls)) {
        for (const u of req.body.photoUrls) pushUrl(u);
    } else if (typeof req.body?.photoUrls === 'string' && req.body.photoUrls.trim()) {
        try {
            const parsed = JSON.parse(req.body.photoUrls);
            if (Array.isArray(parsed)) parsed.forEach(pushUrl);
        } catch {
            pushUrl(req.body.photoUrls);
        }
    }
    if (req.body?.photoUrl) pushUrl(req.body.photoUrl);
    return urls;
}

exports.getDevClock = async (req, res) => {
    try {
        const status = weeklySaranaService.getDevClockStatus();
        res.json(status);
    } catch (err) {
        res.status(err.status || err.statusCode || 500).json({ error: err.message });
    }
};

exports.setDevClock = async (req, res) => {
    try {
        const status = weeklySaranaService.setDevClock(req.body || {});
        res.json(status);
    } catch (err) {
        res.status(err.status || err.statusCode || 500).json({ error: err.message });
    }
};

exports.listProjects = async (req, res) => {
    try {
        const projects = await weeklySaranaService.listProjects(req.user);
        res.json({
            projects,
            canManage: weeklySaranaService.isKabidSarana(req.user),
            canCreate: weeklySaranaService.canCreateAnnualProject(req.user)
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.createProject = async (req, res) => {
    try {
        if (!weeklySaranaService.canCreateAnnualProject(req.user)) {
            return res.status(403).json({ error: 'Hanya Kepala Bidang Sarana, Admin Aset, atau Super Admin yang dapat membuat Proyek Tahunan.' });
        }
        const created = await weeklySaranaService.createProject(req.body, req.user);
        res.status(201).json(created);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.updateProject = async (req, res) => {
    try {
        if (!weeklySaranaService.canCreateAnnualProject(req.user)) {
            return res.status(403).json({ error: 'Hanya Kepala Bidang Sarana, Admin Aset, atau Super Admin yang dapat mengubah Proyek Tahunan.' });
        }
        const updated = await weeklySaranaService.updateProject(req.params.id, req.body, req.user);
        res.json(updated);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.deleteProject = async (req, res) => {
    try {
        if (!weeklySaranaService.canCreateAnnualProject(req.user)) {
            return res.status(403).json({ error: 'Hanya Kepala Bidang Sarana, Admin Aset, atau Super Admin yang dapat menghapus Proyek Tahunan.' });
        }
        const result = await weeklySaranaService.deleteProject(req.params.id, req.user);
        res.json(result);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.downloadProjectTemplate = async (req, res) => {
    try {
        if (!weeklySaranaService.canCreateAnnualProject(req.user)) {
            return res.status(403).json({ error: 'Hanya Kepala Bidang Sarana, Admin Aset, atau Super Admin yang dapat mengunduh template Proyek Tahunan.' });
        }
        const buffer = await weeklySaranaService.buildAnnualProjectTemplateBuffer();
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', 'attachment; filename="Template_Proyek_Tahunan.xlsx"');
        res.send(Buffer.from(buffer));
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.previewProjectImport = async (req, res) => {
    try {
        if (!weeklySaranaService.canCreateAnnualProject(req.user)) {
            return res.status(403).json({ error: 'Hanya Kepala Bidang Sarana, Admin Aset, atau Super Admin yang dapat mengimpor Proyek Tahunan.' });
        }
        if (!req.file?.buffer) {
            return res.status(400).json({ error: 'File Excel (.xlsx/.xls) belum dipilih.' });
        }
        const preview = await weeklySaranaService.parseAnnualProjectsExcelBuffer(req.file.buffer, req.user);
        res.json(preview);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.importProjects = async (req, res) => {
    try {
        if (!weeklySaranaService.canCreateAnnualProject(req.user)) {
            return res.status(403).json({ error: 'Hanya Kepala Bidang Sarana, Admin Aset, atau Super Admin yang dapat mengimpor Proyek Tahunan.' });
        }
        let projectsToCreate = null;
        if (req.file?.buffer) {
            const parsed = await weeklySaranaService.parseAnnualProjectsExcelBuffer(req.file.buffer, req.user);
            const invalid = parsed.projects.filter((p) => !p.valid);
            if (invalid.length > 0) {
                return res.status(400).json({
                    error: `Terdapat ${invalid.length} proyek dengan data tidak valid.`,
                    projects: parsed.projects
                });
            }
            projectsToCreate = parsed.projects;
        } else if (Array.isArray(req.body?.projects)) {
            projectsToCreate = req.body.projects;
        } else {
            return res.status(400).json({ error: 'Kirim file Excel atau daftar proyek hasil pratinjau untuk diimpor.' });
        }

        const result = await weeklySaranaService.importAnnualProjectsBatch(projectsToCreate, req.user);
        res.status(201).json(result);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.updateStepStartDate = async (req, res) => {
    try {
        const updated = await weeklySaranaService.updateStepStartDate(
            req.params.stepId,
            req.body?.estimatedStartDate,
            req.user
        );
        res.json(updated);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.updateSubStepStartDate = async (req, res) => {
    try {
        const updated = await weeklySaranaService.updateSubStepStartDate(
            req.params.subStepId,
            req.body?.estimatedStartDate,
            req.user
        );
        res.json(updated);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.updateStepProgress = async (req, res) => {
    try {
        const payload = { ...req.body };
        const photoUrls = await resolveUploadedPhotos(req);
        if (photoUrls.length > 0) {
            payload.photoUrls = photoUrls;
            payload.photoUrl = photoUrls[0];
        }
        const updated = await weeklySaranaService.updateStepProgress(req.params.stepId, payload, req.user);
        res.json(updated);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.updateSubStepProgress = async (req, res) => {
    try {
        const payload = { ...req.body };
        const photoUrls = await resolveUploadedPhotos(req);
        if (photoUrls.length > 0) {
            payload.photoUrls = photoUrls;
            payload.photoUrl = photoUrls[0];
        }
        const updated = await weeklySaranaService.updateSubStepProgress(req.params.subStepId, payload, req.user);
        res.json(updated);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.listNonProject = async (req, res) => {
    try {
        const { periodStart, periodEnd } = req.query;
        const data = await weeklySaranaService.listNonProjectActivities({
            periodStart,
            periodEnd,
            user: req.user
        });
        res.json(data);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.createRoutine = async (req, res) => {
    try {
        const photoUrl = await resolveUploadedPhoto(req);
        const created = await weeklySaranaService.createRoutineActivity({ ...req.body, photoUrl }, req.user);
        res.status(201).json(created);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.updateRoutine = async (req, res) => {
    try {
        const payload = { ...req.body };
        if (req.file) {
            payload.photoUrl = await resolveUploadedPhoto(req);
        }
        const updated = await weeklySaranaService.updateRoutineActivity(req.params.id, payload, req.user);
        res.json(updated);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.deleteRoutine = async (req, res) => {
    try {
        const result = await weeklySaranaService.deleteRoutineActivity(req.params.id, req.user);
        res.json(result);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.createIncidental = async (req, res) => {
    try {
        const photoUrl = await resolveUploadedPhoto(req);
        const created = await weeklySaranaService.createIncidentalActivity({ ...req.body, photoUrl }, req.user);
        res.status(201).json(created);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.updateIncidental = async (req, res) => {
    try {
        const payload = { ...req.body };
        if (req.file) {
            payload.photoUrl = await resolveUploadedPhoto(req);
        }
        const updated = await weeklySaranaService.updateIncidentalActivity(req.params.id, payload, req.user);
        res.json(updated);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.deleteIncidental = async (req, res) => {
    try {
        const result = await weeklySaranaService.deleteIncidentalActivity(req.params.id, req.user);
        res.json(result);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.listRoutineTemplates = async (req, res) => {
    try {
        const templates = await weeklySaranaService.listRoutineTemplates(req.user);
        res.json(templates);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.createRoutineTemplate = async (req, res) => {
    try {
        const created = await weeklySaranaService.createRoutineTemplate(req.body, req.user);
        res.status(201).json(created);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.updateRoutineTemplate = async (req, res) => {
    try {
        const updated = await weeklySaranaService.updateRoutineTemplate(req.params.id, req.body, req.user);
        res.json(updated);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.reviewRoutineTemplate = async (req, res) => {
    try {
        const reviewed = await weeklySaranaService.reviewRoutineTemplate(req.params.id, req.body, req.user);
        res.json(reviewed);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.deleteRoutineTemplate = async (req, res) => {
    try {
        const result = await weeklySaranaService.deleteRoutineTemplate(req.params.id, req.user);
        res.json(result);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.createObstacle = async (req, res) => {
    try {
        const created = await weeklySaranaService.createObstacle(req.body, req.user);
        res.status(201).json(created);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.updateObstacle = async (req, res) => {
    try {
        const updated = await weeklySaranaService.updateObstacle(req.params.id, req.body, req.user);
        res.json(updated);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.deleteObstacle = async (req, res) => {
    try {
        const result = await weeklySaranaService.deleteObstacle(req.params.id, req.user);
        res.json(result);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.createDecisionNeeded = async (req, res) => {
    try {
        const created = await weeklySaranaService.createDecisionNeeded(req.body, req.user);
        res.status(201).json(created);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.updateDecisionNeeded = async (req, res) => {
    try {
        const updated = await weeklySaranaService.updateDecisionNeeded(req.params.id, req.body, req.user);
        res.json(updated);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.deleteDecisionNeeded = async (req, res) => {
    try {
        const result = await weeklySaranaService.deleteDecisionNeeded(req.params.id, req.user);
        res.json(result);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.createNextWeekPlan = async (req, res) => {
    try {
        const created = await weeklySaranaService.createNextWeekPlan(req.body, req.user);
        res.status(201).json(created);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.updateNextWeekPlan = async (req, res) => {
    try {
        const updated = await weeklySaranaService.updateNextWeekPlan(req.params.id, req.body, req.user);
        res.json(updated);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.deleteNextWeekPlan = async (req, res) => {
    try {
        const result = await weeklySaranaService.deleteNextWeekPlan(req.params.id, req.user);
        res.json(result);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.getMyWeeklyStatus = async (req, res) => {
    try {
        const status = await weeklySaranaService.getMyWeeklyStatus(req.user);
        res.json(status);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.listReports = async (req, res) => {
    try {
        if (!weeklySaranaService.isKabidSarana(req.user)) {
            return res.status(403).json({ error: 'Hanya Kepala Bidang Sarana yang dapat melihat rekap laporan pekanan.' });
        }
        const reports = await weeklySaranaService.listWeeklyReports();
        res.json(reports);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.getReportByPeriod = async (req, res) => {
    try {
        if (!weeklySaranaService.isKabidSarana(req.user)) {
            return res.status(403).json({ error: 'Hanya Kepala Bidang Sarana yang dapat mengakses laporan pekanan.' });
        }
        const { periodStart, periodEnd } = req.query;
        const range = weeklySaranaService.getWeekRangeWIB();
        const report = await weeklySaranaService.getWeeklyReportByPeriod(
            periodStart || range.periodStart,
            periodEnd || range.periodEnd
        );
        res.json(report || null);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.autoDraftReport = async (req, res) => {
    try {
        if (!weeklySaranaService.isKabidSarana(req.user)) {
            return res.status(403).json({ error: 'Hanya Kepala Bidang Sarana yang dapat menyusun draf laporan pekanan.' });
        }
        const { periodStart, periodEnd, useAi = false } = req.body || {};
        const draft = await weeklySaranaService.autoDraftWeeklyReport({
            periodStart,
            periodEnd,
            useAi: Boolean(useAi)
        });
        res.json(draft);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.saveReport = async (req, res) => {
    try {
        if (!weeklySaranaService.isKabidSarana(req.user)) {
            return res.status(403).json({ error: 'Hanya Kepala Bidang Sarana yang dapat menyimpan laporan pekanan.' });
        }
        const saved = await weeklySaranaService.saveWeeklyReport(req.body, req.user);
        res.json(saved);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};
