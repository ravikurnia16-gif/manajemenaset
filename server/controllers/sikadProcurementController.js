const sikadService = require('../services/sikadProcurementService');

exports.incomingFromSikad = async (req, res) => {
    try {
        const result = await sikadService.receiveIncomingFromSikad(req.body || {});
        res.status(result.duplicated ? 200 : 201).json({
            success: true,
            duplicated: result.duplicated,
            procurement: result.procurement
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({ success: false, error: err.message });
    }
};

exports.financeApproveFromSikad = async (req, res) => {
    try {
        const updated = await sikadService.receiveFinanceApprovalFromSikad(req.params.sikadId, req.body || {});
        res.json({ success: true, procurement: updated });
    } catch (err) {
        res.status(err.statusCode || 500).json({ success: false, error: err.message });
    }
};

exports.getExternalStatus = async (req, res) => {
    try {
        const proc = await sikadService.getSikadProcurementById(req.params.sikadId);
        res.json({
            success: true,
            sikadId: proc.sikadId,
            status: proc.status,
            purchasedAt: proc.purchasedAt,
            financeApprovedAt: proc.financeApprovedAt,
            finalizedAt: proc.finalizedAt,
            items: proc.items.map((it) => ({
                sikadItemId: it.sikadItemId,
                name: it.name,
                qty: it.qty,
                vendorName: it.vendorName,
                finalPrice: it.finalPrice,
                finalizedQty: it.finalizedQty
            }))
        });
    } catch (err) {
        res.status(err.statusCode || 500).json({ success: false, error: err.message });
    }
};

exports.list = async (req, res) => {
    try {
        const result = await sikadService.listSikadProcurements({
            status: req.query.status,
            search: req.query.search
        });
        res.json(result);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.getById = async (req, res) => {
    try {
        const proc = await sikadService.getSikadProcurementById(req.params.id);
        res.json(proc);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.updateVendor = async (req, res) => {
    try {
        const updated = await sikadService.updateVendorSearch(req.params.id, req.body || {}, req.user);
        res.json(updated);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.markPurchased = async (req, res) => {
    try {
        const updated = await sikadService.markAsPurchased(req.params.id, req.body || {}, req.user);
        res.json(updated);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.finalize = async (req, res) => {
    try {
        const result = await sikadService.finalizeToAssets(req.params.id, req.body || {}, req.user);
        res.json(result);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.remove = async (req, res) => {
    try {
        const result = await sikadService.deleteSikadProcurement(req.params.id, req.user);
        res.json(result);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.simulateIncoming = async (req, res) => {
    try {
        const result = await sikadService.simulateIncomingFromSikad(req.body || {}, req.user);
        res.status(201).json(result);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};

exports.simulateFinanceApprove = async (req, res) => {
    try {
        const updated = await sikadService.simulateFinanceApprove(req.params.id, req.body || {});
        res.json(updated);
    } catch (err) {
        res.status(err.statusCode || 500).json({ error: err.message });
    }
};
